import { describe, expect, it } from "vitest";
import { handleRequest, routeDatabase, type KVLike } from "../../src/index";

class FakeKV implements KVLike {
  store = new Map<string, string>();
  async get(k: string) { return this.store.get(k) ?? null; }
  async put(k: string, v: string) { this.store.set(k, v); }
  async delete(k: string) { this.store.delete(k); }
  async list(o?: { prefix?: string }) {
    return { keys: [...this.store.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((name) => ({ name })), list_complete: true };
  }
}
const env = () => ({ TENANTS: new FakeKV(), AUTH_SECRET: "test-secret-for-vitest-only" });
const post = (path: string, body: unknown, token?: string) => new Request(`https://example.test${path}`, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
    ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
async function call(e: any, token: string, name: string, args: unknown) {
  const res = await handleRequest(post("/mcp",
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token), e);
  const body = await res.json() as any;
  const raw = body.result.content[0].text as string;
  let data: any = null; try { data = JSON.parse(raw); } catch { /* error text */ }
  return { isError: !!body.result.isError, data, raw };
}
async function register(e: any, body: unknown) {
  const res = await handleRequest(post("/auth/register", body), e);
  return { status: res.status, body: await res.json() as any };
}
async function login(e: any, email: string, password: string) {
  const res = await handleRequest(post("/auth/login", { email, password }), e);
  return (await res.json() as any).token as string;
}

describe("step-07 multi-tenancy", () => {
  it("router: enterprise dedicated, free/pro shared with RLS", () => {
    expect(routeDatabase({ orgId: "org-a", tier: "enterprise" }).mode).toBe("dedicated");
    expect(routeDatabase({ orgId: "org-a", tier: "pro" }).mode).toBe("shared");
    expect(routeDatabase({ orgId: "org-a", tier: "free" }).mode).toBe("shared");
  });

  it("cross-tenant denial, admin gating, invite + remove flow", async () => {
    const e = env();
    // Two companies, two admins.
    expect((await register(e, { email: "admin@clifton.example", password: "AdminDemo!2026", name: "Clifton Admin",
      orgId: "org-clifton", orgName: "GarageLink Clifton Showroom", tier: "pro" })).status).toBe(201);
    expect((await register(e, { email: "admin@north.example", password: "AdminDemo!2026", name: "North Admin",
      orgId: "org-north", orgName: "GarageLink North Nazimabad Parts", tier: "enterprise" })).status).toBe(201);
    const clifton = await login(e, "admin@clifton.example", "AdminDemo!2026");
    const north = await login(e, "admin@north.example", "AdminDemo!2026");

    // list_my_companies: each sees only their own; routing differs by tier.
    const mine = await call(e, clifton, "list_my_companies", {});
    expect(mine.data.companies).toHaveLength(1);
    expect(mine.data.companies[0].database.mode).toBe("shared");
    const theirs = await call(e, north, "list_my_companies", {});
    expect(theirs.data.companies[0].database.mode).toBe("dedicated");

    // Cross-tenant settings read/write denied both ways.
    expect((await call(e, clifton, "get_company_settings", { orgId: "org-north" })).isError).toBe(true);
    expect((await call(e, north, "get_company_settings", { orgId: "org-clifton" })).isError).toBe(true);
    expect((await call(e, clifton, "update_company_settings", { orgId: "org-north", currency: "USD" })).isError).toBe(true);
    expect((await call(e, clifton, "invite_member", { orgId: "org-north", email: "x@example.com" })).isError).toBe(true);
    expect((await call(e, clifton, "remove_member", { orgId: "org-north", email: "admin@north.example" })).isError).toBe(true);

    // Own settings: defaults cached in KV, admin update writes through.
    const s1 = await call(e, clifton, "get_company_settings", {});
    expect(s1.data.settings.currency).toBe("PKR");
    expect(await e.TENANTS.get("org:org-clifton:settings")).toContain("PKR");
    const s2 = await call(e, clifton, "update_company_settings", { orderPrefix: "CLF-" });
    expect(s2.data.settings.orderPrefix).toBe("CLF-");

    // Invite a new member (pending), they register and join as member.
    const inv = await call(e, clifton, "invite_member", { email: "member@clifton.example", role: "member" });
    expect(inv.data.status).toContain("invited");
    expect((await register(e, { email: "member@clifton.example", password: "MemberDemo!2026", name: "Clifton Member" })).status).toBe(201);
    const member = await login(e, "member@clifton.example", "MemberDemo!2026");
    const memberCompanies = await call(e, member, "list_my_companies", {});
    expect(memberCompanies.data.companies[0]).toMatchObject({ orgId: "org-clifton", role: "member" });

    // Member cannot do admin actions; cannot touch other tenant.
    expect((await call(e, member, "update_company_settings", { currency: "USD" })).isError).toBe(true);
    expect((await call(e, member, "invite_member", { email: "y@example.com" })).isError).toBe(true);
    expect((await call(e, member, "get_company_settings", { orgId: "org-north" })).isError).toBe(true);

    // Admin removes member; membership re-check denies immediately after
    // (same JWT, no re-login — roles are re-read from KV per request).
    const removed = await call(e, clifton, "remove_member", { email: "member@clifton.example" });
    expect(removed.isError).toBe(false);
    expect((await call(e, member, "get_company_settings", { orgId: "org-clifton" })).isError).toBe(true);
    const after = await call(e, member, "list_my_companies", {});
    expect(after.data.companies).toHaveLength(0);

    // Self-removal blocked.
    expect((await call(e, clifton, "remove_member", { email: "admin@clifton.example" })).isError).toBe(true);
  });
});
