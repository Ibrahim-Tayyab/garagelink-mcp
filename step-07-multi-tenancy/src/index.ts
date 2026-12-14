// GarageLink Step 07 — Multi-tenancy: JWT identity + KV tenant store,
// tenant context re-checked against KV on every request, shared vs
// dedicated DB routing decision, admin-gated member management.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }):
    Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}
export interface Env { TENANTS: KVLike; AUTH_SECRET: string }

export type Role = "member" | "admin";
export type Tier = "free" | "pro" | "enterprise";
export interface TenantCtx { orgId: string; userId: string; role: Role; tier: Tier }
export interface OrgMeta { id: string; name: string; tier: Tier; createdAt: string }
export interface UserRec { id: string; email: string; name: string; passwordHash: string; salt: string; iterations: number }
export interface Claims { sub: string; email: string; name: string; iat: number; exp: number }

// ---- DB routing decision (pure, unit-tested) ----
export interface DbRoute { mode: "shared" | "dedicated"; target: string; reason: string }
export function routeDatabase(ctx: Pick<TenantCtx, "orgId" | "tier">): DbRoute {
  if (ctx.tier === "enterprise") {
    return { mode: "dedicated", target: `neon-branch-${ctx.orgId}`,
      reason: "Enterprise tenants get a dedicated Neon branch/database for isolation and noisy-neighbour protection." };
  }
  return { mode: "shared", target: "neon-shared (RLS by org_id, step 06)",
    reason: `${ctx.tier} tenants share one database; Postgres RLS on app.org_id enforces isolation.` };
}

// ---- crypto (same approach as step 04: PBKDF2 + HS256 via WebCrypto) ----
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer | Uint8Array) => [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array(s.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
const b64url = (data: string | Uint8Array) => {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const ITERATIONS = 100_000;
export async function hashPassword(password: string, saltHex?: string) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  return { hash: hex(bits), salt: hex(salt), iterations: ITERATIONS };
}
async function hmacKey(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function signJwt(c: Omit<Claims, "iat" | "exp">, secret: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ ...c, iat: now, exp: now + 86400 }));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}
export async function verifyJwt(token: string, secret: string): Promise<Claims | null> {
  const p = token.split(".");
  if (p.length !== 3) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), unb64url(p[2]), enc.encode(`${p[0]}.${p[1]}`));
    if (!ok) return null;
    const claims = JSON.parse(new TextDecoder().decode(unb64url(p[1]))) as Claims;
    return claims.sub && claims.exp > Math.floor(Date.now() / 1000) ? claims : null;
  } catch { return null; }
}

// ---- KV tenant store ----
const getJson = async <T>(kv: KVLike, key: string): Promise<T | null> => {
  const raw = await kv.get(key);
  return raw ? JSON.parse(raw) as T : null;
};
export async function membershipsOf(kv: KVLike, userId: string): Promise<{ orgId: string; role: Role }[]> {
  const { keys } = await kv.list({ prefix: `member-by-user:${userId}:` });
  const out = [];
  for (const k of keys) {
    const rec = await getJson<{ orgId: string; role: Role }>(kv, k.name);
    if (rec) out.push(rec);
  }
  return out;
}
export async function setMembership(kv: KVLike, orgId: string, userId: string, role: Role) {
  const rec = JSON.stringify({ orgId, userId, role });
  await kv.put(`member:${orgId}:${userId}`, rec);
  await kv.put(`member-by-user:${userId}:${orgId}`, rec);
}
export async function deleteMembership(kv: KVLike, orgId: string, userId: string) {
  await kv.delete(`member:${orgId}:${userId}`);
  await kv.delete(`member-by-user:${userId}:${orgId}`);
}

/** Resolve + re-check tenant context from KV (never trust JWT role claims). */
export async function resolveTenant(kv: KVLike, claims: Claims, orgId?: string): Promise<TenantCtx> {
  const memberships = await membershipsOf(kv, claims.sub);
  if (!memberships.length) throw new Error("You do not belong to any company yet.");
  const chosen = orgId ? memberships.find((m) => m.orgId === orgId) : memberships[0];
  if (!chosen) throw new Error(`Access denied: you are not a member of ${orgId}.`);
  const org = await getJson<OrgMeta>(kv, `org:${chosen.orgId}:meta`);
  if (!org) throw new Error(`Company ${chosen.orgId} no longer exists.`);
  return { orgId: chosen.orgId, userId: claims.sub, role: chosen.role, tier: org.tier };
}

const jsonTool = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
const errTool = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });
const orgIdArg = z.string().regex(/^org-[a-z0-9-]{2,40}$/).optional()
  .describe("Company/org id; optional if you belong to exactly one company");

export function buildServer(env: Env, claims: Claims): McpServer {
  const kv = env.TENANTS;
  const server = new McpServer({ name: "garagelink-step-07", version: "1.0.0" });
  const ro = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  server.registerTool("list_my_companies", {
    title: "List my companies",
    description: "List the GarageLink companies/branches you belong to, with your role, tier and database routing for each. Membership is re-read from the tenant store on every call.",
    inputSchema: {}, annotations: ro,
  }, async () => {
    const memberships = await membershipsOf(kv, claims.sub);
    const companies = [];
    for (const m of memberships) {
      const org = await getJson<OrgMeta>(kv, `org:${m.orgId}:meta`);
      if (org) companies.push({ orgId: org.id, name: org.name, role: m.role, tier: org.tier,
        database: routeDatabase({ orgId: org.id, tier: org.tier }) });
    }
    return jsonTool({ user: { id: claims.sub, email: claims.email }, companies });
  });

  server.registerTool("get_company_settings", {
    title: "Get company settings",
    description: "Get settings for a company you belong to (KV-cached at org:<orgId>:settings). Cross-tenant access is denied.",
    inputSchema: { orgId: orgIdArg }, annotations: ro,
  }, async ({ orgId }) => {
    try {
      const ctx = await resolveTenant(kv, claims, orgId);
      let settings = await getJson<Record<string, unknown>>(kv, `org:${ctx.orgId}:settings`);
      if (!settings) {
        const org = await getJson<OrgMeta>(kv, `org:${ctx.orgId}:meta`);
        settings = { displayName: org?.name ?? ctx.orgId, currency: "PKR", timezone: "Asia/Karachi", orderPrefix: "GL-" };
        await kv.put(`org:${ctx.orgId}:settings`, JSON.stringify(settings));
      }
      return jsonTool({ tenant: ctx, settings });
    } catch (e) { return errTool((e as Error).message); }
  });

  server.registerTool("update_company_settings", {
    title: "Update company settings (admin)",
    description: "Update company settings. Admins only; writes through to the KV cache key org:<orgId>:settings.",
    inputSchema: {
      orgId: orgIdArg,
      displayName: z.string().trim().min(1).max(100).optional(),
      currency: z.string().regex(/^[A-Z]{3}$/).optional(),
      timezone: z.string().min(1).max(60).optional(),
      orderPrefix: z.string().min(1).max(10).optional(),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ orgId, ...patch }) => {
    try {
      const ctx = await resolveTenant(kv, claims, orgId);
      if (ctx.role !== "admin") return errTool("Access denied: only company admins can update settings.");
      const current = await getJson<Record<string, unknown>>(kv, `org:${ctx.orgId}:settings`) ?? {};
      const settings = { ...current, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) };
      await kv.put(`org:${ctx.orgId}:settings`, JSON.stringify(settings));
      return jsonTool({ tenant: ctx, settings });
    } catch (e) { return errTool((e as Error).message); }
  });

  server.registerTool("invite_member", {
    title: "Invite a member (admin)",
    description: "Invite someone to your company by email with a role. Admins only. Existing users join immediately; new emails get a pending invite applied when they register.",
    inputSchema: {
      orgId: orgIdArg,
      email: z.string().email().max(120),
      role: z.enum(["member", "admin"]).default("member"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ orgId, email, role }) => {
    try {
      const ctx = await resolveTenant(kv, claims, orgId);
      if (ctx.role !== "admin") return errTool("Access denied: only company admins can invite members.");
      const normalized = email.trim().toLowerCase();
      const userId = await kv.get(`email:${normalized}`);
      if (userId) {
        await setMembership(kv, ctx.orgId, userId, role);
        return jsonTool({ status: "added", orgId: ctx.orgId, email: normalized, userId, role });
      }
      await kv.put(`invite:${ctx.orgId}:${normalized}`,
        JSON.stringify({ orgId: ctx.orgId, email: normalized, role, invitedBy: claims.sub, createdAt: new Date().toISOString() }));
      return jsonTool({ status: "invited (pending registration)", orgId: ctx.orgId, email: normalized, role });
    } catch (e) { return errTool((e as Error).message); }
  });

  server.registerTool("remove_member", {
    title: "Remove a member (admin)",
    description: "Remove a member from your company by email. Admins only; you cannot remove yourself or the last admin.",
    inputSchema: { orgId: orgIdArg, email: z.string().email().max(120) },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ orgId, email }) => {
    try {
      const ctx = await resolveTenant(kv, claims, orgId);
      if (ctx.role !== "admin") return errTool("Access denied: only company admins can remove members.");
      const normalized = email.trim().toLowerCase();
      const userId = await kv.get(`email:${normalized}`);
      if (!userId) return errTool(`No user with email ${normalized}.`);
      if (userId === claims.sub) return errTool("You cannot remove yourself.");
      const target = await getJson<{ role: Role }>(kv, `member:${ctx.orgId}:${userId}`);
      if (!target) return errTool(`${normalized} is not a member of ${ctx.orgId}.`);
      if (target.role === "admin") {
        const { keys } = await kv.list({ prefix: `member:${ctx.orgId}:` });
        let admins = 0;
        for (const k of keys) if ((await getJson<{ role: Role }>(kv, k.name))?.role === "admin") admins++;
        if (admins <= 1) return errTool("Cannot remove the last admin of the company.");
      }
      await deleteMembership(kv, ctx.orgId, userId);
      return jsonTool({ removed: { orgId: ctx.orgId, email: normalized, userId } });
    } catch (e) { return errTool((e as Error).message); }
  });

  return server;
}

const jsonRes = (v: unknown, status = 200) => Response.json(v, { status });

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const kv = env.TENANTS;
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/health") {
    return jsonRes({ service: "garagelink-step-07", status: "ok", mcp: "/mcp", auth: ["/auth/register", "/auth/login"] });
  }

  if (url.pathname === "/auth/register" && request.method === "POST") {
    const b = await request.json().catch(() => null) as any;
    const email = String(b?.email ?? "").trim().toLowerCase();
    const password = String(b?.password ?? "");
    const name = String(b?.name ?? "").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonRes({ error: "valid email required" }, 400);
    if (password.length < 10) return jsonRes({ error: "password must be at least 10 characters" }, 400);
    if (!name) return jsonRes({ error: "name required" }, 400);
    if (await kv.get(`email:${email}`)) return jsonRes({ error: "email already registered" }, 409);
    const { hash, salt, iterations } = await hashPassword(password);
    const user: UserRec = { id: `user-${crypto.randomUUID().slice(0, 8)}`, email, name, passwordHash: hash, salt, iterations };
    await kv.put(`user:${user.id}`, JSON.stringify(user));
    await kv.put(`email:${email}`, user.id);
    const joined: { orgId: string; role: Role }[] = [];
    // Apply pending invites for this email.
    const { keys } = await kv.list({ prefix: "invite:" });
    for (const k of keys) {
      if (!k.name.endsWith(`:${email}`)) continue;
      const inv = await getJson<{ orgId: string; role: Role }>(kv, k.name);
      if (inv) { await setMembership(kv, inv.orgId, user.id, inv.role); joined.push(inv); await kv.delete(k.name); }
    }
    // Optionally create a new company as its admin.
    if (b?.orgId && b?.orgName) {
      const orgId = String(b.orgId);
      if (!/^org-[a-z0-9-]{2,40}$/.test(orgId)) return jsonRes({ error: "orgId must look like org-clifton" }, 400);
      if (await kv.get(`org:${orgId}:meta`)) return jsonRes({ error: `company ${orgId} already exists; ask an admin to invite you` }, 409);
      const tier: Tier = ["free", "pro", "enterprise"].includes(b.tier) ? b.tier : "free";
      await kv.put(`org:${orgId}:meta`, JSON.stringify({ id: orgId, name: String(b.orgName), tier, createdAt: new Date().toISOString() } satisfies OrgMeta));
      await setMembership(kv, orgId, user.id, "admin");
      joined.push({ orgId, role: "admin" });
    }
    return jsonRes({ registered: { id: user.id, email, name }, companies: joined }, 201);
  }

  if (url.pathname === "/auth/login" && request.method === "POST") {
    const b = await request.json().catch(() => null) as any;
    const email = String(b?.email ?? "").trim().toLowerCase();
    const password = String(b?.password ?? "");
    const userId = await kv.get(`email:${email}`);
    const user = userId ? await getJson<UserRec>(kv, `user:${userId}`) : null;
    if (!user) return jsonRes({ error: "invalid email or password" }, 401);
    const { hash } = await hashPassword(password, user.salt);
    let diff = hash.length ^ user.passwordHash.length;
    for (let i = 0; i < Math.min(hash.length, user.passwordHash.length); i++) diff |= hash.charCodeAt(i) ^ user.passwordHash.charCodeAt(i);
    if (diff !== 0) return jsonRes({ error: "invalid email or password" }, 401);
    // JWT carries identity only; roles/tier are re-checked from KV per request.
    const token = await signJwt({ sub: user.id, email: user.email, name: user.name }, env.AUTH_SECRET);
    return jsonRes({ token, tokenType: "Bearer", expiresInSec: 86400, user: { id: user.id, email: user.email, name: user.name } });
  }

  if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
  const auth = request.headers.get("authorization") ?? "";
  const claims = auth.startsWith("Bearer ") && env.AUTH_SECRET
    ? await verifyJwt(auth.slice(7), env.AUTH_SECRET) : null;
  if (!claims) {
    return new Response(JSON.stringify({ error: "unauthorized: Bearer JWT required (POST /auth/login)" }),
      { status: 401, headers: { "content-type": "application/json", "WWW-Authenticate": "Bearer" } });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildServer(env, claims).connect(transport);
  return transport.handleRequest(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> { return handleRequest(request, env); },
};
