import { describe, expect, it } from "vitest";
import worker from "../src/index";

// Real-branch test: run with NEON_URL set (piped from the operator helper),
// e.g. NEON_URL="$(python3 ../../operator/neon_uri.py <branch> pooled)" npm test
const url = process.env.NEON_URL;

async function call(name: string, args: unknown) {
  const res = await worker.fetch(new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }), { NEON_URL: url });
  const body = await res.json() as any;
  return JSON.parse(body.result.content[0].text);
}

describe.skipIf(!url)("step-05 against real Neon branch", () => {
  it("describe_schema shows flat + 3NF tables with seeded counts", async () => {
    const s = await call("describe_schema", {});
    expect(s.tables.flat_car_sales.rows).toBe(24);
    expect(s.tables.orgs.rows).toBe(2);
    expect(s.tables.orders.rows).toBe(24);
    expect(s.tables.customers.columns.join(" ")).toContain("org_id");
  }, 60_000);

  it("answers business questions with real SQL", async () => {
    const total = await call("answer_business_question", { questionId: "total_revenue" });
    expect(Number(total.rows[0].total_revenue_pkr)).toBeGreaterThan(0);
    const branches = await call("answer_business_question", { questionId: "revenue_by_branch" });
    expect(branches.rows).toHaveLength(2);
  }, 60_000);

  it("flat and 3NF revenue match", async () => {
    const c = await call("compare_designs", {});
    expect(c.revenueCheck.match).toBe(true);
  }, 60_000);
});
