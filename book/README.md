# GarageLink MCP — Study Book

Car showroom + auto-parts inventory MCP bootcamp, steps 00–21.
All prices PKR. Placeholder audio, where present, is generic synthetic male voice labelled PLACEHOLDER;
final defence recordings must be the owner's own voice.

## Live servers

- Step 00 Readiness check: readiness only, no server
- Step 01 Hello world: https://garagelink-step-01.garagelink.workers.dev/mcp
- Step 02 Tool design: https://garagelink-step-02.garagelink.workers.dev/mcp
- Step 03 Resources & prompts: https://garagelink-step-03.garagelink.workers.dev/mcp
- Step 04 Auth: https://garagelink-step-04.garagelink.workers.dev/mcp
- Step 05 Relational databases (Neon): https://garagelink-step-05.garagelink.workers.dev/mcp
- Step 06 Neon production + Hyperdrive: https://garagelink-step-06.garagelink.workers.dev/mcp
- Step 07 Multi-tenancy: https://garagelink-step-07.garagelink.workers.dev/mcp
- Step 08 Semantic search (pgvector): https://garagelink-step-08.garagelink.workers.dev/mcp
- Step 09 Generative UI / MCP Apps: https://garagelink-step-09.garagelink.workers.dev/mcp
- Step 10 Skills over MCP: https://garagelink-step-10.garagelink.workers.dev/mcp
- Step 11 Durable Objects: https://garagelink-step-11.garagelink.workers.dev/mcp
- Step 12 Queues: https://garagelink-step-12.garagelink.workers.dev/mcp
- Step 13 Workflows: https://garagelink-step-13.garagelink.workers.dev/mcp
- Step 14 Tasks: https://garagelink-step-14.garagelink.workers.dev/mcp
- Step 15 Events: https://garagelink-step-15.garagelink.workers.dev/mcp
- Step 16 Security hardening: https://garagelink-step-16.garagelink.workers.dev/mcp
- Step 17 Testing & observability: https://garagelink-step-17.garagelink.workers.dev/mcp
- Step 18 Deploy & test: https://garagelink-step-18-prod.garagelink.workers.dev/mcp
- Step 19 Generative UI dashboard: https://garagelink-step-19.garagelink.workers.dev/mcp
- Step 20 Billing & distribution: https://garagelink-step-20.garagelink.workers.dev/mcp
- Step 21 Capstone: GarageLink Motors: https://garagelink-step-21.garagelink.workers.dev/mcp

## How to study
Read each step folder's NOTES.md (live URL first, reflection last), then the
code in src/, then run its tests. Key ideas: stateless MCP transport, tool annotations,
JWT auth + org roles, 3NF schema with composite tenant keys, RLS + Hyperdrive,
pgvector semantic search with Workers AI embeddings, MCP Apps widgets, skills as
quoted data, Durable Objects, queues with DLQ, Workflows with human approval,
task pattern, transactional outbox events, HMAC-sealed confirmations, evals,
multi-env deploys with rollback, billing plans (PKR 0 / 18,000 / 35,000 per month),
and the GarageLink capstone combining all of it.

## Capstone offer
GarageLink Motors assistant for showrooms: inventory, parts, customers,
orders, test-drive booking and service reminders inside Claude/ChatGPT.
Proposal: PKR 18,000–35,000/month depending on branches and support (see step-21 CLIENT.md).
