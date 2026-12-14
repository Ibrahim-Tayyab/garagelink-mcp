// GarageLink Step 01 — Hello world MCP server (stateless, Streamable HTTP).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

function buildServer(): McpServer {
  const server = new McpServer({ name: "garagelink-step-01", version: "1.0.0" });

  server.registerTool(
    "greet",
    {
      title: "Greet a visitor",
      description: "Greet a showroom visitor by name and point them at today's featured cars.",
      inputSchema: { name: z.string().min(1).describe("Visitor's name") },
    },
    async ({ name }) => ({
      content: [{
        type: "text",
        text: `Assalam-o-Alaikum, ${name}! Welcome to GarageLink Motors. ` +
          `Today's featured cars: Toyota Corolla Altis 1.8 (2024), Honda Civic RS (2023), ` +
          `and Suzuki Swift GLX (2024). Ask me about any of them.`,
      }],
    }),
  );

  server.registerTool(
    "get_time",
    {
      title: "Showroom time",
      description: "Return the current date/time in Karachi and whether the showroom is open.",
      inputSchema: {},
    },
    async () => {
      const now = new Date();
      const karachi = new Intl.DateTimeFormat("en-PK", {
        timeZone: "Asia/Karachi", dateStyle: "full", timeStyle: "medium",
      }).format(now);
      const hour = Number(new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Karachi", hour: "2-digit", hour12: false,
      }).format(now));
      const open = hour >= 10 && hour < 21;
      return {
        content: [{
          type: "text",
          text: `Karachi time: ${karachi}. GarageLink Motors is currently ${open ? "OPEN" : "CLOSED"} (hours 10:00–21:00 PKT).`,
        }],
      };
    },
  );

  return server;
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-01", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    // Stateless: a fresh server+transport per request, JSON responses.
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await buildServer().connect(transport);
    return transport.handleRequest(request);
  },
};
