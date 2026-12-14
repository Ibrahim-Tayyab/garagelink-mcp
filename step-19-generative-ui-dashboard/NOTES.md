# Step 19 — Generative UI dashboard

Live MCP URL: https://garagelink-step-19.garagelink.workers.dev/mcp
Health: https://garagelink-step-19.garagelink.workers.dev/health
Deployed version: 52af6caf-ed44-42a6-9ea9-101bff229ce7

Widget library as ui:// resources (kpi-card, inventory-table, sales-chart,
lead-form, monthly-report) — self-contained HTML, inline CSS, escaped data,
no external assets. Tools dashboard_kpis / inventory_table / sales_chart /
lead_form / monthly_report return JSON text + the embedded widget, so hosts
without UI rendering still get the data. INTENTS.md maps 10 intents to
tools/widgets. Evals: 20 prompts, live result 20/20 (evals/RESULTS.txt).
Vitest 2/2 (widget self-containment, embedded resource shape).

Reflection: Generative UI only earns its place when the JSON fallback is just as good.
The widget is a view; the tool result is the contract.
