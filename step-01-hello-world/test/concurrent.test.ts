import { describe, expect, it } from "vitest";
import worker from "../src/index";

function rpc(method: string, params: unknown, id: number): Request {
  return new Request("https://example.test/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
}

describe("step-01 stateless MCP", () => {
  it("handles 20 concurrent initialize+tools/list requests", async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const init = await worker.fetch(rpc("initialize", {
          protocolVersion: "2025-03-26", capabilities: {},
          clientInfo: { name: "vitest", version: "1.0.0" },
        }, i));
        const list = await worker.fetch(rpc("tools/list", {}, 100 + i));
        return { init: init.status, list: await list.json() as any };
      }),
    );
    for (const r of results) {
      expect(r.init).toBe(200);
      const names = r.list.result.tools.map((t: any) => t.name);
      expect(names).toContain("greet");
      expect(names).toContain("get_time");
    }
  });
});
