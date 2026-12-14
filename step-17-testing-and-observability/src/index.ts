// GarageLink Step 17 — Testing & observability.
// Consolidated tools + structured JSON logs with request ids (Workers Logs /
// observability). Tests: test/ (Vitest against the fetch handler — documented
// in NOTES.md; not the full Workers runtime pool). Evals: evals/ (30 prompts).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface Car { id: string; model: string; year: number; price_pkr: number;
  branch: string; status: "available" | "sold" | "reserved"; }
export const CARS: Car[] = [
  { id: "car-001", model: "Toyota Corolla Altis 1.8", year: 2024, price_pkr: 7450000, branch: "PECHS Karachi", status: "available" },
  { id: "car-002", model: "Honda Civic RS", year: 2023, price_pkr: 9200000, branch: "PECHS Karachi", status: "available" },
  { id: "car-003", model: "Suzuki Swift GLX", year: 2024, price_pkr: 4650000, branch: "North Nazimabad", status: "reserved" },
  { id: "car-004", model: "Kia Picanto AT", year: 2022, price_pkr: 3850000, branch: "North Nazimabad", status: "available" },
  { id: "car-005", model: "Hyundai Tucson AWD", year: 2023, price_pkr: 11400000, branch: "PECHS Karachi", status: "sold" },
  { id: "car-006", model: "Toyota Fortuner Sigma 4", year: 2024, price_pkr: 18900000, branch: "DHA Karachi", status: "available" },
];
export const SALES = [
  { month: "2026-10", branch: "PECHS Karachi", units: 14, revenue_pkr: 96500000 },
  { month: "2026-11", branch: "PECHS Karachi", units: 17, revenue_pkr: 118200000 },
  { month: "2026-11", branch: "North Nazimabad", units: 9, revenue_pkr: 54100000 },
  { month: "2026-12", branch: "PECHS Karachi", units: 6, revenue_pkr: 42300000 },
];

const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
export function log(level: string, msg: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ ts: new Date().toISOString(), level, service: "garagelink-step-17", msg, ...fields }));
}

function buildServer(requestId: string): McpServer {
  const server = new McpServer({ name: "garagelink-step-17", version: "1.0.0" });

  server.registerTool("list_cars", {
    title: "List cars", description: "List GarageLink cars, optionally filtered by branch/status/max price (PKR).",
    inputSchema: { branch: z.string().optional(),
      status: z.enum(["available", "sold", "reserved"]).optional(),
      max_price_pkr: z.number().int().positive().optional() },
  }, async ({ branch, status, max_price_pkr }) => {
    const out = CARS.filter((c) => (!branch || c.branch === branch) &&
      (!status || c.status === status) && (!max_price_pkr || c.price_pkr <= max_price_pkr));
    log("info", "tool.list_cars", { request_id: requestId, results: out.length });
    return json({ count: out.length, cars: out });
  });

  server.registerTool("get_car", {
    title: "Get car", description: "Get one car by id (e.g. car-001).",
    inputSchema: { id: z.string().min(1) },
  }, async ({ id }) => {
    const car = CARS.find((c) => c.id === id);
    log("info", "tool.get_car", { request_id: requestId, id, found: !!car });
    return car ? json(car) : { content: [{ type: "text" as const, text: `Error: car ${id} not found` }], isError: true };
  });

  server.registerTool("sales_summary", {
    title: "Sales summary", description: "Units and revenue (PKR) by month/branch, optionally one month (YYYY-MM).",
    inputSchema: { month: z.string().regex(/^\d{4}-\d{2}$/).optional() },
  }, async ({ month }) => {
    const rows = SALES.filter((s) => !month || s.month === month);
    log("info", "tool.sales_summary", { request_id: requestId, month: month ?? "all" });
    return json({ rows, total_units: rows.reduce((a, r) => a + r.units, 0),
      total_revenue_pkr: rows.reduce((a, r) => a + r.revenue_pkr, 0) });
  });

  return server;
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const requestId = request.headers.get("x-request-id") ?? crypto.randomUUID();
    const started = Date.now();
    let res: Response;
    if (url.pathname === "/" || url.pathname === "/health") {
      res = Response.json({ service: "garagelink-step-17", status: "ok", mcp: "/mcp" });
    } else if (url.pathname !== "/mcp") {
      res = new Response("Not found", { status: 404 });
    } else {
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined, enableJsonResponse: true });
      await buildServer(requestId).connect(transport);
      res = await transport.handleRequest(request);
    }
    log("info", "http.request", { request_id: requestId, method: request.method,
      path: url.pathname, status: res.status, duration_ms: Date.now() - started });
    const headers = new Headers(res.headers);
    headers.set("x-request-id", requestId);
    return new Response(res.body, { status: res.status, headers });
  },
};
