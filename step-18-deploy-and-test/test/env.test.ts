
import { describe, expect, it } from "vitest";
import worker from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

describe("step-18 environments", () => {
  it("self-identifies env/version", async () => {
    const r=await (await worker.fetch(new Request("https://x.test/health"),
      {APP_ENV:"staging",APP_VERSION:"1.0.0"} as any)).json() as any;
    expect(r.environment).toBe("staging");
    const t=await (await worker.fetch(call("get_environment"),{APP_ENV:"prod",APP_VERSION:"1.0.0"} as any)).json() as any;
    expect(t.result.content[0].text).toContain("prod");
  });
});
