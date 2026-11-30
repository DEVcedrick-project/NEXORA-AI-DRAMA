#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="https://vureiymqoosubwubhvdu.supabase.co/functions/v1/nexora-push-register"
BODY='{"token":"not-a-real-fcm-token","app_version":"v2.6.39","install_id":"00000000-0000-4000-8000-000000000000"}'
API_KEY="$(node -e 'const fs=require("fs"); const s=fs.readFileSync("www/index.html","utf8"); const m=s.match(/aiDramaBackend:\s*\{\s*url:\s*"[^"]+",\s*publishableKey:\s*"([^"]+)"/); if (!m) process.exit(1); process.stdout.write(m[1]);')"

check_auth_rejection() {
  local auth_header="$1"
  local expected_error="$2"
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
  if [[ "$status" != "401" ]] || ! grep -Fq "\"error\":\"$expected_error\"" "$output"; then
    echo "::error::Expected HTTP 401 with '$expected_error'; received HTTP $status."
    cat "$output"
    rm -f "$output"
    return 1
  fi
  rm -f "$output"
}

# App Check enforcement is configurable. With enforcement disabled, requests
# proceed to Firebase authentication; assert the exact missing/invalid-auth errors.
check_auth_rejection "" "Firebase authentication required"
check_auth_rejection "Bearer not.a.valid.firebase.token" "Invalid or expired Firebase ID token"
echo "PASS: push registration rejects missing and invalid Firebase ID tokens."
