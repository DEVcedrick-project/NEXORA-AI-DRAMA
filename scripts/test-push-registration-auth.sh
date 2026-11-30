#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="https://vureiymqoosubwubhvdu.supabase.co/functions/v1/nexora-push-register"
BODY='{"token":"not-a-real-fcm-token","app_version":"v2.6.39","install_id":"00000000-0000-4000-8000-000000000000"}'
API_KEY="$(node -e 'const fs=require("fs"); const s=fs.readFileSync("www/index.html","utf8"); const m=s.match(/aiDramaBackend:\s*\{\s*url:\s*"[^"]+",\s*publishableKey:\s*"([^"]+)"/); if (!m) process.exit(1); process.stdout.write(m[1]);')"

check_app_check_gate() {
  local auth_header="${1:-}"
  local output status
  output="$(mktemp)"
  local args=(--silent --show-error --connect-timeout 10 --max-time 45 --retry 3 --retry-all-errors --retry-delay 5 --output "$output" --write-out "%{http_code}"
    --request POST "$ENDPOINT"
    --header "Content-Type: application/json"
    --header "apikey: $API_KEY"
    --header "x-nexora-app-id: com.devcedrick.nexoraaidrama"
    --data "$BODY")
  if [[ -n "$auth_header" ]]; then args+=(--header "Authorization: $auth_header"); fi
  status="$(curl "${args[@]}")"
  if [[ "$status" != "401" ]] || ! grep -q "valid NEXORA app attestation is required" "$output"; then
    echo "::error::Push registration did not reject the request at the expected App Check gate (HTTP $status)."
    cat "$output"
    rm -f "$output"
    return 1
  fi
  rm -f "$output"
}

# These requests intentionally omit App Check. They verify the attestation gate
# only; they do NOT exercise Firebase ID-token verification, which runs later.
check_app_check_gate
check_app_check_gate "Bearer not.a.valid.firebase.token"
echo "PASS: push registration rejects requests without valid App Check attestation."
