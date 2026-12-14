# GarageLink Step 17 — Architecture

```
MCP client (Claude / ChatGPT / inspector)
        |  Streamable HTTP (stateless, JSON responses)
        v
Cloudflare Worker  garagelink-step-17
  fetch handler: request-id, structured JSON log per request
  McpServer (fresh per request)
    list_cars / get_car / sales_summary   (consolidated read tools)
  data: in-code sample catalogue (this step isolates testing/observability;
        D1/Neon persistence lives in steps 15/16/20/21)
Observability: Workers Logs (observability.enabled) + one JSON log line per
request {ts, level, service, msg, request_id, status, duration_ms} and one per
tool call. x-request-id is echoed so a client report can be traced in logs.
```

## Rules enforced by scripts/check-architecture.sh
1. No secrets in source (no `sk_live`, `sk_test_`, `whsec_`, passwords).
2. Every tool logs with a request_id.
3. Stateless transport only (sessionIdGenerator: undefined).
4. No `eval(`, no dynamic `Function(`.
5. PKR pricing only — no `$` price literals in tool output code.
