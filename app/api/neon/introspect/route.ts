import { neon } from "@neondatabase/serverless";
import { z } from "zod";
import { assertPublicResolvedHost } from "@/lib/dbSecurity";
import { verifyLiveDbAccess } from "@/lib/liveDbAuth";
import {
  buildGraphFromIntrospection,
  validateNeonConnectionUrl,
  type IntrospectedColumn,
  type IntrospectedConstraint,
  type IntrospectedCustomType,
  type IntrospectedForeignKey,
  type IntrospectedPolicy,
  type IntrospectedTable,
} from "@/lib/neonIntrospect";
import {
  checkByteSize,
  checkRateLimitAsync,
  readJsonWithLimit,
  withTimeout,
} from "@/lib/rateLimit";

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const ROUTE_TIMEOUT_MS = 12_000;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RequestSchema = z.object({
  connectionString: z.string().min(1, "Connection string is required.").max(2048),
  schema: z.string().min(1).max(128).optional(),
});

const TABLES_QUERY = `
  SELECT table_schema, table_name
  FROM information_schema.tables
  WHERE table_type = 'BASE TABLE'
    AND table_schema NOT IN ('pg_catalog', 'information_schema')
  ORDER BY table_schema, table_name;
`;

const COLUMNS_QUERY = `
  SELECT
    table_schema,
    table_name,
    column_name,
    data_type,
    udt_schema,
    udt_name,
    is_nullable,
    column_default,
    character_maximum_length,
    numeric_precision,
    numeric_scale,
    ordinal_position
  FROM information_schema.columns
  WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
  ORDER BY table_schema, table_name, ordinal_position;
`;

const CONSTRAINTS_QUERY = `
  SELECT
    tc.table_schema,
    tc.table_name,
    kcu.column_name,
    tc.constraint_type
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON tc.constraint_name = kcu.constraint_name
   AND tc.table_schema = kcu.table_schema
  WHERE tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')
    AND tc.table_schema NOT IN ('pg_catalog', 'information_schema');
`;

const FOREIGN_KEYS_QUERY = `
  SELECT
    tc.table_schema AS source_schema,
    tc.table_name AS source_table,
    kcu.column_name AS source_column,
    ccu.table_schema AS target_schema,
    ccu.table_name AS target_table,
    ccu.column_name AS target_column,
    tc.constraint_name,
    rc.delete_rule
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON tc.constraint_name = kcu.constraint_name
   AND tc.table_schema = kcu.table_schema
  JOIN information_schema.constraint_column_usage ccu
    ON ccu.constraint_name = tc.constraint_name
   AND ccu.constraint_schema = tc.constraint_schema
  LEFT JOIN information_schema.referential_constraints rc
    ON rc.constraint_name = tc.constraint_name
   AND rc.constraint_schema = tc.constraint_schema
  WHERE tc.constraint_type = 'FOREIGN KEY'
    AND tc.table_schema NOT IN ('pg_catalog', 'information_schema');
`;

const CUSTOM_TYPES_QUERY = `
  SELECT
    n.nspname AS type_schema,
    t.typname AS type_name,
    CASE t.typtype
      WHEN 'e' THEN 'enum'
      WHEN 'd' THEN 'domain'
      WHEN 'c' THEN 'composite'
    END AS type_kind,
    COALESCE(
      CASE
        WHEN t.typtype = 'e' THEN (
          SELECT json_agg(e.enumlabel ORDER BY e.enumsortorder)
          FROM pg_enum e
          WHERE e.enumtypid = t.oid
        )
        WHEN t.typtype = 'd' THEN json_build_array(format_type(t.typbasetype, t.typtypmod))
        WHEN t.typtype = 'c' THEN (
          SELECT json_agg(a.attname || ': ' || format_type(a.atttypid, a.atttypmod) ORDER BY a.attnum)
          FROM pg_attribute a
          WHERE a.attrelid = t.typrelid
            AND a.attnum > 0
            AND NOT a.attisdropped
        )
      END,
      '[]'::json
    ) AS values
  FROM pg_type t
  JOIN pg_namespace n ON n.oid = t.typnamespace
  LEFT JOIN pg_class c ON c.oid = t.typrelid
  WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
    AND (
      t.typtype IN ('e', 'd')
      OR (t.typtype = 'c' AND c.relkind = 'c')
    )
  ORDER BY n.nspname, t.typname;
`;

const POLICIES_QUERY = `
  SELECT
    schemaname,
    tablename,
    policyname,
    cmd,
    roles,
    qual,
    with_check
  FROM pg_policies
  WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
  ORDER BY schemaname, tablename, policyname
  LIMIT 100;
`;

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

function toSafeDbErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message.toLowerCase() : "";
  if (msg.includes("password authentication failed") || msg.includes("28p01")) {
    return "Authentication failed. Check your Neon username and password.";
  }
  if (msg.includes("timeout") || msg.includes("abort")) {
    return "Connection timed out. Make sure the Neon database is awake and reachable.";
  }
  if (msg.includes("does not exist")) {
    return "Database not found. Check the database name in your connection string.";
  }
  if (msg.includes("enotfound") || msg.includes("fetch failed")) {
    return "Could not reach the Neon host. Use a Neon PostgreSQL connection string.";
  }
  return "Failed to introspect database schema. Verify your Neon connection string and permissions.";
}

export async function POST(req: Request) {
  const access = await verifyLiveDbAccess();
  if (!access.ok) {
    return jsonError(access.error, access.status);
  }
  const { userId } = access;

  const rate = await checkRateLimitAsync(`neon-introspect:${userId}`, 15, 60_000);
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

  const validated = validateNeonConnectionUrl(parsed.data.connectionString);
  if (!validated.ok) {
    return jsonError(validated.error, 400);
  }

  // Optional strict allowlist: restrict validated.host to .neon.tech if you only allow Neon Cloud.
  const hostCheck = await assertPublicResolvedHost(validated.host);
  if (!hostCheck.ok) {
    return jsonError(hostCheck.error, 400);
  }

  try {
    const sql = neon(validated.url);
    const fetchOptions = { fetchOptions: { signal: AbortSignal.timeout(8000) } };

    // shortcut: Neon HTTP driver executes metadata reads statelessly per request; no persistent pool stored.
    const [tables, columns, constraints, foreignKeys, customTypes, policies] = await withTimeout(
      Promise.all([
        sql.query(TABLES_QUERY, [], fetchOptions),
        sql.query(COLUMNS_QUERY, [], fetchOptions),
        sql.query(CONSTRAINTS_QUERY, [], fetchOptions),
        sql.query(FOREIGN_KEYS_QUERY, [], fetchOptions),
        sql.query(CUSTOM_TYPES_QUERY, [], fetchOptions),
        sql.query(POLICIES_QUERY, [], fetchOptions).catch(() => []),
      ]),
      ROUTE_TIMEOUT_MS,
      "Connection timed out while introspecting schema."
    );

    const graph = buildGraphFromIntrospection(
      tables as IntrospectedTable[],
      columns as IntrospectedColumn[],
      constraints as IntrospectedConstraint[],
      foreignKeys as IntrospectedForeignKey[],
      parsed.data.schema,
      customTypes as IntrospectedCustomType[],
      policies as IntrospectedPolicy[]
    );

    const payload = JSON.stringify({
      database: validated.database,
      host: validated.host,
      ...graph,
    });
    if (!checkByteSize(payload, MAX_RESPONSE_BYTES).ok) {
      return jsonError(
        "Schema response is too large (over 4 MB). Filter by a single schema and retry.",
        413
      );
    }

    return new Response(payload, {
      status: 200,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (err) {
    return jsonError(toSafeDbErrorMessage(err), 502);
  }
}
