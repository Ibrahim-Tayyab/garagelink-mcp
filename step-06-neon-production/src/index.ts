// GarageLink Step 06 — Neon in production: Hyperdrive, RLS tenant isolation,
// cursor pagination, transactional create_order with stock decrement.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import pg from "pg";

export interface Env {
  HYPERDRIVE?: { connectionString: string };
  NEON_URL?: string; // fallback for local/tests
}
export interface TenantCtx { orgId: string }

const jsonTool = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const errTool = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

function connectionString(env: Env): string {
  const cs = env.HYPERDRIVE?.connectionString ?? env.NEON_URL;
  if (!cs) throw new Error("No database configured (HYPERDRIVE binding / NEON_URL secret missing).");
  return cs;
}

/**
 * Run fn inside a transaction scoped to one tenant:
 *  - app.org_id is set (transaction-local) for RLS policies
 *  - role drops to garagelink_connector (NOBYPASSRLS, no DELETE)
 * Any query that forgets a WHERE org_id clause still cannot see or write
 * another tenant's rows — Postgres enforces it.
 */
export async function forTenant<T>(env: Env, ctx: TenantCtx, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({
    connectionString: connectionString(env),
    // Hyperdrive terminates TLS at Cloudflare; direct Neon needs TLS.
    ssl: env.HYPERDRIVE ? undefined : { rejectUnauthorized: true },
  });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.org_id', $1, true)", [ctx.orgId]);
    await client.query("SET LOCAL ROLE garagelink_connector");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    await client.end().catch(() => {});
  }
}

const orgIdSchema = z.string().regex(/^org-[a-z0-9-]{2,40}$/).describe("Branch/org id, e.g. org-clifton");
const encodeCursor = (date: string, id: string) => Buffer.from(JSON.stringify({ date, id })).toString("base64url");
const decodeCursor = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as { date: string; id: string };

export function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-06", version: "1.0.0" });
  const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool("list_orders", {
    title: "List orders (cursor paginated)",
    description: "List a branch's orders newest first with cursor pagination. Pass nextCursor back as cursor for the next page. RLS guarantees only that branch's orders are visible.",
    inputSchema: {
      orgId: orgIdSchema,
      limit: z.number().int().min(1).max(50).default(10),
      cursor: z.string().max(200).optional().describe("Opaque cursor from a previous page"),
    },
    annotations: ro,
  }, async ({ orgId, limit, cursor }) => {
    try {
      return await forTenant(env, { orgId }, async (c) => {
        const params: unknown[] = [];
        let where = "";
        if (cursor) {
          const cur = decodeCursor(cursor);
          params.push(cur.date, cur.id);
          where = "WHERE (ord.order_date, ord.id) < ($1::date, $2)";
        }
        params.push(limit + 1);
        const { rows } = await c.query(
          `SELECT ord.id, ord.org_id, ord.order_date::text AS order_date, ord.sales_rep, ord.status,
                  cu.name AS customer,
                  COALESCE(SUM(oi.quantity*oi.unit_price_pkr),0)::bigint AS total_pkr
           FROM orders ord
           JOIN customers cu ON cu.org_id=ord.org_id AND cu.id=ord.customer_id
           LEFT JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id
           ${where}
           GROUP BY ord.org_id, ord.id, ord.order_date, ord.sales_rep, ord.status, cu.name
           ORDER BY ord.order_date DESC, ord.id DESC
           LIMIT $${params.length}`, params);
        const page = rows.slice(0, limit);
        const nextCursor = rows.length > limit
          ? encodeCursor(page[page.length - 1].order_date, page[page.length - 1].id) : null;
        return jsonTool({ orgId, count: page.length, orders: page, nextCursor });
      });
    } catch (e) { return errTool(`list_orders failed: ${(e as Error).message}`); }
  });

  server.registerTool("get_sales_summary", {
    title: "Sales summary for a branch",
    description: "Orders, revenue, units and average order value for one branch (RLS-scoped).",
    inputSchema: { orgId: orgIdSchema },
    annotations: ro,
  }, async ({ orgId }) => {
    try {
      return await forTenant(env, { orgId }, async (c) => {
        const { rows } = await c.query(
          `SELECT (SELECT name FROM orgs) AS branch,
                  COUNT(DISTINCT ord.id)::int AS orders,
                  COALESCE(SUM(oi.quantity),0)::int AS units,
                  COALESCE(SUM(oi.quantity*oi.unit_price_pkr),0)::bigint AS revenue_pkr
           FROM orders ord LEFT JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id`);
        const r = rows[0];
        return jsonTool({ orgId, ...r, avgOrderValuePkr: r.orders ? Math.round(Number(r.revenue_pkr) / r.orders) : 0 });
      });
    } catch (e) { return errTool(`get_sales_summary failed: ${(e as Error).message}`); }
  });

  server.registerTool("create_order", {
    title: "Create an order (transactional)",
    description: "Create an order for a branch in ONE transaction: validates customer + products under RLS, locks product rows, checks and decrements stock, snapshots prices. Rolls back completely on any failure (unknown/cross-branch product, insufficient stock).",
    inputSchema: {
      orgId: orgIdSchema,
      customerId: z.string().min(1).max(64).describe("Customer id within this branch, e.g. cust-1"),
      salesRep: z.string().trim().min(1).max(80),
      items: z.array(z.object({
        productId: z.string().min(1).max(64),
        quantity: z.number().int().min(1).max(1000),
      })).min(1).max(20),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async ({ orgId, customerId, salesRep, items }) => {
    try {
      return await forTenant(env, { orgId }, async (c) => {
        const cust = await c.query("SELECT id, name FROM customers WHERE id=$1", [customerId]);
        if (!cust.rows.length) throw new Error(`customer ${customerId} not found in ${orgId}`);
        const orderId = `ord-${crypto.randomUUID().slice(0, 8)}`;
        let total = 0;
        const lines = [];
        for (const item of items) {
          const { rows } = await c.query(
            "SELECT id, name, list_price_pkr, stock FROM products WHERE id=$1 FOR UPDATE", [item.productId]);
          if (!rows.length) throw new Error(`product ${item.productId} not found in ${orgId} (cross-branch products are invisible under RLS)`);
          const p = rows[0];
          if (p.stock < item.quantity) throw new Error(`insufficient stock for ${p.name}: have ${p.stock}, need ${item.quantity}`);
          await c.query("UPDATE products SET stock = stock - $1 WHERE id=$2", [item.quantity, item.productId]);
          lines.push({ productId: p.id, name: p.name, quantity: item.quantity, unitPricePkr: Number(p.list_price_pkr), stockAfter: p.stock - item.quantity });
          total += Number(p.list_price_pkr) * item.quantity;
        }
        await c.query(
          "INSERT INTO orders (org_id,id,customer_id,order_date,sales_rep,status) VALUES ($1,$2,$3,CURRENT_DATE,$4,'completed')",
          [orgId, orderId, customerId, salesRep]);
        for (const l of lines) {
          await c.query(
            "INSERT INTO order_items (org_id,order_id,product_id,quantity,unit_price_pkr) VALUES ($1,$2,$3,$4,$5)",
            [orgId, orderId, l.productId, l.quantity, l.unitPricePkr]);
        }
        return jsonTool({ created: { orderId, orgId, customer: cust.rows[0].name, items: lines, totalPkr: total } });
      });
    } catch (e) { return errTool(`create_order failed (rolled back): ${(e as Error).message}`); }
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-06", status: "ok", mcp: "/mcp",
        hyperdrive: !!env.HYPERDRIVE, neonFallback: !!env.NEON_URL });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
