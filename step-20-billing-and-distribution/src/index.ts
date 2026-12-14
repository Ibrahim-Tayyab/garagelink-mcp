// GarageLink Step 20 — Billing & distribution.
// Plans/subscriptions/usage in Neon schema step20 (production branch).
// Per-org limits counter in a Durable Object org:<orgId>.
// Stripe TEST mode only: checkout creation needs STRIPE_SECRET_KEY (test key)
// in env — otherwise a clear setup error. Webhook signature verification is
// constructEvent-style HMAC (t=...,v1=...) and idempotent; the org/plan are
// resolved from the stored checkout-session mapping, never from client input.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { neon } from "@neondatabase/serverless";
import { z } from "zod";

export interface Env {
  NEON_URL?: string; ORG_LIMITER: DurableObjectNamespace;
  STRIPE_SECRET_KEY?: string; STRIPE_WEBHOOK_SECRET?: string;
}
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));
const err = (t: string) => ({ content: [{ type: "text" as const, text: `Error: ${t}` }], isError: true });

export const PLANS = [
  { id: "free", name: "Free", price_pkr_month: 0, monthly_tool_calls: 200, branches: 1 },
  { id: "pro", name: "Pro", price_pkr_month: 18000, monthly_tool_calls: 5000, branches: 3 },
  { id: "team", name: "Team", price_pkr_month: 35000, monthly_tool_calls: 25000, branches: 10 },
];

function sql(env: Env) {
  if (!env.NEON_URL) throw new Error("NEON_URL secret not set — see DISTRIBUTION.md setup");
  return neon(env.NEON_URL);
}
export async function ensureBillingSchema(env: Env) {
  const q = sql(env);
  await q`CREATE SCHEMA IF NOT EXISTS step20`;
  await q`CREATE TABLE IF NOT EXISTS step20.plans(id TEXT PRIMARY KEY, name TEXT,
    price_pkr_month INTEGER, monthly_tool_calls INTEGER, branches INTEGER)`;
  await q`CREATE TABLE IF NOT EXISTS step20.subscriptions(org_id TEXT PRIMARY KEY,
    plan_id TEXT REFERENCES step20.plans(id), status TEXT, updated_at TIMESTAMPTZ DEFAULT now())`;
  await q`CREATE TABLE IF NOT EXISTS step20.usage(org_id TEXT, month TEXT, tool_calls INTEGER DEFAULT 0,
    PRIMARY KEY(org_id, month))`;
  await q`CREATE TABLE IF NOT EXISTS step20.checkout_sessions(session_id TEXT PRIMARY KEY,
    org_id TEXT, plan_id TEXT, created_at TIMESTAMPTZ DEFAULT now())`;
  await q`CREATE TABLE IF NOT EXISTS step20.processed_events(event_id TEXT PRIMARY KEY,
    processed_at TIMESTAMPTZ DEFAULT now())`;
  for (const p of PLANS)
    await q`INSERT INTO step20.plans VALUES (${p.id},${p.name},${p.price_pkr_month},${p.monthly_tool_calls},${p.branches})
            ON CONFLICT (id) DO UPDATE SET price_pkr_month=EXCLUDED.price_pkr_month,
            monthly_tool_calls=EXCLUDED.monthly_tool_calls, branches=EXCLUDED.branches`;
}
async function planForOrg(env: Env, orgId: string) {
  await ensureBillingSchema(env);
  const q = sql(env);
  await q`INSERT INTO step20.subscriptions(org_id, plan_id, status) VALUES (${orgId},'free','active')
          ON CONFLICT (org_id) DO NOTHING`;
  const rows = await q`SELECT s.org_id, s.status, p.* FROM step20.subscriptions s
    JOIN step20.plans p ON p.id=s.plan_id WHERE s.org_id=${orgId}`;
  return rows[0];
}

// ---------- Stripe webhook signature (constructEvent-style) ----------
export async function verifyStripeSignature(
  payload: string, header: string, secret: string, toleranceSec = 300,
): Promise<boolean> {
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]));
  if (!parts.t || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - Number(parts.t)) > toleranceSec) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key,
    new TextEncoder().encode(`${parts.t}.${payload}`)));
  const hex = [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (hex.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

/** Idempotent webhook handling. Returns what happened (for tests/logs). */
export async function handleStripeEvent(env: Env, event: any): Promise<string> {
  await ensureBillingSchema(env);
  const q = sql(env);
  const seen = await q`INSERT INTO step20.processed_events(event_id) VALUES (${event.id})
    ON CONFLICT (event_id) DO NOTHING RETURNING event_id`;
  if (seen.length === 0) return "duplicate_ignored";
  if (event.type === "checkout.session.completed") {
    const sessionId = event.data.object.id;
    const map = await q`SELECT org_id, plan_id FROM step20.checkout_sessions WHERE session_id=${sessionId}`;
    if (map.length === 0) return "unknown_session_ignored";
    await q`INSERT INTO step20.subscriptions(org_id, plan_id, status)
      VALUES (${map[0].org_id}, ${map[0].plan_id}, 'active')
      ON CONFLICT (org_id) DO UPDATE SET plan_id=EXCLUDED.plan_id, status='active', updated_at=now()`;
    return `upgraded:${map[0].org_id}:${map[0].plan_id}`;
  }
  if (event.type === "customer.subscription.deleted") {
    const orgId = event.data.object.metadata?.org_id;
    if (orgId) await q`UPDATE step20.subscriptions SET plan_id='free', status='canceled', updated_at=now() WHERE org_id=${orgId}`;
    return "downgraded_to_free";
  }
  return "ignored_type";
}

// ---------- Durable Object: per-org monthly counter ----------
export class OrgLimiter {
  constructor(private state: DurableObjectState) {}
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const month = new Date().toISOString().slice(0, 7);
    const key = `calls:${month}`;
    const current = (await this.state.storage.get<number>(key)) ?? 0;
    if (url.pathname === "/record") {
      const n = Number(url.searchParams.get("n") ?? 1);
      await this.state.storage.put(key, current + n);
      return Response.json({ month, used: current + n });
    }
    return Response.json({ month, used: current });
  }
}
function limiter(env: Env, orgId: string) {
  return env.ORG_LIMITER.get(env.ORG_LIMITER.idFromName(`org:${orgId}`));
}

const PLAN_WIDGET = (p: any) => `<!doctype html><html><head><meta charset="utf-8">
<style>body{font-family:system-ui,sans-serif;margin:16px;color:#14202e}.card{border:1px solid #d7dee8;border-radius:10px;padding:14px}</style>
</head><body><div class="card"><h2>GarageLink ${p.name} plan</h2>
<p>PKR ${Number(p.price_pkr_month).toLocaleString("en-PK")} / month · ${p.monthly_tool_calls} tool calls · ${p.branches} branch(es)</p>
<p>Org: ${p.org_id} · Status: ${p.status}</p></div></body></html>`;

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-20", version: "1.0.0" });
  server.registerResource("Plan widget", "ui://garage/plan",
    { title: "Plan widget", description: "Current-plan card (rendered per org by get_my_plan)", mimeType: "text/html" },
    async () => ({ contents: [{ uri: "ui://garage/plan", mimeType: "text/html",
      text: PLAN_WIDGET({ name: "Free", price_pkr_month: 0, monthly_tool_calls: 200, branches: 1, org_id: "(call get_my_plan)", status: "—" }) }] }));

  server.registerTool("get_my_plan", { title: "My plan",
    description: "Current plan for an org (auto-creates a Free subscription) + plan widget. Prices in PKR.",
    inputSchema: { org_id: z.string().min(1).default("demo-org") } },
    async ({ org_id }) => {
      try {
        const p = await planForOrg(env, org_id);
        return { content: [
          { type: "text" as const, text: JSON.stringify(p, null, 2) },
          { type: "resource" as const, resource: { uri: "ui://garage/plan", mimeType: "text/html", text: PLAN_WIDGET(p) } },
        ] };
      } catch (e: any) { return err(e.message); }
    });

  server.registerTool("list_plans", { title: "List plans",
    description: "All GarageLink plans with PKR pricing and limits.", inputSchema: {} },
    async () => json(PLANS));

  server.registerTool("check_limit", { title: "Check usage limit",
    description: "Check an org's monthly tool-call usage (Durable Object counter) against its plan limit.",
    inputSchema: { org_id: z.string().min(1).default("demo-org") } },
    async ({ org_id }) => {
      try {
        const p = await planForOrg(env, org_id);
        const usage = await (await limiter(env, org_id).fetch("https://do/usage")).json() as any;
        return json({ org_id, plan: p.id, month: usage.month, used: usage.used,
          limit: p.monthly_tool_calls, remaining: Math.max(0, p.monthly_tool_calls - usage.used),
          allowed: usage.used < p.monthly_tool_calls });
      } catch (e: any) { return err(e.message); }
    });

  server.registerTool("record_usage", { title: "Record usage",
    description: "Record n tool calls against an org's monthly counter (DO + Neon usage table).",
    inputSchema: { org_id: z.string().min(1).default("demo-org"), n: z.number().int().min(1).max(1000).default(1) } },
    async ({ org_id, n }) => {
      try {
        await ensureBillingSchema(env);
        const usage = await (await limiter(env, org_id).fetch(`https://do/record?n=${n}`)).json() as any;
        const q = sql(env);
        await q`INSERT INTO step20.usage(org_id, month, tool_calls) VALUES (${org_id}, ${usage.month}, ${n})
          ON CONFLICT (org_id, month) DO UPDATE SET tool_calls=step20.usage.tool_calls+EXCLUDED.tool_calls`;
        return json({ org_id, month: usage.month, used: usage.used });
      } catch (e: any) { return err(e.message); }
    });

  server.registerTool("create_checkout_session", { title: "Create Stripe Checkout session (TEST mode)",
    description: "Create a Stripe Checkout session (test mode) to upgrade an org. Requires STRIPE_SECRET_KEY (sk_test_...) secret; returns a clear setup error when unset. Never use a live key here.",
    inputSchema: { org_id: z.string().min(1), plan_id: z.enum(["pro", "team"]) } },
    async ({ org_id, plan_id }) => {
      if (!env.STRIPE_SECRET_KEY)
        return err("Stripe not configured: set a TEST-mode key with `wrangler secret put STRIPE_SECRET_KEY` (sk_test_...) and STRIPE_WEBHOOK_SECRET (whsec_...). See DISTRIBUTION.md. No checkout was created.");
      if (!env.STRIPE_SECRET_KEY.startsWith("sk_test_"))
        return err("Refusing: STRIPE_SECRET_KEY is not a test-mode key (must start sk_test_).");
      const plan = PLANS.find((p) => p.id === plan_id)!;
      const form = new URLSearchParams({
        mode: "subscription",
        success_url: "https://garagelink-step-20.garagelink.workers.dev/health?checkout=success",
        cancel_url: "https://garagelink-step-20.garagelink.workers.dev/health?checkout=cancel",
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": "pkr",
        "line_items[0][price_data][unit_amount]": String(plan.price_pkr_month * 100),
        "line_items[0][price_data][recurring][interval]": "month",
        "line_items[0][price_data][product_data][name]": `GarageLink ${plan.name}`,
        "metadata[org_id]": org_id, "metadata[plan_id]": plan_id,
      });
      const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
          "content-type": "application/x-www-form-urlencoded" },
        body: form,
      });
      const body: any = await res.json();
      if (!res.ok) return err(`Stripe error: ${body.error?.message ?? res.status}`);
      await ensureBillingSchema(env);
      const q = sql(env);
      await q`INSERT INTO step20.checkout_sessions(session_id, org_id, plan_id)
        VALUES (${body.id}, ${org_id}, ${plan_id}) ON CONFLICT (session_id) DO NOTHING`;
      return json({ checkout_url: body.url, session_id: body.id, org_id, plan_id, mode: "test" });
    });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health")
      return Response.json({ service: "garagelink-step-20", status: "ok", mcp: "/mcp",
        stripe_configured: !!env.STRIPE_SECRET_KEY });
    if (url.pathname === "/webhooks/stripe" && request.method === "POST") {
      if (!env.STRIPE_WEBHOOK_SECRET)
        return Response.json({ error: "STRIPE_WEBHOOK_SECRET not set" }, { status: 503 });
      const payload = await request.text();
      const ok = await verifyStripeSignature(payload,
        request.headers.get("stripe-signature") ?? "", env.STRIPE_WEBHOOK_SECRET);
      if (!ok) return Response.json({ error: "bad signature" }, { status: 400 });
      const outcome = await handleStripeEvent(env, JSON.parse(payload));
      return Response.json({ received: true, outcome });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
