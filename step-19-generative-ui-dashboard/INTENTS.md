# GarageLink Step 19 — Intent map (10 intents)

| # | User intent (example phrasing) | Tool | Widget |
|---|---|---|---|
| 1 | "How is the business doing today?" | dashboard_kpis | ui://garage/kpi-card |
| 2 | "How many cars do we have in stock?" | dashboard_kpis | ui://garage/kpi-card |
| 3 | "Show me the inventory" | inventory_table | ui://garage/inventory-table |
| 4 | "What's available at the PECHS branch?" | inventory_table {branch} | ui://garage/inventory-table |
| 5 | "Show sales trend / revenue by month" | sales_chart | ui://garage/sales-chart |
| 6 | "Which month was best?" | sales_chart | ui://garage/sales-chart |
| 7 | "Add a new lead" | lead_form | ui://garage/lead-form |
| 8 | "Record Ahmed, 0300…, wants a Civic" | lead_form {name,phone,model} | ui://garage/lead-form |
| 9 | "Give me this month's report" | monthly_report | ui://garage/monthly-report |
| 10 | "How many test drives / open leads?" | monthly_report / dashboard_kpis | ui://garage/monthly-report |

Widgets are self-contained HTML (inline CSS, no external assets, escaped
data) served as `ui://` resources and embedded in tool results, so hosts that
render MCP Apps-style resources show them; hosts that don't still get the
same data as JSON text.
