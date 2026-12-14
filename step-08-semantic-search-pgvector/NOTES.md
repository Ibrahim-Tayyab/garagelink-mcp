# Step 08 — Semantic Search (pgvector)

Live: https://garagelink-step-08.garagelink.workers.dev/mcp (health: /health)

GarageLink Motors (Karachi) policy + product semantic search. Neon branch
`step-08` (`br-mute-pond-arf0pdka`, project still-fog-71838584), pgvector
enabled, tables `policy_documents`, `policy_passages` (embedding
vector(1024), HNSW cosine index), `products` (description_embedding).
Embeddings: Workers AI binding `AI`, model `@cf/baai/bge-m3` (1024-dim),
generated in-Worker for both queries and seeding — no REST token needed.
Seeding runs through a token-guarded `POST /admin/seed` route (x-admin-token
header vs ADMIN_TOKEN secret); seeded 4 policy documents / 12 passages
(warranty, finance, returns, service — original text, PKR) and 8 products
(4 cars, 4 parts). Secrets: NEON_URL, ADMIN_TOKEN (wrangler secret, never in git).

Tools:
- `search_sales_policy` — cited passages with similarity; abstains below 0.42 cosine similarity.
- `find_products` — semantic car/part search, optional category filter, PKR prices.
- `add_policy_document` — admin only (x-admin-token header), embeds + stores passages.

Eval: `npm run eval:retrieval` — 12 questions in evals/retrieval.json against
the live server: **12/12 (100%)** on Dec 14, 2026, including the abstention case.

Reflection: In-Worker embedding for seed + query keeps one code path and no
extra credentials. The abstention threshold is what makes policy answers safe
to cite. HNSW indexes are overkill at this size but prove the production shape.
