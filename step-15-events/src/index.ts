// GarageLink Step 15 — Events: transactional outbox (D1) -> Queue + signed webhooks.
// Events: order.created, sales.threshold_reached. See NOTES.md for the honest
// status of the MCP "Events extension" (beta/proposal; not relied on here).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface Env {
  DB: D1Database;
  WEBHOOKS: KVNamespace;
  EVENTS_QUEUE: Queue;
  WEBHOOK_SIGNING_SECRET?: string;
  SALES_THRESHOLD_PKR?: string;
}

const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));
const nowIso = () => new Date().toISOString();
const id = (p: string) => `${p}_${crypto.randomUUID().slice(0, 8)}`;

export async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ensureSchema(db: D1Database) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS orders(
      id TEXT PRIMARY KEY, customer TEXT, item TEXT, amount_pkr INTEGER,
      branch TEXT, created_at TEXT)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS outbox(
      id TEXT PRIMARY KEY, type TEXT, payload TEXT, created_at TEXT,
      published_at TEXT, attempts INTEGER DEFAULT 0)`),
  ]);
}

/** Relay unpublished outbox rows to the Queue and to registered webhooks. */
export async function relayOutbox(env: Env, limit = 20): Promise<{ relayed: number; webhooks: number }> {
  await ensureSchema(env.DB);
  const rows = (await env.DB.prepare(
    "SELECT * FROM outbox WHERE published_at IS NULL ORDER BY created_at LIMIT ?",
  ).bind(limit).all()).results as any[];
  const subs = await listWebhooks(env);
  let webhooks = 0;
  for (const row of rows) {
    const event = { id: row.id, type: row.type, created_at: row.created_at, data: JSON.parse(row.payload) };
    await env.EVENTS_QUEUE.send(event);
    const body = JSON.stringify(event);
    for (const sub of subs.filter((s) => s.events.includes(row.type) || s.events.includes("*"))) {
      try {
        const sig = await hmacHex(env.WEBHOOK_SIGNING_SECRET ?? "dev-only-secret", body);
        const res = await fetch(sub.url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-garagelink-event": row.type,
            "x-garagelink-signature": `sha256=${sig}` },
          body,
        });
        if (res.ok) webhooks++;
      } catch { /* subscriber down: queue copy remains the durable record */ }
    }
    await env.DB.prepare(
      "UPDATE outbox SET published_at=?, attempts=attempts+1 WHERE id=?",
    ).bind(nowIso(), row.id).run();
  }
  return { relayed: rows.length, webhooks };
}

async function listWebhooks(env: Env): Promise<{ url: string; events: string[] }[]> {
  const raw = await env.WEBHOOKS.get("subscribers");
  return raw ? JSON.parse(raw) : [];
}

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-15", version: "1.0.0" });
  const threshold = Number(env.SALES_THRESHOLD_PKR ?? 5000000);

  server.registerTool("create_order", {
    title: "Create order (emits events)",
    description: "Create a car/parts order. Writes the order AND its order.created outbox event in one D1 batch (transactional outbox); emits sales.threshold_reached once per day when daily sales cross the PKR threshold.",
    inputSchema: {
      customer: z.string().min(1), item: z.string().min(1),
      amount_pkr: z.number().int().positive(),
      branch: z.string().default("PECHS Karachi"),
    },
  }, async ({ customer, item, amount_pkr, branch }) => {
    await ensureSchema(env.DB);
    const orderId = id("ord"), eventId = id("evt"), ts = nowIso();
    const payload = { order_id: orderId, customer, item, amount_pkr, branch };
    // Transactional outbox: order + event in ONE batch — never one without the other.
    await env.DB.batch([
      env.DB.prepare("INSERT INTO orders VALUES (?,?,?,?,?,?)")
        .bind(orderId, customer, item, amount_pkr, branch, ts),
      env.DB.prepare("INSERT INTO outbox(id,type,payload,created_at) VALUES (?,?,?,?)")
        .bind(eventId, "order.created", JSON.stringify(payload), ts),
    ]);
    const today = ts.slice(0, 10);
    const sum = (await env.DB.prepare(
      "SELECT COALESCE(SUM(amount_pkr),0) s FROM orders WHERE substr(created_at,1,10)=?",
    ).bind(today).first()) as any;
    let thresholdEvent: string | null = null;
    if (sum.s >= threshold) {
      const already = await env.DB.prepare(
        "SELECT id FROM outbox WHERE type='sales.threshold_reached' AND substr(created_at,1,10)=?",
      ).bind(today).first();
      if (!already) {
        thresholdEvent = id("evt");
        await env.DB.prepare("INSERT INTO outbox(id,type,payload,created_at) VALUES (?,?,?,?)")
          .bind(thresholdEvent, "sales.threshold_reached",
            JSON.stringify({ date: today, total_pkr: sum.s, threshold_pkr: threshold }), ts).run();
      }
    }
    const relay = await relayOutbox(env).catch(() => ({ relayed: 0, webhooks: 0 }));
    return json({ order_id: orderId, event_id: eventId, threshold_event_id: thresholdEvent,
      daily_total_pkr: sum.s, relay });
  });

  server.registerTool("list_recent_events", {
    title: "List recent events (fallback)",
    description: "Fallback polling tool: recent events from the outbox (newest first). Use when a client cannot receive pushed events/webhooks.",
    inputSchema: { limit: z.number().int().min(1).max(50).default(10),
      type: z.enum(["order.created", "sales.threshold_reached"]).optional() },
  }, async ({ limit, type }) => {
    await ensureSchema(env.DB);
    const q = type
      ? env.DB.prepare("SELECT * FROM outbox WHERE type=? ORDER BY created_at DESC LIMIT ?").bind(type, limit)
      : env.DB.prepare("SELECT * FROM outbox ORDER BY created_at DESC LIMIT ?").bind(limit);
    const rows = (await q.all()).results as any[];
    return json(rows.map((r) => ({ id: r.id, type: r.type, created_at: r.created_at,
      published_at: r.published_at, data: JSON.parse(r.payload) })));
  });

  server.registerTool("relay_outbox", {
    title: "Relay outbox now",
    description: "Publish unpublished outbox events to the Cloudflare Queue and registered webhooks (also runs on a 5-minute cron).",
    inputSchema: {},
  }, async () => json(await relayOutbox(env)));

  server.registerTool("register_webhook", {
    title: "Register webhook subscriber",
    description: "Register an HTTPS URL to receive signed event POSTs (x-garagelink-signature: sha256=HMAC). Stored in KV.",
    inputSchema: { url: z.string().url(),
      events: z.array(z.enum(["order.created", "sales.threshold_reached", "*"])).default(["*"]) },
  }, async ({ url, events }) => {
    if (!url.startsWith("https://")) return text("Error: webhook URL must be https://");
    const subs = await listWebhooks(env);
    const existing = subs.findIndex((s) => s.url === url);
    if (existing >= 0) subs[existing] = { url, events }; else subs.push({ url, events });
    await env.WEBHOOKS.put("subscribers", JSON.stringify(subs));
    return json({ registered: url, events, total_subscribers: subs.length });
  });

  server.registerTool("list_webhooks", {
    title: "List webhook subscribers", description: "List registered webhook URLs and their event filters.",
    inputSchema: {},
  }, async () => json(await listWebhooks(env)));

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health")
      return Response.json({ service: "garagelink-step-15", status: "ok", mcp: "/mcp",
        events: ["order.created", "sales.threshold_reached"] });
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
  async scheduled(_e: ScheduledEvent, env: Env) { await relayOutbox(env); },
  async queue(batch: MessageBatch<any>) {
    for (const m of batch.messages) {
      console.log(JSON.stringify({ queue_event: m.body?.type, id: m.body?.id }));
      m.ack();
    }
  },
};
