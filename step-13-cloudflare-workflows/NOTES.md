# Step 13 — Cloudflare Workflows

Live: https://garagelink-step-13.garagelink.workers.dev/mcp (health: /health)

Workflow `generate-sales-report` (`SalesReportWorkflow` extends
`WorkflowEntrypoint` from `cloudflare:workers`, binding SALES_REPORT):
`step.do("collect-sales")` → `step.do("compute-summary")` →
`step.waitForEvent("wait-for-approval", {type:"approval", timeout:"7 days"})`
→ `step.sleep("cooling-off", "5 seconds")` → `step.do("publish-report")`.
Tools: `start_sales_report`, `get_report_status`, `approve_report`
(sends the approval event). Note: despite the earlier concern that the
brother's token might lack Workflows permission, deploy succeeded and the
workflow ran — no permission blocker.

Verified live end-to-end Dec 14, 2026: instance
report-shahrah-e-faisal-2026-11-mxnfxjku started, status=running while
waiting, approve_report resumed it, final status=complete with output
{13 cars, PKR 91,400,000, averageSalePkr 7,030,769, approvedBy
branch-manager, status published}.

Reflection: Durable steps mean approval can take days without holding a
request open. waitForEvent is the clean human-in-the-loop primitive.
Instance ids we choose ourselves make status polling trivial from MCP tools.
