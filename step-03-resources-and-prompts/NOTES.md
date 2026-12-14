# Step 03 — Resources and prompts
Live MCP URL: https://garagelink-step-03.garagelink.workers.dev/mcp
Health: https://garagelink-step-03.garagelink.workers.dev/health

Builds on step 02 with its own KV namespace (`garagelink-step-03-notes`,
binding `NOTES`), seeded with 3 follow-up notes. Resources: `notes://all`
(all notes as JSON) and the template `note://{id}` (one note; its list
callback makes each note appear in `resources/list`). Prompt:
`summarize_notes` (optional priority/focus) embeds the current notes into a
ready-to-send summarization prompt. Tools list/create/delete remain.
Capabilities advertise `resources.listChanged` and `prompts.listChanged`, and
create/delete call `sendResourceListChanged()`. Honest limitation: this
server is stateless (fresh server per request, JSON responses), so there is
no long-lived client connection to push notifications to — the call is a
no-op in practice and clients must re-list resources to see changes; it
would work as-is on a stateful/SSE transport. KV is also eventually
consistent, so a just-created note can briefly be missing from
`resources/list`. Verified: vitest 1/1; live resources/list, resources/read
(note://seed-ahmed-corolla) and prompts/get (3 notes) all 200 after brief
post-deploy propagation retries. Worker version
6f041b94-bf02-4827-bfe6-73621bbe91b5.

Reflection: Resources are for data the client/model reads, prompts are
reusable instruction templates, tools are actions — keeping those lanes
separate makes the server predictable. Templates like note://{id} scale
without registering one resource per note. Stateless hosting trades away
push notifications, which is worth knowing before promising live updates.
