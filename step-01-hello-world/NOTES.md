# Step 01 — Hello world

Live MCP URL: https://garagelink-step-01.garagelink.workers.dev/mcp
Health: https://garagelink-step-01.garagelink.workers.dev/health

Stateless Streamable HTTP MCP server on Cloudflare Workers (fresh server +
transport per request, JSON responses). Tools: `greet` (welcome a showroom
visitor, list featured cars) and `get_time` (Karachi time + open/closed).
Vitest proves 20 concurrent initialize + tools/list requests succeed.

Reflection: Stateless mode makes the Worker trivially scalable — no session
storage, any isolate can answer any request. The trade-off is no server-side
memory between calls, which later steps solve with KV and Durable Objects.
Deploying to a fresh account also taught me workers.dev subdomain setup.
