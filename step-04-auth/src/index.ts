// GarageLink Step 04 — Auth: D1 users/orgs/memberships, PBKDF2 passwords,
// HS256 JWT (WebCrypto), MCP tools behind Bearer auth.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface D1Like {
  prepare(sql: string): {
    bind(...values: unknown[]): {
      first<T>(): Promise<T | null>;
      all<T>(): Promise<{ results: T[] }>;
      run(): Promise<unknown>;
    };
  };
}
export interface Env { DB: D1Like; AUTH_SECRET: string }

export interface UserRow {
  id: string; email: string; name: string;
  password_hash: string; password_salt: string; iterations: number;
}
export interface Membership { orgId: string; orgName: string; role: "member" | "admin" }
export interface MemberRow { userId: string; email: string; name: string; orgId: string; orgName: string; role: string }
export interface Claims { sub: string; email: string; name: string; orgs: { orgId: string; role: string }[]; iat: number; exp: number }

export interface Store {
  orgExists(orgId: string): Promise<boolean>;
  getUserByEmail(email: string): Promise<UserRow | null>;
  createUser(u: UserRow & { created_at: string }): Promise<void>;
  addMembership(userId: string, orgId: string, role: string): Promise<void>;
  membershipsFor(userId: string): Promise<Membership[]>;
  listMembers(orgIds: string[] | null): Promise<MemberRow[]>;
}

export function d1Store(db: D1Like): Store {
  return {
    async orgExists(orgId) {
      return !!(await db.prepare("SELECT id FROM orgs WHERE id = ?").bind(orgId).first());
    },
    async getUserByEmail(email) {
      return db.prepare("SELECT id,email,name,password_hash,password_salt,iterations FROM users WHERE email = ?")
        .bind(email).first<UserRow>();
    },
    async createUser(u) {
      await db.prepare("INSERT INTO users (id,email,name,password_hash,password_salt,iterations,created_at) VALUES (?,?,?,?,?,?,?)")
        .bind(u.id, u.email, u.name, u.password_hash, u.password_salt, u.iterations, u.created_at).run();
    },
    async addMembership(userId, orgId, role) {
      await db.prepare("INSERT INTO memberships (user_id,org_id,role) VALUES (?,?,?)").bind(userId, orgId, role).run();
    },
    async membershipsFor(userId) {
      const { results } = await db.prepare(
        "SELECT m.org_id AS orgId, o.name AS orgName, m.role AS role FROM memberships m JOIN orgs o ON o.id=m.org_id WHERE m.user_id = ?")
        .bind(userId).all<Membership>();
      return results;
    },
    async listMembers(orgIds) {
      const base = "SELECT u.id AS userId, u.email AS email, u.name AS name, m.org_id AS orgId, o.name AS orgName, m.role AS role " +
        "FROM memberships m JOIN users u ON u.id=m.user_id JOIN orgs o ON o.id=m.org_id";
      if (orgIds === null) {
        const { results } = await db.prepare(base + " ORDER BY o.name, u.name").bind().all<MemberRow>();
        return results;
      }
      if (!orgIds.length) return [];
      const marks = orgIds.map(() => "?").join(",");
      const { results } = await db.prepare(`${base} WHERE m.org_id IN (${marks}) ORDER BY o.name, u.name`)
        .bind(...orgIds).all<MemberRow>();
      return results;
    },
  };
}

// ---- crypto helpers (WebCrypto only) ----
const enc = new TextEncoder();
const hex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array(s.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
const b64url = (data: string | Uint8Array) => {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export const ITERATIONS = 100_000;
export async function hashPassword(password: string, saltHex?: string): Promise<{ hash: string; salt: string; iterations: number }> {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
  return { hash: hex(bits), salt: hex(salt), iterations: ITERATIONS };
}
export async function verifyPassword(password: string, user: UserRow): Promise<boolean> {
  const { hash } = await hashPassword(password, user.password_salt);
  if (hash.length !== user.password_hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ user.password_hash.charCodeAt(i);
  return diff === 0;
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
export async function signJwt(claims: Omit<Claims, "iat" | "exp">, secret: string, ttlSec = 86400): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: Claims = { ...claims, iat: now, exp: now + ttlSec };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`;
}
export async function verifyJwt(token: string, secret: string): Promise<Claims | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  let ok = false;
  try {
    ok = await crypto.subtle.verify("HMAC", await hmacKey(secret),
      unb64url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
  } catch { return null; }
  if (!ok) return null;
  try {
    const claims = JSON.parse(new TextDecoder().decode(unb64url(parts[1]))) as Claims;
    if (!claims.sub || claims.exp < Math.floor(Date.now() / 1000)) return null;
    return claims;
  } catch { return null; }
}

// ---- MCP server (built per authenticated request) ----
const jsonTool = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });

export function buildServer(store: Store, claims: Claims): McpServer {
  const server = new McpServer({ name: "garagelink-step-04", version: "1.0.0" });
  const isAdmin = claims.orgs.some((o) => o.role === "admin");

  server.registerTool("whoami", {
    title: "Who am I",
    description: "Return the authenticated GarageLink user, their showroom branches and roles (from the verified JWT).",
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async () => jsonTool({
    userId: claims.sub, email: claims.email, name: claims.name,
    branches: await store.membershipsFor(claims.sub),
    tokenExpiresAt: new Date(claims.exp * 1000).toISOString(),
  }));

  server.registerTool("list_company_members", {
    title: "List company members",
    description: "List GarageLink staff. Admins see members of all branches; members only see their own branch(es). Optionally filter to one branch you belong to (admins: any).",
    inputSchema: { orgId: z.string().min(1).max(64).optional().describe("Branch/org id, e.g. org-clifton") },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ orgId }) => {
    let scope: string[] | null = isAdmin ? null : claims.orgs.map((o) => o.orgId);
    if (orgId) {
      if (!isAdmin && !claims.orgs.some((o) => o.orgId === orgId)) {
        return { content: [{ type: "text" as const, text: `Access denied: you are not a member of ${orgId}.` }], isError: true };
      }
      scope = [orgId];
    }
    const members = await store.listMembers(scope);
    return jsonTool({ scope: isAdmin ? "all branches (admin)" : "own branch(es)", count: members.length, members });
  });

  return server;
}

const jsonRes = (v: unknown, status = 200) => Response.json(v, { status });
const emailOk = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export async function handleRequest(request: Request, env: Env, store: Store): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/health") {
    return jsonRes({ service: "garagelink-step-04", status: "ok", mcp: "/mcp", auth: ["/auth/register", "/auth/login"] });
  }

  if (url.pathname === "/auth/register" && request.method === "POST") {
    const b = await request.json().catch(() => null) as any;
    const email = String(b?.email ?? "").trim().toLowerCase();
    const password = String(b?.password ?? "");
    const name = String(b?.name ?? "").trim();
    const orgId = String(b?.orgId ?? "org-clifton");
    if (!emailOk(email)) return jsonRes({ error: "valid email required" }, 400);
    if (password.length < 10) return jsonRes({ error: "password must be at least 10 characters" }, 400);
    if (!name) return jsonRes({ error: "name required" }, 400);
    if (!(await store.orgExists(orgId))) return jsonRes({ error: `unknown orgId ${orgId}` }, 400);
    if (await store.getUserByEmail(email)) return jsonRes({ error: "email already registered" }, 409);
    const { hash, salt, iterations } = await hashPassword(password);
    const id = `user-${crypto.randomUUID().slice(0, 8)}`;
    await store.createUser({ id, email, name, password_hash: hash, password_salt: salt, iterations, created_at: new Date().toISOString() });
    await store.addMembership(id, orgId, "member");
    return jsonRes({ registered: { id, email, name, orgId, role: "member" } }, 201);
  }

  if (url.pathname === "/auth/login" && request.method === "POST") {
    const b = await request.json().catch(() => null) as any;
    const email = String(b?.email ?? "").trim().toLowerCase();
    const password = String(b?.password ?? "");
    const user = await store.getUserByEmail(email);
    // Same error for unknown email and wrong password (no account enumeration).
    if (!user || !(await verifyPassword(password, user))) return jsonRes({ error: "invalid email or password" }, 401);
    const orgs = (await store.membershipsFor(user.id)).map((m) => ({ orgId: m.orgId, role: m.role }));
    const token = await signJwt({ sub: user.id, email: user.email, name: user.name, orgs }, env.AUTH_SECRET);
    return jsonRes({ token, tokenType: "Bearer", expiresInSec: 86400, user: { id: user.id, email: user.email, name: user.name, orgs } });
  }

  if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const claims = token && env.AUTH_SECRET ? await verifyJwt(token, env.AUTH_SECRET) : null;
  if (!claims) {
    return new Response(JSON.stringify({ error: "unauthorized: Bearer JWT required (POST /auth/login)" }), {
      status: 401, headers: { "content-type": "application/json", "WWW-Authenticate": "Bearer" },
    });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await buildServer(store, claims).connect(transport);
  return transport.handleRequest(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env, d1Store(env.DB));
  },
};
