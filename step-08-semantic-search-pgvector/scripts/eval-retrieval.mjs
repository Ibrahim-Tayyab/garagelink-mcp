// Retrieval eval: calls the live (or MCP_URL) server's tools and scores hits.
import { readFileSync } from "node:fs";
const url = process.env.MCP_URL ?? "https://garagelink-step-08.garagelink.workers.dev/mcp";
const cases = JSON.parse(readFileSync(new URL("../evals/retrieval.json", import.meta.url)));
let id = 0;
async function callTool(name, args) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36", "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
  });
  const body = await res.json();
  return body?.result?.content?.map((c) => c.text).join("\n") ?? JSON.stringify(body).slice(0, 300);
}
let pass = 0;
for (const c of cases) {
  const args = c.tool === "find_products" ? { need: c.question } : { question: c.question };
  const text = await callTool(c.tool, args);
  const ok = c.expect_abstain
    ? text.includes("ABSTAIN")
    : c.expect_any.some((s) => text.toLowerCase().includes(s.toLowerCase()));
  console.log(`${ok ? "PASS" : "FAIL"} [${c.tool}] ${c.question}`);
  if (!ok) console.log("  got:", text.slice(0, 240).replace(/\n/g, " "));
  if (ok) pass++;
}
console.log(`\nScore: ${pass}/${cases.length} (${Math.round((pass / cases.length) * 100)}%) against ${url}`);
process.exit(pass === cases.length ? 0 : 1);
