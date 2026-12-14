// GarageLink Step 02 — Tool design: sales follow-up notes in KV.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: { prefix?: string; limit?: number; cursor?: string }):
    Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}
export interface Env { NOTES: KVLike }

export interface Note {
  id: string; title: string; body: string; customer: string;
  carInterest: string; priority: "low" | "normal" | "high";
  createdAt: string; updatedAt: string;
}

const idSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/, "id must be a lowercase slug");
const text = (t: string) => ({ content: [{ type: "text" as const, text: t }] });
const json = (v: unknown) => text(JSON.stringify(v, null, 2));
const err = (t: string) => ({ content: [{ type: "text" as const, text: t }], isError: true });

export async function listAllNotes(kv: KVLike): Promise<Note[]> {
  const notes: Note[] = [];
  let cursor: string | undefined;
  do {
    const page = await kv.list({ prefix: "note:", limit: 100, cursor });
    for (const k of page.keys) {
      const raw = await kv.get(k.name);
      if (raw) { try { notes.push(JSON.parse(raw) as Note); } catch { /* skip corrupt */ } }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-02", version: "1.0.0" });

  server.registerTool("list_notes", {
    title: "List sales follow-up notes",
    description: "List GarageLink sales follow-up notes, newest first. Optionally filter by priority or a search term matching title/customer/car interest.",
    inputSchema: {
      priority: z.enum(["low", "normal", "high"]).optional().describe("Only notes with this priority"),
      search: z.string().min(1).max(80).optional().describe("Case-insensitive search term"),
      limit: z.number().int().min(1).max(100).default(20).describe("Max notes to return (1-100)"),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ priority, search, limit }) => {
    let notes = await listAllNotes(env.NOTES);
    if (priority) notes = notes.filter((n) => n.priority === priority);
    if (search) {
      const q = search.toLowerCase();
      notes = notes.filter((n) => [n.title, n.customer, n.carInterest, n.body].join(" ").toLowerCase().includes(q));
    }
    return json({ count: Math.min(notes.length, limit), total: notes.length, notes: notes.slice(0, limit) });
  });

  server.registerTool("get_note", {
    title: "Get one note",
    description: "Fetch a single sales follow-up note by its id slug.",
    inputSchema: { id: idSchema.describe("Note id slug, e.g. ahmed-corolla-followup") },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ id }) => {
    const raw = await env.NOTES.get(`note:${id}`);
    if (!raw) return err(`No note found with id "${id}". Use list_notes to see existing ids.`);
    return json(JSON.parse(raw));
  });

  server.registerTool("create_note", {
    title: "Create a sales follow-up note",
    description: "Create a follow-up note for a showroom customer interested in a car. Fails if the id already exists (use a new slug).",
    inputSchema: {
      id: idSchema.describe("Unique lowercase slug id"),
      title: z.string().trim().min(3).max(120).describe("Short title"),
      body: z.string().trim().min(1).max(2000).describe("Follow-up details"),
      customer: z.string().trim().min(1).max(80).describe("Customer name"),
      carInterest: z.string().trim().min(1).max(120).describe("Car the customer is interested in"),
      priority: z.enum(["low", "normal", "high"]).default("normal"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    if (await env.NOTES.get(`note:${input.id}`)) return err(`Note "${input.id}" already exists; choose a different id.`);
    const now = new Date().toISOString();
    const note: Note = { ...input, createdAt: now, updatedAt: now };
    await env.NOTES.put(`note:${note.id}`, JSON.stringify(note));
    return json({ created: note });
  });

  server.registerTool("delete_note", {
    title: "Delete a note",
    description: "Permanently delete a sales follow-up note by id. This cannot be undone.",
    inputSchema: { id: idSchema.describe("Note id slug to delete") },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ id }) => {
    if (!(await env.NOTES.get(`note:${id}`))) return err(`No note found with id "${id}"; nothing deleted.`);
    await env.NOTES.delete(`note:${id}`);
    return text(`Deleted note "${id}".`);
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-02", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
