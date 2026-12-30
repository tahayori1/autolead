/**
 * Stdio bridge for local MCP clients (Claude Desktop, Cursor, Windsurf, etc.).
 * Connects over HTTPS to an AutoLead instance's /api/mcp endpoint using:
 *   AUTOLEAD_MCP_URL=https://your-autolead-host/api/mcp
 *   AUTOLEAD_MCP_TOKEN=al_mcp_...
 */
import readline from "node:readline";

const mcpUrl = String(process.env.AUTOLEAD_MCP_URL || "http://127.0.0.1:3000/api/mcp").trim();
const mcpToken = String(process.env.AUTOLEAD_MCP_TOKEN || "").trim();

const writeLine = (obj: unknown) => {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
};

const forwardMessage = async (line: string) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let parsed: any;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    writeLine({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: "Parse error" },
    });
    return;
  }

  try {
    const res = await fetch(mcpUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(mcpToken ? { Authorization: `Bearer ${mcpToken}` } : {}),
      },
      body: JSON.stringify(parsed),
    });

    if (res.status === 202 || res.status === 204) return;
    const text = await res.text();
    if (!text.trim()) return;
    process.stdout.write(`${text.trim()}\n`);
  } catch (err: any) {
    if (parsed?.id !== undefined) {
      writeLine({
        jsonrpc: "2.0",
        id: parsed.id,
        error: {
          code: -32000,
          message: `Failed to reach AutoLead MCP endpoint: ${err?.message || "network error"}`,
        },
      });
    }
  }
};

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  void forwardMessage(line);
});
