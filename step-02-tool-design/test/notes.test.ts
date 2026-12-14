import { describe, expect, it } from "vitest";
import worker, { type KVLike } from "../src/index";

class FakeKV implements KVLike {
  store = new Map<string, string>();
  async get(k: string) { return this.store.get(k) ?? null; }
  async put(k: string, v: string) { this.store.set(k, v); }
  async delete(k: string) { this.store.delete(k); }
  async list(o?: { prefix?: string }) {
    const keys = [...this.store.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((name) => ({ name }));
    return { keys, list_complete: true };
  }
}

async function rpc(env: { NOTES: KVLike }, method: string, params: unknown) {
  const res = await worker.fetch(new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), env);
  return res.json() as Promise<any>;
}
const call = (env: any, name: string, args: unknown) => rpc(env, "tools/call", { name, arguments: args });

describe("step-02 notes tools", () => {
  it("creates, lists, gets and deletes a note; annotations present", async () => {
    const env = { NOTES: new FakeKV() };
    const list = await rpc(env, "tools/list", {});
    const tools = Object.fromEntries(list.result.tools.map((t: any) => [t.name, t]));
    expect(Object.keys(tools).sort()).toEqual(["create_note", "delete_note", "get_note", "list_notes"]);
    expect(tools.delete_note.annotations.destructiveHint).toBe(true);
    expect(tools.list_notes.annotations.readOnlyHint).toBe(true);

    const created = await call(env, "create_note", {
      id: "ahmed-corolla-followup", title: "Call Ahmed about Corolla",
      body: "Wants a test drive Saturday, asked about bank financing.",
      customer: "Ahmed Raza", carInterest: "Toyota Corolla Altis 1.8 2024", priority: "high",
    });
    expect(created.result.isError).toBeFalsy();
    expect(created.result.content[0].text).toContain("ahmed-corolla-followup");

    const dup = await call(env, "create_note", {
      id: "ahmed-corolla-followup", title: "Dup", body: "x", customer: "A", carInterest: "Civic",
    });
    expect(dup.result.isError).toBe(true);

    const listed = await call(env, "list_notes", { priority: "high" });
    expect(JSON.parse(listed.result.content[0].text).total).toBe(1);

    const got = await call(env, "get_note", { id: "ahmed-corolla-followup" });
    expect(JSON.parse(got.result.content[0].text).customer).toBe("Ahmed Raza");

    const missing = await call(env, "get_note", { id: "no-such-note" });
    expect(missing.result.isError).toBe(true);

    const del = await call(env, "delete_note", { id: "ahmed-corolla-followup" });
    expect(del.result.content[0].text).toContain("Deleted");
    const after = await call(env, "list_notes", {});
    expect(JSON.parse(after.result.content[0].text).total).toBe(0);
  });

  it("rejects invalid input via zod schema", async () => {
    const env = { NOTES: new FakeKV() };
    const bad = await call(env, "create_note", { id: "BAD ID!", title: "x", body: "", customer: "", carInterest: "" });
    expect(bad.result?.isError ?? bad.error).toBeTruthy();
  });
});
