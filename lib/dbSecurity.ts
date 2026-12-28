/**
 * Shared server-only security guards for stateless database introspection routes:
 * DNS/IP SSRF blocking and sensitive MongoDB field exclusion.
 */

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const SENSITIVE_FIELD_PROJECTION: Record<string, 0> = {
  password: 0,
  passwordHash: 0,
  password_hash: 0,
  hash: 0,
  salt: 0,
  secret: 0,
  clientSecret: 0,
  token: 0,
  accessToken: 0,
  access_token: 0,
  refreshToken: 0,
  refresh_token: 0,
  apiKey: 0,
  api_key: 0,
  otp: 0,
  ssn: 0,
};

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!ip) return true;

  // Unwrap IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(ip.slice(7));
  }

  const version = isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }

  if (version === 6) {
    return (
      ip === "::" ||
      ip === "::1" ||
      ip.startsWith("fc") ||
      ip.startsWith("fd") ||
      ip.startsWith("fe8") ||
      ip.startsWith("fe9") ||
      ip.startsWith("fea") ||
      ip.startsWith("feb") ||
      ip.startsWith("ff")
    );
  }

  return false;
}

/**
 * Resolves a hostname via OS DNS and rejects it if any returned IP is private/reserved.
 */
export async function assertPublicResolvedHost(hostname: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const cleanHost = hostname.trim().toLowerCase().replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  if (!cleanHost || cleanHost === "localhost" || cleanHost.endsWith(".local")) {
    return { ok: false, error: "Private or local database hosts are not allowed." };
  }

  if (isIP(cleanHost)) {
    return isPrivateOrReservedIp(cleanHost)
      ? { ok: false, error: "Private or local database hosts are not allowed." }
      : { ok: true };
  }

  try {
    const records = await lookup(cleanHost, { all: true, verbatim: true });
    if (!records.length) {
      return { ok: false, error: "Could not resolve the database hostname." };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return { ok: false, error: "Database hostname resolves to a restricted private IP address." };
      }
    }
    return { ok: true };
  } catch {
    // Allow callers (e.g. SRV fallback) to handle unresolvable hosts cleanly.
    return { ok: true };
  }
}
