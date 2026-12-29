import { Resolver } from "node:dns/promises";
import { MongoClient } from "mongodb";
import { z } from "zod";
import {
  assertPublicResolvedHost,
  SENSITIVE_FIELD_PROJECTION,
} from "@/lib/dbSecurity";
import { verifyLiveDbAccess } from "@/lib/liveDbAuth";
import {
  buildMongoGraph,
  validateMongoConnectionUrl,
  type IntrospectedMongoCollection,
  type IntrospectedMongoView,
} from "@/lib/mongoIntrospect";
import {
  checkByteSize,
  checkRateLimitAsync,
  readJsonWithLimit,
  withTimeout,
} from "@/lib/rateLimit";

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const ROUTE_TIMEOUT_MS = 15_000;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COLLECTIONS = 60;
const SAMPLE_SIZE = 20;

const RequestSchema = z.object({
  connectionString: z.string().min(1, "Connection string is required.").max(2048),
});

function jsonError(error: string, status: number, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...extraHeaders,
    },
  });
}

function isSrvDnsError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  return msg.includes("querysrv") || msg.includes("querytxt");
}

function isBlockedResolvedHost(host: string): boolean {
  const h = host.toLowerCase().replace(/:\d+$/, "");
  return (
    !h ||
    h === "localhost" ||
    h === "::1" ||
    h.endsWith(".local") ||
    /^(?:10\.|127\.|169\.254\.|192\.168\.|0\.0\.0\.0|172\.(?:1[6-9]|2\d|3[0-1])\.)/.test(h)
  );
}

/**
 * Resolves a mongodb+srv:// URI via public DNS when the OS DNS resolver rejects SRV/TXT lookups.
 */
async function resolveSrvWithPublicDns(srvUrl: string): Promise<string | null> {
  if (!srvUrl.startsWith("mongodb+srv://")) return null;
  const parsed = new URL(srvUrl);
  const resolver = new Resolver();
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);

  const srvRecords = await resolver.resolveSrv(`_mongodb._tcp.${parsed.hostname}`);
  if (!srvRecords.length) return null;

  for (const rec of srvRecords) {
    if (isBlockedResolvedHost(rec.name)) return null;
    const hostCheck = await assertPublicResolvedHost(rec.name);
    if (!hostCheck.ok) return null;
  }

  const hosts = srvRecords.map((r) => `${r.name}:${r.port}`).join(",");
  const authPart =
    parsed.username || parsed.password
      ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ""}@`
      : "";
  const params = new URLSearchParams(parsed.search);

  try {
    const txtRecords = await resolver.resolveTxt(parsed.hostname);
    const txtParams = new URLSearchParams(txtRecords.flat().join(""));
    for (const [k, v] of txtParams.entries()) {
      if (!params.has(k)) params.set(k, v);
    }
  } catch {
    // TXT record is optional; continue with SRV hosts + TLS
  }

  if (!params.has("tls") && !params.has("ssl")) params.set("tls", "true");
  const qs = params.toString();
  return `mongodb://${authPart}${hosts}${parsed.pathname}${qs ? `?${qs}` : ""}`;
}

function toSafeMongoErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  if (msg.includes("authentication failed") || msg.includes("bad auth")) {
    return "Authentication failed. Check your MongoDB username and password.";
  }
  if (msg.includes("timeout") || msg.includes("timed out") || msg.includes("server selection")) {
    return "Connection timed out. Check your MongoDB host and IP allowlist.";
  }
  if (msg.includes("querysrv econnrefused") || msg.includes("querysrv etimeout") || msg.includes("querysrv eservfail")) {
    return "DNS blocked the mongodb+srv:// lookup. Use the standard mongodb:// (non-SRV) connection string from Atlas.";
  }
  if (msg.includes("enotfound") || msg.includes("querysrv")) {
    return "Could not resolve the MongoDB host. Verify your connection string (or try the standard mongodb:// non-SRV URI from Atlas).";
  }
  if (msg.includes("not authorized")) {
    return "Permission denied. Ensure the MongoDB user has read access to this database.";
  }
  return "Failed to fetch MongoDB collections. Verify your connection string and permissions.";
}

export async function POST(req: Request) {
  const access = await verifyLiveDbAccess();
  if (!access.ok) {
    return jsonError(access.error, access.status);
  }
  const { userId } = access;

  const rate = await checkRateLimitAsync(`mongo-introspect:${userId}`, 15, 60_000);
  if (!rate.allowed) {
    return jsonError(
      "Too many schema fetch requests. Please wait a moment.",
      429,
      { "Retry-After": String(rate.retryAfterSeconds) }
    );
  }

  const bodyResult = await readJsonWithLimit(req, MAX_REQUEST_BYTES);
  if (!bodyResult.ok) {
    return jsonError(bodyResult.error, bodyResult.status);
  }

  const parsed = RequestSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid request payload.", 400);
  }

  const validated = validateMongoConnectionUrl(parsed.data.connectionString);
  if (!validated.ok) {
    return jsonError(validated.error, 400);
  }

  // Optional strict allowlist: restrict validated.host to .mongodb.net if you only allow Atlas.
  if (!validated.url.startsWith("mongodb+srv://")) {
    const hostCheck = await assertPublicResolvedHost(validated.host);
    if (!hostCheck.ok) {
      return jsonError(hostCheck.error, 400);
    }
  }

  const clientOptions = {
    serverSelectionTimeoutMS: 6000,
    connectTimeoutMS: 6000,
    socketTimeoutMS: 8000,
    maxPoolSize: 2,
  };

  // shortcut: stateless one-shot MongoClient per request; no persistent pool or URI stored.
  let client = new MongoClient(validated.url, clientOptions);

  try {
    try {
      await client.connect();
    } catch (connectErr) {
      if (validated.url.startsWith("mongodb+srv://") && isSrvDnsError(connectErr)) {
        await client.close().catch(() => undefined);
        const fallbackUrl = await resolveSrvWithPublicDns(validated.url).catch(() => null);
        if (!fallbackUrl) throw connectErr;
        client = new MongoClient(fallbackUrl, clientOptions);
        await client.connect();
      } else {
        throw connectErr;
      }
    }
    const db = client.db(validated.database);
    const listed = await db.listCollections({}, { nameOnly: false }).toArray();
    const active = listed
      .filter((c) => c.type !== "view" && !c.name.startsWith("system."))
      .slice(0, MAX_COLLECTIONS);

    const collections: IntrospectedMongoCollection[] = await withTimeout(
      Promise.all(
        active.map(async (colInfo) => {
          const col = db.collection(colInfo.name);
          const options = ("options" in colInfo && colInfo.options ? colInfo.options : {}) as {
            capped?: boolean;
            validator?: { $jsonSchema?: Record<string, unknown> };
          };

          const [sampleDocs, indexes] = await Promise.all([
            col
              .find({}, { maxTimeMS: 4000, projection: SENSITIVE_FIELD_PROJECTION })
              .limit(SAMPLE_SIZE)
              .toArray()
              .catch(() => []),
            col.indexes().catch(() => []),
          ]);

          return {
            name: colInfo.name,
            isCapped: Boolean(options.capped),
            indexesCount: indexes.length,
            sampleDocs: sampleDocs as Record<string, unknown>[],
            validatorSchema: options.validator?.$jsonSchema ?? null,
          };
        })
      ),
      ROUTE_TIMEOUT_MS,
      "Connection timed out while introspecting collections."
    );

    const views: IntrospectedMongoView[] = listed
      .filter((c) => c.type === "view" && !c.name.startsWith("system."))
      .slice(0, MAX_COLLECTIONS)
      .map((v) => {
        const opts = ("options" in v && v.options ? v.options : {}) as {
          viewOn?: string;
          pipeline?: Record<string, unknown>[];
        };
        const stages = Array.isArray(opts.pipeline)
          ? opts.pipeline
              .map((stage) => (stage && typeof stage === "object" ? Object.keys(stage)[0] : ""))
              .filter(Boolean)
          : [];
        return {
          name: v.name,
          viewOn: typeof opts.viewOn === "string" ? opts.viewOn : undefined,
          stages,
        };
      });

    const graph = buildMongoGraph(validated.database, collections, views);
    const payload = JSON.stringify({
      host: validated.host,
      truncated: listed.length > MAX_COLLECTIONS,
      ...graph,
    });
    if (!checkByteSize(payload, MAX_RESPONSE_BYTES).ok) {
      return jsonError(
        "Collection schema response is too large (over 4 MB).",
        413
      );
    }

    return new Response(payload, {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (err) {
    return jsonError(toSafeMongoErrorMessage(err), 502);
  } finally {
    await client.close().catch(() => undefined);
  }
}
