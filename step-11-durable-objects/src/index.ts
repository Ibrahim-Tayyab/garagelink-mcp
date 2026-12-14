// GarageLink Step 11 — Durable Objects: per-user draft order state.
// One UserState DO per identity `org:<orgId>:user:<userId>` (showroom branch
// = org). DEMO AUTH ONLY: identity comes from x-org-id / x-user-id headers
// or ?org=&user= query params — a real deployment must derive it from a
// verified token, never from client-supplied headers.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

interface Env {
  USER_STATE: { idFromName(name: string): unknown; get(id: unknown): { fetch(req: Request): Promise<Response> } };
}

interface DraftItem { sku: string; name: string; quantity: number; unitPricePkr: number }
const CATALOG: Record<string, { name: string; pricePkr: number }> = {
  "CAR-COR-2024": { name: "Toyota Corolla Altis 1.8 2024", pricePkr: 7850000 },
  "CAR-SWI-2024": { name: "Suzuki Swift GLX CVT 2024", pricePkr: 4650000 },
  "PRT-BRK-001": { name: "Ceramic Brake Pads", pricePkr: 14500 },
  "PRT-BAT-002": { name: "Maintenance-Free Battery 65Ah", pricePkr: 28500 },
  "PRT-TYR-003": { name: "All-Season Tyre 205/55 R16", pricePkr: 32000 },
};
const WRITE_LIMIT_PER_MIN = 20;
const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export class UserState {
  constructor(private state: any) {}

  async alarm() {
    // 24h draft expiry: alarm is (re)set on every draft write.
    await this.state.storage.delete("draft");
    await this.state.storage.put("lastExpiredAt", new Date().toISOString());
  }

  private async checkRateLimit(): Promise<boolean> {
    const now = Date.now();
    const stamps: number[] = (await this.state.storage.get("writeStamps")) ?? [];
    const recent = stamps.filter((t) => now - t < 60_000);
    if (recent.length >= WRITE_LIMIT_PER_MIN) {
      await this.state.storage.put("writeStamps", recent);
      return false;
    }
    recent.push(now);
    await this.state.storage.put("writeStamps", recent);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const draft: DraftItem[] = (await this.state.storage.get("draft")) ?? [];
    const total = draft.reduce((s, i) => s + i.quantity * i.unitPricePkr, 0);

    if (url.pathname === "/view") {
      return Response.json({ items: draft, totalPkr: total });
    }
    // All other routes are writes and count against the rate limit.
    if (!(await this.checkRateLimit())) {
      return Response.json({ error: `Rate limit: max ${WRITE_LIMIT_PER_MIN} writes/user/minute` }, { status: 429 });
    }
    if (url.pathname === "/add") {
      const { sku, quantity } = await request.json() as any;
      const item = CATALOG[sku];
      if (!item) return Response.json({ error: `Unknown SKU ${sku}` }, { status: 400 });
      const existing = draft.find((i) => i.sku === sku);
      if (existing) existing.quantity += quantity;
      else draft.push({ sku, name: item.name, quantity, unitPricePkr: item.pricePkr });
      await this.state.storage.put("draft", draft);
      await this.state.storage.setAlarm(Date.now() + DRAFT_TTL_MS);
      return Response.json({ items: draft, totalPkr: draft.reduce((s, i) => s + i.quantity * i.unitPricePkr, 0) });
    }
    if (url.pathname === "/clear") {
      await this.state.storage.delete("draft");
      await this.state.storage.deleteAlarm();
      return Response.json({ items: [], totalPkr: 0 });
    }
    if (url.pathname === "/submit") {
      if (!draft.length) return Response.json({ error: "Draft is empty" }, { status: 400 });
      const order = {
        orderId: `GL-ORD-${Date.now().toString(36).toUpperCase()}`,
        items: draft, totalPkr: total, submittedAt: new Date().toISOString(),
      };
      const orders = (await this.state.storage.get("orders")) ?? [];
      orders.push(order);
      await this.state.storage.put("orders", orders);
      await this.state.storage.delete("draft");
      await this.state.storage.deleteAlarm();
      return Response.json(order);
    }
    return new Response("Not found", { status: 404 });
  }
}

function identity(request: Request): { org: string; user: string } {
  const url = new URL(request.url);
  return {
    org: request.headers.get("x-org-id") ?? url.searchParams.get("org") ?? "shahrah-e-faisal",
    user: request.headers.get("x-user-id") ?? url.searchParams.get("user") ?? "demo-user",
  };
}

function buildServer(env: Env, request: Request): McpServer {
  const { org, user } = identity(request);
  const stub = env.USER_STATE.get(env.USER_STATE.idFromName(`org:${org}:user:${user}`));
  const call = async (path: string, body?: unknown) => {
    const res = await stub.fetch(new Request(`https://do${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    }));
    const data: any = await res.json();
    if (!res.ok) return { isError: true, content: [{ type: "text" as const, text: data.error ?? `DO error ${res.status}` }] };
    return data;
  };
  const fmt = (d: any) => d.items?.length
    ? `Draft for ${user}@${org}:\n` + d.items.map((i: DraftItem) =>
        `- ${i.quantity} × ${i.name} (${i.sku}) @ PKR ${i.unitPricePkr.toLocaleString("en-PK")}`).join("\n") +
      `\nTotal: PKR ${d.totalPkr.toLocaleString("en-PK")} (expires 24h after last change)`
    : `Draft for ${user}@${org} is empty.`;

  const server = new McpServer({ name: "garagelink-step-11", version: "1.0.0" });
  server.registerTool("add_to_draft", {
    title: "Add to draft order",
    description: "Add a car/part SKU to your per-user draft order (Durable Object state). Identity: x-org-id/x-user-id headers (demo auth).",
    inputSchema: { sku: z.string().min(3), quantity: z.number().int().min(1).max(20).default(1) },
  }, async ({ sku, quantity }) => {
    const d: any = await call("/add", { sku, quantity });
    return d.isError ? d : { content: [{ type: "text", text: fmt(d) }] };
  });
  server.registerTool("view_draft", {
    title: "View draft order", description: "View your current draft order.", inputSchema: {},
  }, async () => ({ content: [{ type: "text", text: fmt(await call("/view")) }] }));
  server.registerTool("clear_draft", {
    title: "Clear draft order", description: "Empty your draft order.", inputSchema: {},
  }, async () => {
    const d: any = await call("/clear", {});
    return d.isError ? d : { content: [{ type: "text", text: fmt(d) }] };
  });
  server.registerTool("submit_draft", {
    title: "Submit draft order", description: "Submit your draft as a GarageLink order and clear the draft.", inputSchema: {},
  }, async () => {
    const d: any = await call("/submit", {});
    return d.isError ? d : { content: [{ type: "text", text:
      `Order ${d.orderId} submitted for ${user}@${org}: ${d.items.length} line(s), total PKR ${d.totalPkr.toLocaleString("en-PK")} at ${d.submittedAt}.` }] };
  });
  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-11", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env, request).connect(transport);
    return transport.handleRequest(request);
  },
};
