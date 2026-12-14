import { describe, expect, it } from "vitest";
import { handleRequest, hashPassword, type Store, type UserRow } from "../src/index";

function memoryStore(): Store & { users: UserRow[] } {
  const orgs = new Map([["org-clifton", "GarageLink Clifton Showroom"], ["org-north", "GarageLink North Nazimabad Parts"]]);
  const users: UserRow[] = [];
  const memberships: { userId: string; orgId: string; role: string }[] = [];
  return {
    users,
    async orgExists(id) { return orgs.has(id); },
    async getUserByEmail(email) { return users.find((u) => u.email === email) ?? null; },
    async createUser(u) { users.push(u); },
    async addMembership(userId, orgId, role) { memberships.push({ userId, orgId, role }); },
    async membershipsFor(userId) {
      return memberships.filter((m) => m.userId === userId)
        .map((m) => ({ orgId: m.orgId, orgName: orgs.get(m.orgId)!, role: m.role as "member" | "admin" }));
    },
    async listMembers(orgIds) {
      return memberships.filter((m) => orgIds === null || orgIds.includes(m.orgId)).map((m) => {
        const u = users.find((x) => x.id === m.userId)!;
        return { userId: u.id, email: u.email, name: u.name, orgId: m.orgId, orgName: orgs.get(m.orgId)!, role: m.role };
      });
    },
  };
}

const env = { DB: undefined as any, AUTH_SECRET: "test-secret-for-vitest-only" };
const post = (path: string, body: unknown, token?: string) => new Request(`https://example.test${path}`, {
  method: "POST",
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
    ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const rpc = (name: string, args: unknown, token?: string) =>
  post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token);

describe("step-04 auth", () => {
  it("register/login/JWT gate and role-scoped member listing", async () => {
    const store = memoryStore();
    // seed admin + member directly (hashed, no plaintext)
    for (const [id, email, name, pw, org, role] of [
      ["user-admin", "admin@garagelink.example", "Ayesha", "AdminDemo!2026", "org-clifton", "admin"],
      ["user-member", "member@garagelink.example", "Usman", "MemberDemo!2026", "org-north", "member"],
    ] as const) {
      const { hash, salt, iterations } = await hashPassword(pw);
      await store.createUser({ id, email, name, password_hash: hash, password_salt: salt, iterations, created_at: "2026-12-14" });
      await store.addMembership(id, org, role);
    }
    expect(store.users[0].password_hash).not.toContain("AdminDemo");

    // no token -> 401
    expect((await handleRequest(rpc("whoami", {}), env, store)).status).toBe(401);
    // bad token -> 401
    expect((await handleRequest(rpc("whoami", {}, "not.a.token"), env, store)).status).toBe(401);
    // wrong password -> 401, unknown email -> same 401
    expect((await handleRequest(post("/auth/login", { email: "admin@garagelink.example", password: "wrong-password" }), env, store)).status).toBe(401);
    expect((await handleRequest(post("/auth/login", { email: "nobody@garagelink.example", password: "whatever123" }), env, store)).status).toBe(401);

    const login = async (email: string, password: string) =>
      (await (await handleRequest(post("/auth/login", { email, password }), env, store)).json() as any).token as string;
    const adminToken = await login("admin@garagelink.example", "AdminDemo!2026");
    const memberToken = await login("member@garagelink.example", "MemberDemo!2026");

    const who = await (await handleRequest(rpc("whoami", {}, adminToken), env, store)).json() as any;
    expect(who.result.content[0].text).toContain("admin@garagelink.example");

    const adminList = JSON.parse((await (await handleRequest(rpc("list_company_members", {}, adminToken), env, store)).json() as any).result.content[0].text);
    expect(adminList.count).toBe(2); // admin sees all branches
    const memberList = JSON.parse((await (await handleRequest(rpc("list_company_members", {}, memberToken), env, store)).json() as any).result.content[0].text);
    expect(memberList.count).toBe(1); // member sees own branch only
    expect(memberList.members[0].orgId).toBe("org-north");
    const denied = await (await handleRequest(rpc("list_company_members", { orgId: "org-clifton" }, memberToken), env, store)).json() as any;
    expect(denied.result.isError).toBe(true);

    // register flow + duplicate + short password
    expect((await handleRequest(post("/auth/register", { email: "new@garagelink.example", password: "short", name: "New" }), env, store)).status).toBe(400);
    expect((await handleRequest(post("/auth/register", { email: "new@garagelink.example", password: "LongEnough!1", name: "New Person", orgId: "org-north" }), env, store)).status).toBe(201);
    expect((await handleRequest(post("/auth/register", { email: "new@garagelink.example", password: "LongEnough!1", name: "Dup" }), env, store)).status).toBe(409);
  });
});
