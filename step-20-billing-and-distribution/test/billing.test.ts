
import { describe, expect, it } from "vitest";
import worker, { verifyStripeSignature, PLANS } from "../src/index";

function rpc(method, params, id=1, headers={}) {
  return new Request("https://example.test/mcp", { method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
}
const call = (name, args={}, headers={}) => rpc("tools/call", { name, arguments: args }, 2, headers);

async function sign(payload:string, secret:string, t=Math.floor(Date.now()/1000)) {
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig=new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(`${t}.${payload}`)));
  return `t=${t},v1=${[...sig].map(b=>b.toString(16).padStart(2,"0")).join("")}`;
}
describe("step-20 billing", () => {
  it("plans are PKR-priced free/pro/team", () => {
    expect(PLANS.map(p=>p.id)).toEqual(["free","pro","team"]);
    expect(PLANS[1].price_pkr_month).toBe(18000);
  });
  it("Stripe signature verification: valid passes, tampered/stale fail", async () => {
    const payload=JSON.stringify({id:"evt_1",type:"checkout.session.completed"});
    const header=await sign(payload,"whsec_test");
    expect(await verifyStripeSignature(payload,header,"whsec_test")).toBe(true);
    expect(await verifyStripeSignature(payload+"x",header,"whsec_test")).toBe(false);
    expect(await verifyStripeSignature(payload,header,"whsec_wrong")).toBe(false);
    const stale=await sign(payload,"whsec_test",Math.floor(Date.now()/1000)-3600);
    expect(await verifyStripeSignature(payload,stale,"whsec_test")).toBe(false);
  });
  it("checkout without a test key returns a clear setup error (no fake session)", async () => {
    const r=await (await worker.fetch(call("create_checkout_session",{org_id:"o1",plan_id:"pro"}),
      {} as any)).json() as any;
    expect(r.result.content[0].text).toContain("Stripe not configured");
    expect(r.result.isError).toBe(true);
  });
  it("webhook endpoint rejects bad signatures", async () => {
    const r=await worker.fetch(new Request("https://x.test/webhooks/stripe",
      {method:"POST",headers:{"stripe-signature":"t=1,v1=bad"},body:"{}"}),
      {STRIPE_WEBHOOK_SECRET:"whsec_test"} as any);
    expect(r.status).toBe(400);
  });
});
