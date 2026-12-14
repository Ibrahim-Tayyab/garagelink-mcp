// GarageLink Step 12 — Queues: bulk order imports.
// Producer tool enqueues batches of 50 rows to garagelink-step-12-order-imports;
// the consumer records each order idempotently (dedupe by import id + row hash
// in KV garagelink-step-12-imports) and updates import status. Failed messages
// retry, then land in garagelink-step-12-order-imports-dlq.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

interface OrderRow { customer: string; sku: string; quantity: number; pricePkr: number }
interface Env {
  ORDER_IMPORTS: { sendBatch(msgs: { body: unknown }[]): Promise<void> };
  IMPORTS: {
    get(k: string): Promise<string | null>;
    put(k: string, v: string): Promise<void>;
  };
}

async function rowHash(importId: string, row: OrderRow): Promise<string> {
  const data = new TextEncoder().encode(`${importId}|${row.customer}|${row.sku}|${row.quantity}|${row.pricePkr}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

interface ImportStatus {
  importId: string; total: number; processed: number; duplicates: number;
  status: "queued" | "processing" | "complete"; createdAt: string; updatedAt: string;
}
async function saveStatus(env: Env, s: ImportStatus) {
  s.updatedAt = new Date().toISOString();
  if (s.processed + s.duplicates >= s.total) s.status = "complete";
  else if (s.processed + s.duplicates > 0) s.status = "processing";
  await env.IMPORTS.put(`import:${s.importId}`, JSON.stringify(s));
}

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-12", version: "1.0.0" });

  server.registerTool("bulk_import_orders", {
    title: "Bulk import orders",
    description: "Queue a bulk GarageLink order import (batches of 50). Returns an import id; poll get_import_status.",
    inputSchema: {
      rows: z.array(z.object({
        customer: z.string().min(2), sku: z.string().min(3),
        quantity: z.number().int().min(1), price_pkr: z.number().int().min(0),
      })).min(1).max(500),
    },
  }, async ({ rows }) => {
    const importId = `IMP-${Date.now().toString(36).toUpperCase()}`;
    const norm: OrderRow[] = rows.map((r) => ({ customer: r.customer, sku: r.sku, quantity: r.quantity, pricePkr: r.price_pkr }));
    const status: ImportStatus = {
      importId, total: norm.length, processed: 0, duplicates: 0,
      status: "queued", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    await saveStatus(env, status);
    const batches: { body: unknown }[] = [];
    for (let i = 0; i < norm.length; i += 50) {
      batches.push({ body: { importId, batchIndex: i / 50, rows: norm.slice(i, i + 50) } });
    }
    await env.ORDER_IMPORTS.sendBatch(batches);
    return { content: [{ type: "text", text:
      `Import ${importId} queued: ${norm.length} row(s) in ${batches.length} batch(es) of up to 50 on garagelink-step-12-order-imports. Poll get_import_status.` }] };
  });

  server.registerTool("get_import_status", {
    title: "Get import status",
    description: "Check progress of a bulk order import by id.",
    inputSchema: { import_id: z.string().min(3) },
  }, async ({ import_id }) => {
    const raw = await env.IMPORTS.get(`import:${import_id}`);
    if (!raw) return { isError: true, content: [{ type: "text", text: `Unknown import id ${import_id}` }] };
    const s: ImportStatus = JSON.parse(raw);
    return { content: [{ type: "text", text:
      `Import ${s.importId}: status=${s.status}, processed=${s.processed}/${s.total}, duplicates skipped=${s.duplicates}, created=${s.createdAt}, updated=${s.updatedAt}` }] };
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-12", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },

  // Queue consumer: idempotent per (import id + row hash).
  async queue(batch: { messages: { body: any; ack(): void; retry(): void }[] }, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      try {
        const { importId, rows } = msg.body as { importId: string; rows: OrderRow[] };
        let processed = 0, duplicates = 0;
        for (const row of rows) {
          const hash = await rowHash(importId, row);
          const seenKey = `seen:${importId}:${hash}`;
          if (await env.IMPORTS.get(seenKey)) { duplicates++; continue; }
          await env.IMPORTS.put(seenKey, "1");
          await env.IMPORTS.put(`order:${importId}:${hash}`, JSON.stringify({ ...row, importId, recordedAt: new Date().toISOString() }));
          processed++;
        }
        const raw = await env.IMPORTS.get(`import:${importId}`);
        if (raw) {
          const s: ImportStatus = JSON.parse(raw);
          s.processed += processed; s.duplicates += duplicates;
          await saveStatus(env, s);
        }
        msg.ack();
      } catch {
        msg.retry(); // after max_retries the message goes to the DLQ
      }
    }
  },
};
