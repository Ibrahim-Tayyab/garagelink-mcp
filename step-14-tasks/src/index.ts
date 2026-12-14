// GarageLink Step 14 — MCP Tasks pattern for long-running report generation.
// Honest scope: @modelcontextprotocol/sdk 1.32 ships experimental task types
// (taskSupport, task-augmented requests) but the Tasks extension is still
// beta and client support is uneven, so this step implements the task
// PATTERN with ordinary tools + KV state, mirroring the extension's
// lifecycle: working -> input_required -> working -> completed / cancelled.
// A >12-month report range triggers input_required (elicitation-style):
// the client must call provide_task_input to confirm the wide range.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { registerAppTool, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import taskStatusHtml from "./widgets/task-status.html";

interface Env {
  TASKS: { get(k: string): Promise<string | null>; put(k: string, v: string): Promise<void> };
}

type TaskStatus = "working" | "input_required" | "completed" | "cancelled" | "failed";
interface ReportTask {
  taskId: string; branch: string; fromMonth: string; toMonth: string;
  status: TaskStatus; createdAt: number; startedAt?: number;
  message: string; result?: string;
}
const DURATION_MS = 20_000; // simulated report generation time

function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split("-").map(Number);
  const [ty, tm] = to.split("-").map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
}

function refresh(t: ReportTask): ReportTask {
  if (t.status === "working" && t.startedAt && Date.now() - t.startedAt >= DURATION_MS) {
    const months = monthsBetween(t.fromMonth, t.toMonth);
    t.status = "completed";
    t.message = "Report ready.";
    t.result = `GarageLink sales report ${t.branch} ${t.fromMonth}..${t.toMonth} (${months} months): ` +
      `sample total ${months * 9} cars, PKR ${(months * 61200000).toLocaleString("en-PK")} revenue.`;
  }
  return t;
}
function progress(t: ReportTask): number {
  if (t.status === "completed") return 100;
  if (t.status !== "working" || !t.startedAt) return 0;
  return Math.min(99, Math.floor(((Date.now() - t.startedAt) / DURATION_MS) * 100));
}

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-14", version: "1.0.0" });
  const load = async (id: string): Promise<ReportTask | null> => {
    const raw = await env.TASKS.get(`task:${id}`);
    return raw ? refresh(JSON.parse(raw)) : null;
  };
  const save = (t: ReportTask) => env.TASKS.put(`task:${t.taskId}`, JSON.stringify(t));
  const view = (t: ReportTask) => ({
    content: [{ type: "text" as const, text:
      `Task ${t.taskId}: status=${t.status}, progress=${progress(t)}% — ${t.message}` +
      (t.result ? `\n${t.result}` : "") }],
    structuredContent: {
      taskId: t.taskId, status: t.status, progressPercent: progress(t),
      message: t.message, branch: t.branch, fromMonth: t.fromMonth, toMonth: t.toMonth,
      ...(t.result ? { result: t.result } : {}),
    },
  });

  registerAppResource(server, "TaskStatus", "ui://garagelink/task-status.html",
    { description: "TaskStatus widget for GarageLink report tasks" },
    async () => ({ contents: [{ uri: "ui://garagelink/task-status.html", mimeType: "text/html;profile=mcp-app", text: taskStatusHtml }] }));

  server.registerTool("start_report_task", {
    title: "Start report task",
    description: "Start a long-running GarageLink sales report as a task. Ranges over 12 months return input_required and need provide_task_input confirmation.",
    inputSchema: {
      branch: z.enum(["shahrah-e-faisal", "north-nazimabad", "dha-phase-6"]),
      from_month: z.string().regex(/^\d{4}-\d{2}$/),
      to_month: z.string().regex(/^\d{4}-\d{2}$/),
    },
  }, async ({ branch, from_month, to_month }) => {
    const months = monthsBetween(from_month, to_month);
    if (months < 1) return { isError: true, content: [{ type: "text", text: "to_month must be >= from_month" }] };
    const task: ReportTask = {
      taskId: `TASK-${Date.now().toString(36).toUpperCase()}`,
      branch, fromMonth: from_month, toMonth: to_month,
      status: months > 12 ? "input_required" : "working",
      createdAt: Date.now(),
      startedAt: months > 12 ? undefined : Date.now(),
      message: months > 12
        ? `Range is ${months} months (>12). Confirm via provide_task_input with confirm_wide_range=true, or cancel_task.`
        : "Generating report… poll get_task.",
    };
    await save(task);
    return view(task);
  });

  registerAppTool(server, "get_task", {
    title: "Get task status",
    description: "Poll a report task's status/progress (TaskStatus widget).",
    inputSchema: { task_id: z.string().min(3) },
    _meta: { ui: { resourceUri: "ui://garagelink/task-status.html" } },
  }, async ({ task_id }) => {
    const t = await load(task_id);
    if (!t) return { isError: true, content: [{ type: "text", text: `Unknown task ${task_id}` }] };
    await save(t);
    return view(t);
  });

  server.registerTool("provide_task_input", {
    title: "Provide task input",
    description: "Answer an input_required task (elicitation-style): confirm or reject the wide report range.",
    inputSchema: { task_id: z.string().min(3), confirm_wide_range: z.boolean() },
  }, async ({ task_id, confirm_wide_range }) => {
    const t = await load(task_id);
    if (!t) return { isError: true, content: [{ type: "text", text: `Unknown task ${task_id}` }] };
    if (t.status !== "input_required") return { isError: true, content: [{ type: "text", text: `Task ${task_id} is ${t.status}, not input_required` }] };
    if (confirm_wide_range) {
      t.status = "working"; t.startedAt = Date.now();
      t.message = "Wide range confirmed. Generating report… poll get_task.";
    } else {
      t.status = "cancelled"; t.message = "Wide range not confirmed; task cancelled.";
    }
    await save(t);
    return view(t);
  });

  server.registerTool("cancel_task", {
    title: "Cancel task",
    description: "Cancel a working or input_required report task.",
    inputSchema: { task_id: z.string().min(3) },
  }, async ({ task_id }) => {
    const t = await load(task_id);
    if (!t) return { isError: true, content: [{ type: "text", text: `Unknown task ${task_id}` }] };
    if (t.status === "working" || t.status === "input_required") {
      t.status = "cancelled"; t.message = "Cancelled by client.";
      await save(t);
    }
    return view(t);
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-14", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
