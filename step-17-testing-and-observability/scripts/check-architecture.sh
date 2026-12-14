#!/usr/bin/env bash
# Grep-based architecture rules (see ARCHITECTURE.md). Must pass in CI.
set -u; cd "$(dirname "$0")/.."; fail=0
check() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; fail=1; fi; }
check "no secrets in source"      "! grep -rEn 'sk_live|sk_test_|whsec_|password\s*=' src/"
check "tools log with request_id" "grep -q 'request_id: requestId' src/index.ts"
check "stateless transport"       "grep -q 'sessionIdGenerator: undefined' src/index.ts"
check "no eval/Function"          "! grep -rEn 'eval\(|new Function' src/"
check "structured JSON logs"      "grep -q 'JSON.stringify' src/index.ts"
check "evals file has 30 prompts" "[ $(grep -c '"prompt"' evals/prompts.json) -eq 30 ]"
exit $fail
