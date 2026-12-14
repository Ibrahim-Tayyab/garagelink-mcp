import { describe, expect, it } from "vitest";
import worker, { type KVLike } from "../src/index";

class FakeKV implements KVLike {
  store = new Map<string, string>();
  async get(k: string) { return this.store.get(k) ?? null; }
  async put(k: string, v: string) { this.store.set(k, v); }
  async delete(k: string) { this.store.delete(k); }
  async list(o?: { prefix?: string }) {
    return { keys: [...this.store.keys()].filter((k) => !o?.prefix || k.startsWith(o.prefix)).map((name) => ({ name })), list_complete: true };
  }
}
async function rpc(env: any, method: string, params: unknown) {
  const res = await worker.fetch(new Request("https://example.test/mcp", {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  }), env);
  return res.json() as Promise<any>;
}

describe("step-03 resources and prompts", () => {
  it("serves note resources and summarize_notes prompt", async () => {
    const env = { NOTES: new FakeKV() };
    await rpc(env, "tools/call", { name: "create_note", arguments: {
      id: "fatima-civic-test-drive", title: "Fatima Civic test drive", body: "Booked Sunday 11am, wants RS trim in white.",
      customer: "Fatima Noor", carInterest: "Honda Civic RS 2023", priority: "high" } });

    const templates = await rpc(env, "resources/templates/list", {});
    expect(JSON.stringify(templates)).toContain("note://{id}");

    const list = await rpc(env, "resources/list", {});
    const uris = list.result.resources.map((r: any) => r.uri);
    expect(uris).toContain("notes://all");
    expect(uris).toContain("note://fatima-civic-test-drive");

    const one = await rpc(env, "resources/read", { uri: "note://fatima-civic-test-drive" });
    expect(JSON.parse(one.result.contents[0].text).customer).toBe("Fatima Noor");

    const all = await rpc(env, "resources/read", { uri: "notes://all" });
    expect(JSON.parse(all.result.contents[0].text)).toHaveLength(1);

    const prompts = await rpc(env, "prompts/list", {});
    expect(prompts.result.prompts.map((p: any) => p.name)).toContain("summarize_notes");

    const prompt = await rpc(env, "prompts/get", { name: "summarize_notes", arguments: { priority: "high" } });
    expect(prompt.result.messages[0].content.text).toContain("Fatima Noor");
    expect(prompt.result.messages[0].content.text).toContain("Honda Civic RS");
  });
});
