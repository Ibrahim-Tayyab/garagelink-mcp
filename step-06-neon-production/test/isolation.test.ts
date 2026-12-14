import { describe, expect, it } from "vitest";
import worker, { forTenant } from "../src/index";

// Real-branch data-matrix test. Run with NEON_URL piped from operator helper.
const url = process.env.NEON_URL;
const env = { NEON_URL: url };

async function call(name: string, args: unknown) {
  const res = await worker.fetch(new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  }), env);
  const body = await res.json() as any;
  const raw = body.result.content[0].text as string;
  let data: any = null; try { data = JSON.parse(raw); } catch { /* error text */ }
  return { isError: !!body.result.isError, data, raw };
}

describe.skipIf(!url)("step-06 tenant isolation matrix (real Neon branch)", () => {
  it("each org sees only its own rows, even with explicit cross-org WHERE", async () => {
    for (const [orgId, other] of [["org-clifton", "org-north"], ["org-north", "org-clifton"]] as const) {
      const list = await call("list_orders", { orgId, limit: 50 });
      expect(list.data.orders.length).toBeGreaterThanOrEqual(12);
      expect(list.data.orders.every((o: any) => o.org_id === orgId)).toBe(true);

      const summary = await call("get_sales_summary", { orgId });
      expect(summary.data.branch).toContain(orgId === "org-clifton" ? "Clifton" : "North");

      // Direct SQL under tenant context: cross-org rows are invisible.
      const counts = await forTenant(env, { orgId }, async (c) => {
        const q = async (t: string) =>
          (await c.query(`SELECT COUNT(*)::int AS n FROM ${t} WHERE org_id=$1`, [other])).rows[0].n;
        return { orders: await q("orders"), customers: await q("customers"), products: await q("products") };
      });
      expect(counts).toEqual({ orders: 0, customers: 0, products: 0 });

      // WITH CHECK: writing a row for the other org is rejected by RLS.
      await expect(forTenant(env, { orgId }, async (c) => {
        await c.query(
          "INSERT INTO orders (org_id,id,customer_id,order_date,sales_rep) VALUES ($1,'ord-rls-probe','cust-1',CURRENT_DATE,'probe')",
          [other]);
      })).rejects.toThrow(/row-level security/i);
    }
  }, 120_000);

  it("cursor pagination walks all orders without duplicates", async () => {
    const seen = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await call("list_orders", { orgId: "org-clifton", limit: 5, ...(cursor ? { cursor } : {}) });
      for (const o of r.data.orders) { expect(seen.has(o.id)).toBe(false); seen.add(o.id); }
      cursor = r.data.nextCursor ?? undefined;
      if (!cursor) break;
    }
    const summary = await call("get_sales_summary", { orgId: "org-clifton" });
    expect(seen.size).toBe(summary.data.orders);
  }, 120_000);

  it("create_order decrements stock; insufficient stock rolls back", async () => {
    const pick = await forTenant(env, { orgId: "org-north" }, async (c) => {
      const cust = (await c.query("SELECT id FROM customers ORDER BY id LIMIT 1")).rows[0].id;
      const prod = (await c.query(
        "SELECT id, stock FROM products WHERE kind='part' AND stock >= 2 ORDER BY id LIMIT 1")).rows[0];
      const car = (await c.query(
        "SELECT id, stock FROM products WHERE kind='car' ORDER BY id LIMIT 1")).rows[0];
      const orders = (await c.query("SELECT COUNT(*)::int AS n FROM orders")).rows[0].n;
      return { cust, prod, car, orders };
    });

    const ok = await call("create_order", {
      orgId: "org-north", customerId: pick.cust, salesRep: "Vitest",
      items: [{ productId: pick.prod.id, quantity: 1 }],
    });
    expect(ok.isError).toBe(false);
    expect(ok.data.created.items[0].stockAfter).toBe(pick.prod.stock - 1);
    expect(ok.data.created.totalPkr).toBeGreaterThan(0);

    const bad = await call("create_order", {
      orgId: "org-north", customerId: pick.cust, salesRep: "Vitest",
      items: [{ productId: pick.car.id, quantity: 1000 }],
    });
    expect(bad.isError).toBe(true);
    expect(bad.raw).toContain("insufficient stock");

    const after = await forTenant(env, { orgId: "org-north" }, async (c) => ({
      carStock: (await c.query("SELECT stock FROM products WHERE id=$1", [pick.car.id])).rows[0].stock,
      orders: (await c.query("SELECT COUNT(*)::int AS n FROM orders")).rows[0].n,
    }));
    expect(after.carStock).toBe(pick.car.stock); // rollback: unchanged
    expect(after.orders).toBe(pick.orders + 1); // only the good order landed
  }, 120_000);
});
