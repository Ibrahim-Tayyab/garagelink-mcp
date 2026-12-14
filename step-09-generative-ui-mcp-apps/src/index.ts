// GarageLink Step 09 — Generative UI with MCP Apps.
// Widgets are ui:// resources registered via @modelcontextprotocol/ext-apps
// (v1.7.5, the line peer-compatible with @modelcontextprotocol/sdk 1.32;
// ext-apps v2 requires the split SDK v2 packages). Widget HTML is
// self-contained HTML/JS in src/widgets/ (no React/Vite build) implementing
// the ui/initialize + tool-result postMessage bridge directly.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { registerAppTool, registerAppResource } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import carsTableHtml from "./widgets/cars-table.html";
import salesChartHtml from "./widgets/sales-chart.html";
import orderFormHtml from "./widgets/order-form.html";

// Original sample inventory (GarageLink Motors, Karachi).
const CARS = [
  { sku: "CAR-COR-2024", name: "Toyota Corolla Altis 1.8", year: 2024, branch: "Shahrah-e-Faisal", fuel: "Petrol", pricePkr: 7850000 },
  { sku: "CAR-CIV-2023", name: "Honda Civic RS Turbo", year: 2023, branch: "Shahrah-e-Faisal", fuel: "Petrol", pricePkr: 9200000 },
  { sku: "CAR-SWI-2024", name: "Suzuki Swift GLX CVT", year: 2024, branch: "North Nazimabad", fuel: "Petrol", pricePkr: 4650000 },
  { sku: "CAR-HIL-2022", name: "Toyota Hilux Revo V", year: 2022, branch: "Shahrah-e-Faisal", fuel: "Diesel", pricePkr: 13800000 },
  { sku: "CAR-CUL-2023", name: "Suzuki Cultus VXL", year: 2023, branch: "North Nazimabad", fuel: "Petrol", pricePkr: 3850000 },
  { sku: "CAR-TUC-2024", name: "Hyundai Tucson AWD", year: 2024, branch: "DHA Phase 6", fuel: "Petrol", pricePkr: 11200000 },
];
const SALES = [
  { month: "2026-07", carsSold: 14, revenuePkr: 96400000 },
  { month: "2026-08", carsSold: 17, revenuePkr: 118200000 },
  { month: "2026-09", carsSold: 12, revenuePkr: 83100000 },
  { month: "2026-10", carsSold: 19, revenuePkr: 134500000 },
  { month: "2026-11", carsSold: 21, revenuePkr: 149800000 },
  { month: "2026-12", carsSold: 9, revenuePkr: 64200000 },
];

function buildServer(): McpServer {
  const server = new McpServer({ name: "garagelink-step-09", version: "1.0.0" });

  const widgets: [string, string, string][] = [
    ["CarsTable", "ui://garagelink/cars-table.html", carsTableHtml],
    ["SalesChart", "ui://garagelink/sales-chart.html", salesChartHtml],
    ["OrderForm", "ui://garagelink/order-form.html", orderFormHtml],
  ];
  for (const [name, uri, html] of widgets) {
    registerAppResource(server, name, uri, { description: `${name} widget for GarageLink Motors` },
      async () => ({ contents: [{ uri, mimeType: "text/html;profile=mcp-app", text: html }] }));
  }

  registerAppTool(server, "list_cars", {
    title: "List cars in stock",
    description: "Show GarageLink cars in stock as an interactive table widget.",
    inputSchema: { branch: z.string().optional().describe("Filter by branch, e.g. Shahrah-e-Faisal") },
    _meta: { ui: { resourceUri: "ui://garagelink/cars-table.html" } },
  }, async ({ branch }) => {
    const cars = branch ? CARS.filter((c) => c.branch.toLowerCase().includes(branch.toLowerCase())) : CARS;
    return {
      content: [{ type: "text", text: cars.map((c) => `${c.name} ${c.year} (${c.branch}) — PKR ${c.pricePkr.toLocaleString("en-PK")}`).join("\n") }],
      structuredContent: { cars },
    };
  });

  registerAppTool(server, "sales_by_month", {
    title: "Sales by month",
    description: "Show GarageLink monthly car sales and revenue as a bar-chart widget.",
    inputSchema: {},
    _meta: { ui: { resourceUri: "ui://garagelink/sales-chart.html" } },
  }, async () => ({
    content: [{ type: "text", text: SALES.map((s) => `${s.month}: ${s.carsSold} cars, PKR ${s.revenuePkr.toLocaleString("en-PK")}`).join("\n") }],
    structuredContent: { months: SALES },
  }));

  registerAppTool(server, "create_order_draft", {
    title: "Create an order draft",
    description: "Validate and create a GarageLink order draft for a car SKU; returns a confirmation widget payload.",
    inputSchema: {
      sku: z.string().min(3), customer_name: z.string().min(2),
      quantity: z.number().int().min(1).max(5).default(1),
    },
    _meta: { ui: { resourceUri: "ui://garagelink/order-form.html" } },
  }, async ({ sku, customer_name, quantity }) => {
    const car = CARS.find((c) => c.sku === sku);
    if (!car) return { isError: true, content: [{ type: "text", text: `Unknown SKU ${sku}. Use list_cars to see valid SKUs.` }] };
    const draft = {
      draftId: `GL-DRAFT-${Date.now().toString(36).toUpperCase()}`,
      itemName: `${car.name} ${car.year}`, customerName: customer_name, quantity,
      totalPkr: car.pricePkr * quantity, branch: car.branch,
      nextStep: "Visit the branch with CNIC to confirm; PKR 100,000 booking token reserves the car for 72 hours.",
    };
    return {
      content: [{ type: "text", text: `Draft ${draft.draftId}: ${quantity} × ${draft.itemName} for ${customer_name} — PKR ${draft.totalPkr.toLocaleString("en-PK")} at ${car.branch}. ${draft.nextStep}` }],
      structuredContent: draft,
    };
  });

  return server;
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" || url.pathname === "/health") {
      return Response.json({ service: "garagelink-step-09", status: "ok", mcp: "/mcp" });
    }
    if (url.pathname !== "/mcp") return new Response("Not found", { status: 404 });
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    await buildServer().connect(transport);
    return transport.handleRequest(request);
  },
};
