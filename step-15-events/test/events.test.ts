
import { describe, expect, it } from "vitest";
import worker, { hmacHex } from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

// Minimal in-memory D1/KV/Queue fakes covering the SQL shapes this step uses.
function fakeEnv() {
  const orders:any[]=[], outbox:any[]=[], kv=new Map(), queued:any[]=[];
  const stmt=(sql:string)=>({ binds:[] as any[], bind(...a:any[]){this.binds=a;return this;},
    async run(){ if(sql.startsWith("INSERT INTO orders"))orders.push(this.binds);
      if(sql.startsWith("INSERT INTO outbox"))outbox.push({id:this.binds[0],type:this.binds[1],payload:this.binds[2],created_at:this.binds[3],published_at:null});
      if(sql.startsWith("UPDATE outbox")){const r=outbox.find(o=>o.id===this.binds[1]); if(r)r.published_at=this.binds[0];}
      return {meta:{changes:1}}; },
    async first(){ if(sql.includes("SUM(amount_pkr)"))return{s:orders.reduce((a,o)=>a+o[3],0)};
      if(sql.includes("threshold_reached"))return outbox.find(o=>o.type==="sales.threshold_reached")??null; return null; },
    async all(){ let rows=outbox; if(sql.includes("WHERE type=?"))rows=rows.filter(o=>o.type===this.binds[0]);
      if(sql.includes("published_at IS NULL"))rows=rows.filter(o=>!o.published_at);
      return {results:[...rows].reverse()}; } });
  return { env:{ DB:{prepare:stmt, batch:async(ss:any[])=>{for(const s of ss)await s.run();}},
    WEBHOOKS:{get:async(k:string)=>kv.get(k)??null, put:async(k:string,v:string)=>kv.set(k,v)},
    EVENTS_QUEUE:{send:async(m:any)=>queued.push(m)}, WEBHOOK_SIGNING_SECRET:"test-secret",
    SALES_THRESHOLD_PKR:"5000000" }, orders, outbox, queued };
}
describe("step-15 events", () => {
  it("create_order writes order+outbox and relays to queue; threshold fires once", async () => {
    const f=fakeEnv();
    const r1=await (await worker.fetch(call("create_order",{customer:"A",item:"Corolla",amount_pkr:6000000}),f.env as any)).json() as any;
    expect(r1.result.content[0].text).toContain("order.created".slice(0,0)+"ord_");
    expect(f.orders.length).toBe(1); expect(f.outbox.map(o=>o.type)).toContain("order.created");
    expect(f.outbox.map(o=>o.type)).toContain("sales.threshold_reached");
    expect(f.queued.length).toBeGreaterThanOrEqual(2);
    await worker.fetch(call("create_order",{customer:"B",item:"Swift",amount_pkr:1000}),f.env as any);
    expect(f.outbox.filter(o=>o.type==="sales.threshold_reached").length).toBe(1);
  });
  it("list_recent_events fallback + webhook registration validates https", async () => {
    const f=fakeEnv();
    await worker.fetch(call("create_order",{customer:"A",item:"Civic",amount_pkr:9000000}),f.env as any);
    const list=await (await worker.fetch(call("list_recent_events",{limit:5}),f.env as any)).json() as any;
    expect(list.result.content[0].text).toContain("order.created");
    const bad=await (await worker.fetch(call("register_webhook",{url:"http://x.test/hook"}),f.env as any)).json() as any;
    expect(bad.result.content[0].text).toContain("https");
    const ok=await (await worker.fetch(call("register_webhook",{url:"https://x.test/hook"}),f.env as any)).json() as any;
    expect(ok.result.content[0].text).toContain("registered");
  });
  it("hmac signing is deterministic", async () => {
    expect(await hmacHex("s","data")).toBe(await hmacHex("s","data"));
    expect(await hmacHex("s","data")).not.toBe(await hmacHex("s","data2"));
  });
});
