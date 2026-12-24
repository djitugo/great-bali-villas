import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { whoIs } from "@/lib/mcp/auth";
import { createServer } from "@/lib/mcp/server";

export const maxDuration = 60;

const error = (status: number, message: string, headers?: HeadersInit) =>
  Response.json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }, { status, headers });

export async function POST(req: Request) {
  const who = whoIs(req);
  if (!who) return error(401, "Missing or invalid API key", { "WWW-Authenticate": "Bearer" });
  // Stateless: one server per request, so any serverless instance can answer.
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await createServer(who).connect(transport);
  return transport.handleRequest(req);
}

// No server-initiated streams or sessions.
export const GET = () => error(405, "Method not allowed", { Allow: "POST" });
export const DELETE = GET;
