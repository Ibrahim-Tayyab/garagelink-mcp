// GarageLink Step 03 — Resources & prompts on top of the step-02 notes tools.
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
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
      if (raw) { try { notes.push(JSON.parse(raw) as Note); } catch { /* skip */ } }
    }
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function buildServer(env: Env): McpServer {
  const server = new McpServer(
    { name: "garagelink-step-03", version: "1.0.0" },
    { capabilities: { resources: { listChanged: true }, prompts: { listChanged: true }, tools: { listChanged: true } } },
  );

  // ---- Tools (from step 02, trimmed) ----
  server.registerTool("list_notes", {
    title: "List sales follow-up notes",
    description: "List GarageLink sales follow-up notes, newest first.",
    inputSchema: { limit: z.number().int().min(1).max(100).default(20) },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ limit }) => {
    const notes = await listAllNotes(env.NOTES);
    return json({ count: Math.min(notes.length, limit), total: notes.length, notes: notes.slice(0, limit) });
  });

  server.registerTool("create_note", {
    title: "Create a sales follow-up note",
    description: "Create a follow-up note for a showroom customer. Fails if the id already exists.",
    inputSchema: {
      id: idSchema, title: z.string().trim().min(3).max(120),
      body: z.string().trim().min(1).max(2000), customer: z.string().trim().min(1).max(80),
      carInterest: z.string().trim().min(1).max(120),
      priority: z.enum(["low", "normal", "high"]).default("normal"),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, async (input) => {
    if (await env.NOTES.get(`note:${input.id}`)) return err(`Note "${input.id}" already exists.`);
    const now = new Date().toISOString();
    const note: Note = { ...input, createdAt: now, updatedAt: now };
    await env.NOTES.put(`note:${note.id}`, JSON.stringify(note));
    // Best-effort: in stateless mode there is no long-lived client connection
    // to push this to (see NOTES.md); the call is harmless and correct if a
    // stateful transport is ever used.
    try { server.sendResourceListChanged(); } catch { /* no live session */ }
    return json({ created: note, resourceUri: `note://${note.id}` });
  });

  server.registerTool("delete_note", {
    title: "Delete a note",
    description: "Permanently delete a sales follow-up note by id.",
    inputSchema: { id: idSchema },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ id }) => {
    if (!(await env.NOTES.get(`note:${id}`))) return err(`No note found with id "${id}".`);
    await env.NOTES.delete(`note:${id}`);
    try { server.sendResourceListChanged(); } catch { /* no live session */ }
    return text(`Deleted note "${id}".`);
  });

  // ---- Resources ----
  server.registerResource("notes-list", "notes://all", {
    title: "All sales follow-up notes",
    description: "Every GarageLink sales follow-up note as JSON, newest first.",
    mimeType: "application/json",
  }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(await listAllNotes(env.NOTES), null, 2) }],
  }));

  server.registerResource("note", new ResourceTemplate("note://{id}", {
    list: async () => ({
      resources: (await listAllNotes(env.NOTES)).map((n) => ({
        uri: `note://${n.id}`, name: n.title,
        description: `${n.customer} — ${n.carInterest} (${n.priority})`,
        mimeType: "application/json",
      })),
    }),
  }), {
    title: "One sales follow-up note",
    description: "A single note by id, e.g. note://seed-ahmed-corolla",
    mimeType: "application/json",
  }, async (uri, variables) => {
    const id = String(variables.id);
    const raw = await env.NOTES.get(`note:${id}`);
    if (!raw) throw new Error(`No note found with id "${id}". Read notes://all for existing ids.`);
    return { contents: [{ uri: uri.href, mimeType: "application/json", text: raw }] };
  });

  // ---- Prompt ----
  server.registerPrompt("summarize_notes", {
    title: "Summarize follow-up notes",
    description: "Build a prompt asking the model to summarize GarageLink sales follow-up notes into today's action list.",
    argsSchema: {
      priority: z.enum(["low", "normal", "high", "all"]).default("all").describe("Only include notes with this priority"),
      focus: z.string().max(120).optional().describe("Optional focus, e.g. 'financing questions'"),
    },
  }, async ({ priority, focus }) => {
    let notes = await listAllNotes(env.NOTES);
    if (priority && priority !== "all") notes = notes.filter((n) => n.priority === priority);
    const body = notes.length
      ? notes.map((n) => `- [${n.priority}] ${n.title} | customer: ${n.customer} | car: ${n.carInterest} | ${n.body}`).join("\n")
      : "(no notes match)";
    return {
      description: `Summarize ${notes.length} GarageLink follow-up note(s)`,
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `You are the sales assistant at GarageLink Motors, Karachi. Summarize these follow-up notes into a prioritized action list for today: who to call first, what they want, and the next step for each.${focus ? ` Focus especially on: ${focus}.` : ""}\n\nNotes:\n${body}`,
        },
      }],
    };
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-03", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
