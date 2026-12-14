// GarageLink Step 19 — Generative UI dashboard.
// Widget library served as ui:// resources (self-contained HTML, no external
// assets); dashboard tools return text JSON + an embedded ui:// resource the
// host can render. Intent map: INTENTS.md. Evals: evals/ (20 prompts).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

const DATA = {
  kpis: { cars_in_stock: 42, parts_skus: 318, sales_this_month_pkr: 42300000,
    units_sold_this_month: 6, open_leads: 27, test_drives_booked: 11 },
  inventory: [
    { id: "car-001", model: "Toyota Corolla Altis 1.8", year: 2024, price_pkr: 7450000, branch: "PECHS Karachi", status: "available" },
    { id: "car-002", model: "Honda Civic RS", year: 2023, price_pkr: 9200000, branch: "PECHS Karachi", status: "available" },
    { id: "car-003", model: "Suzuki Swift GLX", year: 2024, price_pkr: 4650000, branch: "North Nazimabad", status: "reserved" },
    { id: "car-004", model: "Kia Picanto AT", year: 2022, price_pkr: 3850000, branch: "North Nazimabad", status: "available" },
    { id: "car-006", model: "Toyota Fortuner Sigma 4", year: 2024, price_pkr: 18900000, branch: "DHA Karachi", status: "available" },
  ],
  sales: [
    { month: "2026-08", revenue_pkr: 71200000 }, { month: "2026-09", revenue_pkr: 88400000 },
    { month: "2026-10", revenue_pkr: 96500000 }, { month: "2026-11", revenue_pkr: 172300000 },
    { month: "2026-12", revenue_pkr: 42300000 },
  ],
};
const pkr = (n: number) => "PKR " + n.toLocaleString("en-PK");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const shell = (title: string, body: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
   body{font-family:system-ui,sans-serif;margin:16px;color:#14202e}h2{margin:0 0 12px}
   .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
   .card{border:1px solid #d7dee8;border-radius:10px;padding:12px}.card b{font-size:20px;display:block}
   table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e3e9f2;padding:6px;text-align:left}
   .bar{height:18px;background:#0f6f5c;border-radius:4px}label{display:block;margin:8px 0 2px}
   input,select{width:100%;padding:8px;border:1px solid #c4cfdd;border-radius:6px}</style></head>
   <body><h2>${esc(title)}</h2>${body}</body></html>`;

export const WIDGETS: Record<string, { title: string; html: () => string }> = {
  "ui://garage/kpi-card": { title: "GarageLink KPIs", html: () => shell("GarageLink KPIs",
    `<div class="grid">${Object.entries(DATA.kpis).map(([k, v]) =>
      `<div class="card"><span>${esc(k.replace(/_/g, " "))}</span><b>${k.includes("pkr") ? pkr(v) : v}</b></div>`).join("")}</div>`) },
  "ui://garage/inventory-table": { title: "Inventory", html: () => shell("Car inventory",
    `<table><tr><th>Model</th><th>Year</th><th>Price</th><th>Branch</th><th>Status</th></tr>${
      DATA.inventory.map((c) => `<tr><td>${esc(c.model)}</td><td>${c.year}</td><td>${pkr(c.price_pkr)}</td><td>${esc(c.branch)}</td><td>${esc(c.status)}</td></tr>`).join("")}</table>`) },
  "ui://garage/sales-chart": { title: "Sales chart", html: () => {
    const max = Math.max(...DATA.sales.map((s) => s.revenue_pkr));
    return shell("Monthly sales (PKR)", DATA.sales.map((s) =>
      `<p>${s.month} — ${pkr(s.revenue_pkr)}</p><div class="bar" style="width:${Math.round(s.revenue_pkr / max * 100)}%"></div>`).join(""));
  } },
  "ui://garage/lead-form": { title: "New lead", html: () => shell("New sales lead",
    `<label>Name<input name="name" placeholder="Customer name"></label>
     <label>Phone<input name="phone" placeholder="03xx-xxxxxxx"></label>
     <label>Interested in<select name="model">${DATA.inventory.map((c) => `<option>${esc(c.model)}</option>`).join("")}</select></label>
     <p>Submit by asking the assistant to call <code>lead_form</code> with these values.</p>`) },
  "ui://garage/monthly-report": { title: "Monthly report", html: () => shell("Monthly report — Dec 2026",
    `<p>Units sold: <b>${DATA.kpis.units_sold_this_month}</b> · Revenue: <b>${pkr(DATA.kpis.sales_this_month_pkr)}</b></p>
     <p>Open leads: ${DATA.kpis.open_leads} · Test drives booked: ${DATA.kpis.test_drives_booked} · Cars in stock: ${DATA.kpis.cars_in_stock}</p>`) },
};

function widgetResult(uri: string, data: unknown) {
  return { content: [
    { type: "text" as const, text: JSON.stringify(data, null, 2) },
    { type: "resource" as const, resource: { uri, mimeType: "text/html", text: WIDGETS[uri].html() } },
  ] };
}

function buildServer(): McpServer {
  const server = new McpServer({ name: "garagelink-step-19", version: "1.0.0" });
  for (const [uri, w] of Object.entries(WIDGETS)) {
    server.registerResource(w.title, uri,
      { title: w.title, description: `Self-contained HTML widget: ${w.title}`, mimeType: "text/html" },
      async () => ({ contents: [{ uri, mimeType: "text/html", text: w.html() }] }));
  }
  server.registerTool("dashboard_kpis", { title: "Dashboard KPIs",
    description: "Headline GarageLink KPIs as JSON + KPI-card widget.", inputSchema: {} },
    async () => widgetResult("ui://garage/kpi-card", DATA.kpis));
  server.registerTool("inventory_table", { title: "Inventory table",
    description: "Car inventory as JSON + table widget, optional branch filter.",
    inputSchema: { branch: z.string().optional() } },
    async ({ branch }) => widgetResult("ui://garage/inventory-table",
      DATA.inventory.filter((c) => !branch || c.branch === branch)));
  server.registerTool("sales_chart", { title: "Sales chart",
    description: "Monthly revenue (PKR) as JSON + bar-chart widget.", inputSchema: {} },
    async () => widgetResult("ui://garage/sales-chart", DATA.sales));
  server.registerTool("lead_form", { title: "Lead form / capture lead",
    description: "Without arguments returns the lead-form widget; with name+phone+model records the lead (echoed, demo store).",
    inputSchema: { name: z.string().optional(), phone: z.string().optional(), model: z.string().optional() } },
    async ({ name, phone, model }) => widgetResult("ui://garage/lead-form",
      name && phone ? { recorded: true, lead: { name, phone, model: model ?? null } }
                    : { recorded: false, hint: "fill the form, then call again with name, phone, model" }));
  server.registerTool("monthly_report", { title: "Monthly report",
    description: "Monthly summary as JSON + report widget.", inputSchema: {} },
    async () => widgetResult("ui://garage/monthly-report",
      { month: "2026-12", ...DATA.kpis }));
  return server;
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health")
      return Response.json({ service: "garagelink-step-19", status: "ok", mcp: "/mcp",
        widgets: Object.keys(WIDGETS) });
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer().connect(transport);
    return transport.handleRequest(request);
  },
};
