// Make an access key for one person: node scripts/mcp-key.mjs jikgus
// Only the hash goes on the server; the key itself is shown once, here.
import { createHash, randomBytes } from "node:crypto";

const name = process.argv[2];
if (!/^[\w-]{2,30}$/.test(name || "")) {
  console.error("Usage: node scripts/mcp-key.mjs <name>   (letters, numbers, - and _)");
  process.exit(1);
}
const key = "gbv_" + randomBytes(32).toString("base64url");
console.log(`\nKey for ${name} (send it privately, it is not stored anywhere):\n\n  ${key}\n`);
console.log("Add this to MCP_KEYS in Vercel (separate several people with a comma):\n");
console.log(`  ${name}:${createHash("sha256").update(key).digest("hex")}\n`);
