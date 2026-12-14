// GarageLink Step 05 — Relational databases: read-only analytics over Neon
// Postgres (flat staging vs 3NF schema). NEON_URL is a Worker secret.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import pg from "pg";

export interface Env { NEON_URL?: string }

export const QUESTIONS: Record<string, { question: string; sql: string }> = {
  total_revenue: {
    question: "What is total revenue (PKR) across all branches?",
    sql: "SELECT COALESCE(SUM(quantity*unit_price_pkr),0)::bigint AS total_revenue_pkr, COUNT(DISTINCT order_id)::int AS orders FROM order_items",
  },
  revenue_by_branch: {
    question: "Revenue and order count per branch?",
    sql: "SELECT o.name AS branch, COUNT(DISTINCT ord.id)::int AS orders, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS revenue_pkr FROM orgs o JOIN orders ord ON ord.org_id=o.id JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id GROUP BY o.name ORDER BY revenue_pkr DESC",
  },
  top_products_by_revenue: {
    question: "Top 5 products by revenue?",
    sql: "SELECT p.name AS product, p.kind, SUM(oi.quantity)::int AS units, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS revenue_pkr FROM products p JOIN order_items oi ON oi.org_id=p.org_id AND oi.product_id=p.id GROUP BY p.org_id,p.id,p.name,p.kind ORDER BY revenue_pkr DESC LIMIT 5",
  },
  top_customers_by_spend: {
    question: "Top 5 customers by total spend?",
    sql: "SELECT c.name AS customer, c.city, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS spend_pkr FROM customers c JOIN orders ord ON ord.org_id=c.org_id AND ord.customer_id=c.id JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id GROUP BY c.org_id,c.id,c.name,c.city ORDER BY spend_pkr DESC LIMIT 5",
  },
  orders_by_month: {
    question: "Orders and revenue by month?",
    sql: "SELECT to_char(ord.order_date,'YYYY-MM') AS month, COUNT(DISTINCT ord.id)::int AS orders, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS revenue_pkr FROM orders ord JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id GROUP BY month ORDER BY month",
  },
  revenue_by_category: {
    question: "Revenue by product category?",
    sql: "SELECT cat.name AS category, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS revenue_pkr FROM categories cat JOIN products p ON p.org_id=cat.org_id AND p.category_id=cat.id JOIN order_items oi ON oi.org_id=p.org_id AND oi.product_id=p.id GROUP BY cat.name ORDER BY revenue_pkr DESC",
  },
  average_order_value: {
    question: "What is the average order value (PKR)?",
    sql: "SELECT ROUND(AVG(order_total))::bigint AS avg_order_value_pkr FROM (SELECT SUM(quantity*unit_price_pkr) AS order_total FROM order_items GROUP BY org_id, order_id) t",
  },
  best_selling_by_units: {
    question: "Best-selling products by units sold (top 5)?",
    sql: "SELECT p.name AS product, SUM(oi.quantity)::int AS units FROM products p JOIN order_items oi ON oi.org_id=p.org_id AND oi.product_id=p.id GROUP BY p.org_id,p.id,p.name ORDER BY units DESC LIMIT 5",
  },
  customers_by_city: {
    question: "How many customers per city?",
    sql: "SELECT city, COUNT(*)::int AS customers FROM customers GROUP BY city ORDER BY customers DESC",
  },
  sales_rep_leaderboard: {
    question: "Sales rep leaderboard by revenue?",
    sql: "SELECT ord.sales_rep, COUNT(DISTINCT ord.id)::int AS orders, SUM(oi.quantity*oi.unit_price_pkr)::bigint AS revenue_pkr FROM orders ord JOIN order_items oi ON oi.org_id=ord.org_id AND oi.order_id=ord.id GROUP BY ord.sales_rep ORDER BY revenue_pkr DESC",
  },
};

const TABLES = ["flat_car_sales", "orgs", "customers", "categories", "products", "orders", "order_items"];
const jsonTool = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const errTool = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

async function query(env: Env, sql: string): Promise<any[]> {
  if (!env.NEON_URL) throw new Error("NEON_URL secret is not set on this Worker yet.");
  const client = new pg.Client({ connectionString: env.NEON_URL, ssl: { rejectUnauthorized: true } });
  await client.connect();
  try {
    const { rows } = await client.query(sql);
    return rows;
  } finally {
    await client.end().catch(() => {});
  }
}

export function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-05", version: "1.0.0" });
  const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool("describe_schema", {
    title: "Describe the database schema",
    description: "List GarageLink tables (flat staging + 3NF), their columns, primary keys and live row counts from Neon Postgres.",
    inputSchema: {},
    annotations: ro,
  }, async () => {
    try {
      const cols = await query(env,
        `SELECT table_name, column_name, data_type FROM information_schema.columns
         WHERE table_schema='public' AND table_name = ANY(ARRAY[${TABLES.map((t) => `'${t}'`).join(",")}])
         ORDER BY table_name, ordinal_position`);
      const tables: Record<string, { columns: string[]; rows: number }> = {};
      for (const t of TABLES) {
        const [{ n }] = await query(env, `SELECT COUNT(*)::int AS n FROM ${t}`);
        tables[t] = { columns: cols.filter((c) => c.table_name === t).map((c) => `${c.column_name} ${c.data_type}`), rows: n };
      }
      return jsonTool({ database: "Neon Postgres (branch step-05)", tables });
    } catch (e) { return errTool(`describe_schema failed: ${(e as Error).message}`); }
  });

  server.registerTool("answer_business_question", {
    title: "Answer a business question",
    description: "Answer one of 10 documented GarageLink business questions with real SQL against the 3NF schema. Returns the question, the SQL used, and result rows. IDs: " + Object.keys(QUESTIONS).join(", "),
    inputSchema: { questionId: z.enum(Object.keys(QUESTIONS) as [string, ...string[]]).describe("One of the 10 documented question ids") },
    annotations: ro,
  }, async ({ questionId }) => {
    const q = QUESTIONS[questionId];
    try {
      const rows = await query(env, q.sql);
      return jsonTool({ questionId, question: q.question, sql: q.sql, rows });
    } catch (e) { return errTool(`Query failed: ${(e as Error).message}`); }
  });

  server.registerTool("compare_designs", {
    title: "Compare flat vs 3NF design",
    description: "Compare the flat_car_sales staging table with the normalized 3NF schema: live row counts, redundancy removed, and trade-offs.",
    inputSchema: {},
    annotations: ro,
  }, async () => {
    try {
      const counts: Record<string, number> = {};
      for (const t of TABLES) counts[t] = (await query(env, `SELECT COUNT(*)::int AS n FROM ${t}`))[0].n;
      const [flat] = await query(env,
        `SELECT COUNT(DISTINCT customer_phone)::int AS distinct_customers,
                COUNT(DISTINCT product_name)::int AS distinct_products,
                COALESCE(SUM(quantity*unit_price_pkr),0)::bigint AS flat_revenue_pkr
         FROM flat_car_sales`);
      const [nf] = await query(env,
        "SELECT COALESCE(SUM(quantity*unit_price_pkr),0)::bigint AS nf_revenue_pkr FROM order_items");
      return jsonTool({
        rowCounts: counts,
        redundancy: {
          flatRows: counts.flat_car_sales,
          distinctCustomersInFlat: flat.distinct_customers,
          customerRowsIn3NF: counts.customers,
          distinctProductsInFlat: flat.distinct_products,
          productRowsIn3NF: counts.products,
          note: "In the flat table every sale repeats customer name/phone/city and product/category text; in 3NF each is stored once and referenced by composite (org_id,id) keys.",
        },
        revenueCheck: {
          flatRevenuePkr: String(flat.flat_revenue_pkr),
          normalizedRevenuePkr: String(nf.nf_revenue_pkr),
          match: String(flat.flat_revenue_pkr) === String(nf.nf_revenue_pkr),
        },
        tradeoffs: [
          "Flat: simplest to load/report from a spreadsheet; update anomalies (rename a customer = edit many rows), no integrity, tenant mixing possible.",
          "3NF: single source of truth, FK integrity incl. composite (org_id,id) keys that block cross-org references, smaller updates; queries need joins.",
          "Prices are snapshotted on order_items so historical revenue survives list-price changes.",
        ],
      });
    } catch (e) { return errTool(`compare_designs failed: ${(e as Error).message}`); }
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-05", status: "ok", mcp: "/mcp", dbConfigured: !!env.NEON_URL });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
