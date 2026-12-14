# Step 17 — Testing & observability

Live MCP URL: https://garagelink-step-17.garagelink.workers.dev/mcp
Health: https://garagelink-step-17.garagelink.workers.dev/health
Deployed version: 96df05e0-5721-49eb-bc2e-06ef5b537333

Consolidated tools list_cars / get_car / sales_summary with structured JSON
logs (request_id on every HTTP + tool log line, x-request-id echoed,
observability enabled). Vitest 3/3 against the fetch handler — honestly, this
is plain Vitest in Node, not the Workers runtime pool; it covers routing,
filtering and totals, while live checks cover the real runtime.
Evals: evals/prompts.json (30 prompts) + `MCP_URL=... npm run evals`
(manual-pass, $0) — live result 30/30 (evals/RESULTS.txt).
ARCHITECTURE.md + scripts/check-architecture.sh (6 grep rules, all PASS).
CI: .github/workflows/ci.yml (in this folder; paths assume repo root).

Reflection: The eval runner is deliberately boring — real tool calls, real pass/fail,
no model grading its own homework. Request ids are what turn "it broke" into
a log line you can actually find.
