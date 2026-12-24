import { createHash, timingSafeEqual } from "node:crypto";

/**
 * MCP_KEYS holds "name:sha256" pairs separated by commas, one per person, so a key can
 * be revoked on its own and never sits readable on the server. See scripts/mcp-key.mjs.
 */
export function whoIs(req: Request): string | null {
  const key = (
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    req.headers.get("x-api-key") ||
    ""
  ).trim();
  if (!key) return null;
  const hash = createHash("sha256").update(key).digest();
  for (const pair of (process.env.MCP_KEYS || "").split(",")) {
    const [name, hex] = pair.trim().split(":");
    const expected = Buffer.from(hex || "", "hex");
    if (name && expected.length === hash.length && timingSafeEqual(expected, hash)) return name;
  }
  return null;
}
