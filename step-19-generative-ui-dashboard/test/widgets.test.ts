
import { describe, expect, it } from "vitest";
import worker, { WIDGETS } from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

describe("step-19 generative UI", () => {
  it("5 self-contained ui:// widgets, no external assets", () => {
    expect(Object.keys(WIDGETS).length).toBe(5);
    for (const w of Object.values(WIDGETS)) {
      expect(w.html()).toContain("<!doctype html>");
      expect(w.html()).not.toMatch(/src=\"https?:|href=\"https?:/);
    }
  });
  it("dashboard tools return JSON + embedded widget; resources/list works", async () => {
    const r=await (await worker.fetch(call("dashboard_kpis"))).json() as any;
    expect(r.result.content[0].text).toContain("cars_in_stock");
    expect(r.result.content[1].resource.uri).toBe("ui://garage/kpi-card");
    const list=await (await worker.fetch(rpc("resources/list",{}))).json() as any;
    expect(list.result.resources.length).toBe(5);
    const lead=await (await worker.fetch(call("lead_form",{name:"A",phone:"0300-1"}))).json() as any;
    expect(lead.result.content[0].text).toContain("recorded");
  });
});
