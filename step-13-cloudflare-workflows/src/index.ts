// GarageLink Step 13 — Cloudflare Workflows: durable sales report generation.
// Workflow `generate-sales-report`: collect -> compute -> wait for human
// approval event -> sleep -> publish. Each stage is a durable step.do, so
// the report survives restarts and can wait days for approval.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { WorkflowEntrypoint } from "cloudflare:workers";
import { z } from "zod";

interface ReportParams { branch: string; month: string }
interface Env {
  SALES_REPORT: {
    create(opts: { id: string; params: ReportParams }): Promise<{ id: string }>;
    get(id: string): Promise<{
      status(): Promise<{ status: string; output?: unknown; error?: unknown }>;
      sendEvent(opts: { type: string; payload: unknown }): Promise<void>;
    }>;
  };
}

const SAMPLE: Record<string, { carsSold: number; revenuePkr: number; topModel: string }> = {
  "shahrah-e-faisal": { carsSold: 13, revenuePkr: 91400000, topModel: "Toyota Corolla Altis 1.8" },
  "north-nazimabad": { carsSold: 6, revenuePkr: 34500000, topModel: "Suzuki Swift GLX CVT" },
  "dha-phase-6": { carsSold: 2, revenuePkr: 23900000, topModel: "Hyundai Tucson AWD" },
};

export class SalesReportWorkflow extends WorkflowEntrypoint<Env, ReportParams> {
  async run(event: { payload: ReportParams }, step: any) {
    const { branch, month } = event.payload;

    const collected = await step.do("collect-sales", async () => {
      const row = SAMPLE[branch] ?? { carsSold: 0, revenuePkr: 0, topModel: "n/a" };
      return { branch, month, ...row };
    });

    const computed = await step.do("compute-summary", async () => ({
      ...collected,
      averageSalePkr: collected.carsSold ? Math.round(collected.revenuePkr / collected.carsSold) : 0,
      summary: `${branch} ${month}: ${collected.carsSold} cars, PKR ${collected.revenuePkr.toLocaleString("en-PK")}, top model ${collected.topModel}.`,
    }));

    // Human-in-the-loop: pause durably until approve_report sends the event.
    const approval = await step.waitForEvent("wait-for-approval", {
      type: "approval", timeout: "7 days",
    });

    await step.sleep("cooling-off", "5 seconds");

    const published = await step.do("publish-report", async () => ({
      ...computed,
      approvedBy: (approval?.payload as any)?.approvedBy ?? "unknown",
      publishedAt: new Date().toISOString(),
      status: "published",
    }));
    return published;
  }
}

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-13", version: "1.0.0" });

  server.registerTool("start_sales_report", {
    title: "Start sales report workflow",
    description: "Start the durable generate-sales-report Workflow for a branch/month. It pauses for approval before publishing.",
    inputSchema: {
      branch: z.enum(["shahrah-e-faisal", "north-nazimabad", "dha-phase-6"]),
      month: z.string().regex(/^\d{4}-\d{2}$/),
    },
  }, async ({ branch, month }) => {
    const id = `report-${branch}-${month}-${Date.now().toString(36)}`;
    const instance = await env.SALES_REPORT.create({ id, params: { branch, month } });
    return { content: [{ type: "text", text:
      `Workflow instance ${instance.id} started for ${branch} ${month}. It will pause at wait-for-approval; call approve_report, then get_report_status.` }] };
  });

  server.registerTool("get_report_status", {
    title: "Get report workflow status",
    description: "Check a sales report workflow instance's status and output.",
    inputSchema: { instance_id: z.string().min(3) },
  }, async ({ instance_id }) => {
    const instance = await env.SALES_REPORT.get(instance_id);
    const s = await instance.status();
    return { content: [{ type: "text", text:
      `Instance ${instance_id}: status=${s.status}` +
      (s.output ? `\nOutput: ${JSON.stringify(s.output)}` : "") +
      (s.error ? `\nError: ${JSON.stringify(s.error)}` : "") }] };
  });

  server.registerTool("approve_report", {
    title: "Approve sales report",
    description: "Send the approval event that resumes a paused sales report workflow.",
    inputSchema: { instance_id: z.string().min(3), approved_by: z.string().min(2) },
  }, async ({ instance_id, approved_by }) => {
    const instance = await env.SALES_REPORT.get(instance_id);
    await instance.sendEvent({ type: "approval", payload: { approvedBy: approved_by } });
    return { content: [{ type: "text", text: `Approval sent to ${instance_id} by ${approved_by}. Poll get_report_status.` }] };
  });

  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-13", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
