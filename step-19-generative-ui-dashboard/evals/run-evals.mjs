// Manual-pass eval runner ($0): checks tool routing/answers against a live
// (or local) MCP server. Usage: MCP_URL=https://.../mcp npm run evals
import { readFileSync, writeFileSync } from "node:fs";
const url = process.env.MCP_URL;
if (!url) { console.error("Set MCP_URL to the server /mcp URL"); process.exit(2); }
const cases = JSON.parse(readFileSync(new URL("./prompts.json", import.meta.url), "utf8"));
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
let id = 0, pass = 0; const lines = [];
for (const c of cases) {
  let res, body = "";
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      res = await fetch(url, { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": UA },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call",
      params: { name: c.tool, arguments: c.args ?? {} } }) });
      body = await res.text(); break;
    } catch { await new Promise(r => setTimeout(r, 1500)); }
  }
  if (!res) { lines.push(`FAIL  ${c.prompt}  -> network error`); continue; }
  const ok = res.status === 200 && body.includes(c.expect_contains);
  if (ok) pass++;
  lines.push(`${ok ? "PASS" : "FAIL"}  ${c.prompt}  -> ${c.tool} ${JSON.stringify(c.args ?? {})} expect~"${c.expect_contains}"`);
}
lines.push(`\n${pass}/${cases.length} passed against ${url} at ${new Date().toISOString()}`);
console.log(lines.join("\n"));
writeFileSync(new URL("./RESULTS.txt", import.meta.url), lines.join("\n") + "\n");
process.exit(pass === cases.length ? 0 : 1);
