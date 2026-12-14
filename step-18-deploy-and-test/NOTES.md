# Step 18 — Deploy & test

Live MCP URLs:
- dev:     https://garagelink-step-18-dev.garagelink.workers.dev/mcp (435150f8-07c3-4577-9282-beac7dc766ef)
- staging: https://garagelink-step-18-staging.garagelink.workers.dev/mcp (678799f8-e188-4e49-8992-85046a78e9bd)
- prod:    https://garagelink-step-18-prod.garagelink.workers.dev/mcp (b1972f88-5a5c-464b-a250-15812169a471)

Wrangler envs dev/staging/prod, same code, APP_ENV/APP_VERSION vars so each
environment self-identifies (/health + get_environment, live-verified x3).
Custom domain: none owned — documented in RELEASE-CHECKLIST.md, workers.dev
used honestly. CI/CD: .github/workflows/ci-cd.yml (test -> staging -> manual
approval environment -> prod). Cross-client test plan table in
RELEASE-CHECKLIST.md (results to fill from real Claude/ChatGPT/inspector sessions).

Rollback practice ACTUALLY performed on staging (Dec 14):
1. v1 deployed: 678799f8-e188-4e49-8992-85046a78e9bd (APP_VERSION 1.0.0)
2. v2 deployed: a0f2844f-0560-4df9-a91f-9fe1d709542d (APP_VERSION 2.0.0-practice), /health showed 2.0.0-practice
3. `wrangler rollback --env staging` -> SUCCESS, v1 at 100% traffic
4. /health confirmed back to version 1.0.0

Reflection: Rollback is a skill you practise before you need it. Version ids in the
notes are the difference between "we rolled back" and proof.
