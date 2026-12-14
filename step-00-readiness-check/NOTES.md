# Step 00 — Readiness check

No server this step (readiness only).

Checks:
1. Node v24.22.1 installed (≥ 24.22.1 required) — verified.
2. npm 10.9.4 — verified.
3. Cloudflare account created (free tier), API token with Workers/KV/D1/Queues/
   Hyperdrive/R2/Vectorize/Workers AI permissions — verified active.
4. workers.dev subdomain registered: garagelink.workers.dev.
5. Neon account created (free tier), project "my-neon-project" (AWS US West 2).
6. Git repository initialised locally, ready to push to the owner's GitHub.
7. Environment variable convention: `GARAGELINK_ENV=dev` for local runs;
   secrets only via Wrangler secrets / vault, never committed.

Reflection: The toolchain is ready end to end. The one open item is wiring the
Neon API key into the vault so database steps can run migrations. Everything
else can deploy today on free tiers.
