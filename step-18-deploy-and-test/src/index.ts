// GarageLink Step 18 — Deploy & test: dev/staging/prod environments.
// Same code, three Workers (wrangler envs). APP_ENV/APP_VERSION come from
// wrangler vars so each environment self-identifies; rollback practice is
// recorded in RELEASE-CHECKLIST.md.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

export interface Env { APP_ENV?: string; APP_VERSION?: string; }
const CARS = [
  { id: "car-001", model: "Toyota Corolla Altis 1.8", year: 2024, price_pkr: 7450000, status: "available" },
  { id: "car-002", model: "Honda Civic RS", year: 2023, price_pkr: 9200000, status: "available" },
  { id: "car-003", model: "Suzuki Swift GLX", year: 2024, price_pkr: 4650000, status: "reserved" },
];
const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });

function buildServer(env: Env): McpServer {
  const server = new McpServer({ name: "garagelink-step-18", version: env.APP_VERSION ?? "1.0.0" });
  server.registerTool("get_environment", {
    title: "Get environment", description: "Which environment/version is answering (dev, staging or prod).",
    inputSchema: {},
  }, async () => json({ environment: env.APP_ENV ?? "dev", version: env.APP_VERSION ?? "1.0.0",
    service: "garagelink-step-18" }));
  server.registerTool("list_cars", {
    title: "List cars", description: "List showroom cars (same sample data in every environment).",
    inputSchema: { status: z.enum(["available", "reserved"]).optional() },
  }, async ({ status }) => json(CARS.filter((c) => !status || c.status === status)));
  return server;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health")
      return Response.json({ service: "garagelink-step-18", status: "ok", mcp: "/mcp",
        environment: env.APP_ENV ?? "dev", version: env.APP_VERSION ?? "1.0.0" });
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(env).connect(transport);
    return transport.handleRequest(request);
  },
};
