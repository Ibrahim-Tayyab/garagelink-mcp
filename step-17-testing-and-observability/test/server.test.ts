
import { describe, expect, it } from "vitest";
import worker from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

describe("step-17 consolidated server", () => {
  it("health + request id header", async () => {
    const r=await worker.fetch(new Request("https://x.test/health"));
    expect(r.status).toBe(200); expect(r.headers.get("x-request-id")).toBeTruthy();
  });
  it("tools/list exposes the 3 consolidated tools", async () => {
    const r=await (await worker.fetch(rpc("tools/list",{}))).json() as any;
    expect(r.result.tools.map((t:any)=>t.name).sort()).toEqual(["get_car","list_cars","sales_summary"]);
  });
  it("list_cars filters, get_car 404s cleanly, sales totals add up", async () => {
    const a=await (await worker.fetch(call("list_cars",{branch:"PECHS Karachi",status:"available"}))).json() as any;
    expect(a.result.content[0].text).toContain("Corolla");
    expect(a.result.content[0].text).not.toContain("Swift");
    const b=await (await worker.fetch(call("get_car",{id:"car-999"}))).json() as any;
    expect(b.result.isError).toBe(true);
    const c=await (await worker.fetch(call("sales_summary",{month:"2026-11"}))).json() as any;
    const parsed=JSON.parse(c.result.content[0].text);
    expect(parsed.total_units).toBe(26);
    expect(parsed.total_revenue_pkr).toBe(172300000);
  });
});
