# Step 09 — Generative UI (MCP Apps)

Live: https://garagelink-step-09.garagelink.workers.dev/mcp (health: /health)

Three MCP Apps widgets as `ui://` resources — CarsTable
(`ui://garagelink/cars-table.html`), SalesChart
(`ui://garagelink/sales-chart.html`), OrderForm
(`ui://garagelink/order-form.html`) — registered with
`registerAppTool`/`registerAppResource` from
`@modelcontextprotocol/ext-apps/server` v1.7.5 (the release line
peer-compatible with `@modelcontextprotocol/sdk` 1.32; ext-apps v2 requires
the split SDK v2 packages, so it was not used). Widget HTML is
self-contained HTML/JS in `src/widgets/` (no React/Vite build — chosen for a
single-file Worker bundle; the widgets implement the `ui/initialize` +
`ui/notifications/tool-result` postMessage bridge directly and render the
tool's `structuredContent`). Tools return both text content (for non-UI
clients) and structured content linked to widgets via `_meta.ui.resourceUri`:
`list_cars`, `sales_by_month`, `create_order_draft` (validates SKU/quantity).
Sample inventory/sales data is original, in-code.

Verified live Dec 14, 2026: health 200, initialize 200, tools/list 200,
resources/list shows all 3 ui:// widgets (mimeType text/html;profile=mcp-app),
resources/read returns widget HTML, list_cars/sales_by_month/
create_order_draft return text + structuredContent. (One transient Cloudflare
1104 on first sales_by_month call; immediate retries succeeded.)

Reflection: Returning structuredContent plus a text fallback means the same
tool works in UI and non-UI clients. Pinning ext-apps to the SDK-compatible
major mattered more than using the newest version. Self-contained widgets
keep the deploy to one Worker with no asset pipeline.
