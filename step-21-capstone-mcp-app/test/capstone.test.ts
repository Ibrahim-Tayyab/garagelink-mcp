
import { describe, expect, it } from "vitest";
import worker, { identityFromRequest } from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

describe("step-21 capstone", () => {
  it("demo identity from headers and JWT payload", () => {
    const a=identityFromRequest(new Request("https://x.test/mcp",
      {headers:{"x-demo-branch":"DHA Karachi","x-demo-role":"manager"}}));
    expect(a.branch).toBe("DHA Karachi"); expect(a.role).toBe("manager");
    const jwt="h."+btoa(JSON.stringify({org:"o1",branch:"PECHS Karachi",role:"sales",sub:"u1"}))+".s";
    const b=identityFromRequest(new Request("https://x.test/mcp",
      {headers:{authorization:`Bearer ${jwt}`}}));
    expect(b.org).toBe("o1"); expect(b.actor).toBe("u1");
  });
  it("health identifies the capstone", async () => {
    const r=await (await worker.fetch(new Request("https://x.test/health"),{} as any)).json() as any;
    expect(r.service).toBe("garagelink-step-21");
  });
});
