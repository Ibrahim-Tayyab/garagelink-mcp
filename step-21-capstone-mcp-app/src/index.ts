// GarageLink Capstone (Step 21) — full product MCP app.
// Car inventory + auto-parts stock, customers, orders, multi-branch tenancy
// (demo JWT/header auth), keyword+filter search (pgvector path noted in
// CLIENT.md), dashboard widget, audit log. Extras: test-drive booking and
// service reminders. Data: D1 garagelink-step-21 (seed.sql, 30+ rows, PKR).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface Env { DB: D1Database; CACHE: KVNamespace; }
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));
const err = (t: string) => ({ content: [{ type: "text" as const, text: `Error: ${t}` }], isError: true });
const id = (p: string) => `${p}_${crypto.randomUUID().slice(0, 8)}`;
const pkr = (n: number) => "PKR " + n.toLocaleString("en-PK");

export interface Identity { org: string; branch: string; role: string; actor: string; }
export function identityFromRequest(req: Request): Identity {
  // Demo auth: unsigned JWT payload or headers. Production: verify IdP JWKS.
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Bearer ")) {
    try {
      const p = JSON.parse(atob(auth.slice(7).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      return { org: p.org ?? "garagelink-demo", branch: p.branch ?? "all",
        role: p.role ?? "sales", actor: p.sub ?? "demo-user" };
    } catch { /* fall through */ }
  }
  return { org: req.headers.get("x-demo-org") ?? "garagelink-demo",
    branch: req.headers.get("x-demo-branch") ?? "all",
    role: req.headers.get("x-demo-role") ?? "sales",
    actor: req.headers.get("x-demo-actor") ?? "demo-user" };
}

async function audit(env: Env, who: Identity, action: string, detail: string) {
  await env.DB.prepare("INSERT INTO audit_log(ts,actor,branch,action,detail) VALUES (?,?,?,?,?)")
    .bind(new Date().toISOString(), who.actor, who.branch, action, detail).run();
}
const branchClause = (who: Identity) => who.branch === "all" ? "" : " AND branch=?";

function buildServer(env: Env, who: Identity): McpServer {
  const server = new McpServer({ name: "garagelink-step-21", version: "1.0.0" });
  const bindBranch = (q: D1PreparedStatement) => who.branch === "all" ? q : q.bind(who.branch);

  server.registerResource("Dashboard", "ui://garage/dashboard",
    { title: "GarageLink dashboard", description: "KPI dashboard widget (live data via dashboard tool)", mimeType: "text/html" },
    async () => ({ contents: [{ uri: "ui://garage/dashboard", mimeType: "text/html",
      text: dashboardHtml(await kpis(env, who)) }] }));

  async function kpis(e: Env, w: Identity) {
    const q = async (sql: string) => ((await bindBranch(e.DB.prepare(sql)).first()) as any)?.n ?? 0;
    return {
      cars_available: await q(`SELECT COUNT(*) n FROM cars WHERE status='available'${branchClause(w)}`),
      parts_skus: await q(`SELECT COUNT(*) n FROM parts WHERE 1=1${branchClause(w)}`),
      low_stock_parts: await q(`SELECT COUNT(*) n FROM parts WHERE stock<=reorder_level${branchClause(w)}`),
      customers: await q("SELECT COUNT(*) n FROM customers"),
      orders: await q(`SELECT COUNT(*) n FROM orders WHERE 1=1${branchClause(w)}`),
      revenue_pkr: await q(`SELECT COALESCE(SUM(amount_pkr),0) n FROM orders WHERE 1=1${branchClause(w)}`),
      test_drives_booked: await q(`SELECT COUNT(*) n FROM test_drives WHERE status='booked'${branchClause(w)}`),
    };
  }
  function dashboardHtml(k: any) {
    const cards = Object.entries(k).map(([key, v]) =>
      `<div class="card"><span>${key.replace(/_/g, " ")}</span><b>${key.includes("pkr") ? pkr(v as number) : v}</b></div>`).join("");
    return `<!doctype html><html><head><meta charset="utf-8"><title>GarageLink dashboard</title>
<style>body{font-family:system-ui,sans-serif;margin:16px;color:#14202e}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.card{border:1px solid #d7dee8;border-radius:10px;padding:12px}.card b{font-size:20px;display:block}</style>
</head><body><h2>GarageLink — ${who.branch === "all" ? "all branches" : who.branch}</h2><div class="grid">${cards}</div></body></html>`;
  }

  server.registerTool("dashboard", { title: "Dashboard",
    description: "Branch KPIs as JSON + dashboard widget.", inputSchema: {} },
    async () => { const k = await kpis(env, who);
      return { content: [{ type: "text" as const, text: JSON.stringify(k, null, 2) },
        { type: "resource" as const, resource: { uri: "ui://garage/dashboard", mimeType: "text/html", text: dashboardHtml(k) } }] }; });

  server.registerTool("list_cars", { title: "List cars",
    description: "List cars in your branch scope, optional status filter.",
    inputSchema: { status: z.enum(["available", "sold", "reserved"]).optional(),
      limit: z.number().int().min(1).max(100).default(30) } },
    async ({ status, limit }) => {
      let sql = `SELECT * FROM cars WHERE 1=1${branchClause(who)}`;
      const binds: unknown[] = who.branch === "all" ? [] : [who.branch];
      if (status) { sql += " AND status=?"; binds.push(status); }
      sql += " ORDER BY price_pkr DESC LIMIT ?"; binds.push(limit);
      const rows = (await env.DB.prepare(sql).bind(...binds).all()).results;
      return json({ count: rows.length, branch_scope: who.branch, cars: rows });
    });

  server.registerTool("search_inventory", { title: "Search inventory",
    description: "Keyword + filter search across cars and parts (semantic-ish: matches model/part keywords, fuel, transmission, price band).",
    inputSchema: { query: z.string().min(1), max_price_pkr: z.number().int().positive().optional(),
      kind: z.enum(["car", "part", "both"]).default("both") } },
    async ({ query, max_price_pkr, kind }) => {
      const like = `%${query.toLowerCase()}%`;
      const out: any = {};
      if (kind !== "part") {
        let sql = `SELECT * FROM cars WHERE lower(model||' '||fuel||' '||transmission||' '||color) LIKE ?${branchClause(who)}`;
        const binds: unknown[] = [like, ...(who.branch === "all" ? [] : [who.branch])];
        if (max_price_pkr) { sql += " AND price_pkr<=?"; binds.push(max_price_pkr); }
        out.cars = (await env.DB.prepare(sql + " ORDER BY price_pkr LIMIT 20").bind(...binds).all()).results;
      }
      if (kind !== "car") {
        let sql = `SELECT * FROM parts WHERE lower(name||' '||category||' '||compatible) LIKE ?${branchClause(who)}`;
        const binds: unknown[] = [like, ...(who.branch === "all" ? [] : [who.branch])];
        if (max_price_pkr) { sql += " AND price_pkr<=?"; binds.push(max_price_pkr); }
        out.parts = (await env.DB.prepare(sql + " ORDER BY price_pkr LIMIT 20").bind(...binds).all()).results;
      }
      await audit(env, who, "search_inventory", query);
      return json(out);
    });

  server.registerTool("get_car", { title: "Get car", description: "One car by id.",
    inputSchema: { id: z.string().min(1) } },
    async ({ id: carId }) => {
      const car = await env.DB.prepare("SELECT * FROM cars WHERE id=?").bind(carId).first();
      return car ? json(car) : err(`car ${carId} not found`);
    });

  server.registerTool("list_parts", { title: "List parts",
    description: "Auto-parts stock, optional low-stock-only filter.",
    inputSchema: { low_stock_only: z.boolean().default(false) } },
    async ({ low_stock_only }) => {
      const sql = `SELECT * FROM parts WHERE 1=1${branchClause(who)}${low_stock_only ? " AND stock<=reorder_level" : ""} ORDER BY category, name LIMIT 60`;
      const rows = (await bindBranch(env.DB.prepare(sql)).all()).results;
      return json({ count: rows.length, parts: rows });
    });

  server.registerTool("add_customer", { title: "Add customer",
    description: "Add a customer (name, phone, optional city).",
    inputSchema: { name: z.string().min(1), phone: z.string().min(7), city: z.string().default("Karachi") } },
    async ({ name, phone, city }) => {
      const cid = id("cus");
      await env.DB.prepare("INSERT INTO customers VALUES (?,?,?,?,?)")
        .bind(cid, name, phone, city, new Date().toISOString()).run();
      await audit(env, who, "add_customer", cid);
      return json({ customer_id: cid, name, phone, city });
    });

  server.registerTool("create_order", { title: "Create order",
    description: "Create an order for a car or part; marks a car sold / decrements part stock; audit-logged.",
    inputSchema: { customer_id: z.string().min(1), item_id: z.string().min(1),
      kind: z.enum(["car", "part"]), qty: z.number().int().min(1).default(1) } },
    async ({ customer_id, item_id, kind, qty }) => {
      const cust = await env.DB.prepare("SELECT * FROM customers WHERE id=?").bind(customer_id).first();
      if (!cust) return err(`customer ${customer_id} not found`);
      let amount = 0, branch = who.branch === "all" ? "PECHS Karachi" : who.branch, label = item_id;
      if (kind === "car") {
        const car: any = await env.DB.prepare("SELECT * FROM cars WHERE id=?").bind(item_id).first();
        if (!car) return err(`car ${item_id} not found`);
        if (car.status !== "available") return err(`car ${item_id} is ${car.status}`);
        amount = car.price_pkr; branch = car.branch; label = car.model;
        await env.DB.prepare("UPDATE cars SET status='sold' WHERE id=?").bind(item_id).run();
      } else {
        const part: any = await env.DB.prepare("SELECT * FROM parts WHERE id=?").bind(item_id).first();
        if (!part) return err(`part ${item_id} not found`);
        if (part.stock < qty) return err(`only ${part.stock} in stock`);
        amount = part.price_pkr * qty; branch = part.branch; label = part.name;
        await env.DB.prepare("UPDATE parts SET stock=stock-? WHERE id=?").bind(qty, item_id).run();
      }
      const oid = id("ord");
      await env.DB.prepare("INSERT INTO orders VALUES (?,?,?,?,?,?,?,?)")
        .bind(oid, customer_id, item_id, kind, qty, amount, branch, new Date().toISOString()).run();
      await audit(env, who, "create_order", `${oid} ${label} ${pkr(amount)}`);
      return json({ order_id: oid, item: label, amount_pkr: amount, branch });
    });

  server.registerTool("list_orders", { title: "List orders",
    description: "Recent orders in branch scope.", inputSchema: { limit: z.number().int().min(1).max(50).default(20) } },
    async ({ limit }) => {
      const sql = `SELECT o.*, c.name customer FROM orders o JOIN customers c ON c.id=o.customer_id WHERE 1=1${branchClause(who).replace("branch", "o.branch")} ORDER BY o.rowid DESC LIMIT ?`;
      const binds = who.branch === "all" ? [limit] : [who.branch, limit];
      return json((await env.DB.prepare(sql).bind(...binds).all()).results);
    });

  server.registerTool("book_test_drive", { title: "Book test drive (extra)",
    description: "Book a test drive for an available car (justified extra: converts showroom leads).",
    inputSchema: { car_id: z.string().min(1), customer_name: z.string().min(1),
      phone: z.string().min(7), when_iso: z.string().min(10) } },
    async ({ car_id, customer_name, phone, when_iso }) => {
      const car: any = await env.DB.prepare("SELECT * FROM cars WHERE id=?").bind(car_id).first();
      if (!car) return err(`car ${car_id} not found`);
      if (car.status === "sold") return err("car already sold");
      const tid = id("td");
      await env.DB.prepare("INSERT INTO test_drives VALUES (?,?,?,?,?,?,?)")
        .bind(tid, car_id, customer_name, phone, when_iso, car.branch, "booked").run();
      await audit(env, who, "book_test_drive", `${tid} ${car.model}`);
      return json({ test_drive_id: tid, car: car.model, branch: car.branch, when: when_iso, status: "booked" });
    });

  server.registerTool("service_reminders", { title: "Service reminders (extra)",
    description: "Customers due a service reminder (justified extra: repeat workshop revenue). Optional due-before date.",
    inputSchema: { due_before: z.string().optional() } },
    async ({ due_before }) => {
      const rows = due_before
        ? (await env.DB.prepare("SELECT * FROM service_reminders WHERE due_date<=? ORDER BY due_date").bind(due_before).all()).results
        : (await env.DB.prepare("SELECT * FROM service_reminders ORDER BY due_date LIMIT 30").all()).results;
      return json({ count: rows.length, reminders: rows });
    });

  server.registerTool("sales_summary", { title: "Sales summary",
    description: "Revenue (PKR) and units by branch.", inputSchema: {} },
    async () => json((await env.DB.prepare(
      "SELECT branch, COUNT(*) orders, SUM(amount_pkr) revenue_pkr FROM orders GROUP BY branch").all()).results));

  server.registerTool("audit_log", { title: "Audit log",
    description: "Recent audit entries (manager role only in demo auth).",
    inputSchema: { limit: z.number().int().min(1).max(50).default(20) } },
    async ({ limit }) => {
      if (who.role !== "manager" && who.role !== "admin")
        return err("audit_log requires role manager (set x-demo-role: manager)");
      return json((await env.DB.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?")
        .bind(limit).all()).results);
    });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health")
      return Response.json({ service: "garagelink-step-21", status: "ok", mcp: "/mcp",
        product: "GarageLink capstone" });
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env, identityFromRequest(request)).connect(transport);
    return transport.handleRequest(request);
  },
};
