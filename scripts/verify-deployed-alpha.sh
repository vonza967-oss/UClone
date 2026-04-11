#!/usr/bin/env bash

set -euo pipefail

fail() {
  echo "verify:deployed-alpha failed: $*" >&2
  exit 1
}

require_env() {
  local name="$1"

  if [[ -z "${!name:-}" ]]; then
    fail "$name is required."
  fi
}

APP_URL="${SMOKE_BASE_URL:-${APP_URL:-}}"

if [[ -z "$APP_URL" ]]; then
  fail "SMOKE_BASE_URL or APP_URL is required and must point at the deployed app."
fi

APP_URL="${APP_URL%/}"

node - "$APP_URL" <<'NODE'
const target = process.argv[2];
let url;

try {
  url = new URL(target);
} catch {
  console.error("SMOKE_BASE_URL/APP_URL must be a valid URL.");
  process.exit(1);
}

const localHosts = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
const placeholderHosts = new Set([
  "your-app.onrender.com",
  "your-alpha-app.example.com",
  "your-real-deployed-alpha-url",
]);
if (!["http:", "https:"].includes(url.protocol)) {
  console.error("SMOKE_BASE_URL/APP_URL must use http or https.");
  process.exit(1);
}

if (localHosts.has(url.hostname) || url.hostname.endsWith(".localhost")) {
  console.error("SMOKE_BASE_URL/APP_URL must be a real deployed target, not localhost.");
  process.exit(1);
}

if (placeholderHosts.has(url.hostname) || url.hostname.endsWith(".example.com")) {
  console.error("SMOKE_BASE_URL/APP_URL still points at a placeholder; replace it with the real deployed app URL.");
  process.exit(1);
}
NODE

require_env "SMOKE_EMAIL"
require_env "SMOKE_PASSWORD"
require_env "CRON_SECRET"
require_env "NEXT_PUBLIC_ALPHA_FEEDBACK_URL"
require_env "NEXT_PUBLIC_SUPABASE_URL"
require_env "NEXT_PUBLIC_SUPABASE_ANON_KEY"
require_env "SUPABASE_SERVICE_ROLE_KEY"

node - "$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" <<'NODE'
const target = process.argv[2];
let url;

try {
  url = new URL(target);
} catch {
  console.error("NEXT_PUBLIC_ALPHA_FEEDBACK_URL must be a valid URL.");
  process.exit(1);
}

if (!["http:", "https:"].includes(url.protocol)) {
  console.error("NEXT_PUBLIC_ALPHA_FEEDBACK_URL must use http or https.");
  process.exit(1);
}
NODE

if ! command -v curl >/dev/null 2>&1; then
  fail "curl is required."
fi

echo "Verifying deployed alpha target: $APP_URL"

if [[ -n "${SMOKE_SIGNUP_EMAIL:-}" ]]; then
  SMOKE_BASE_URL="$APP_URL" \
    SMOKE_SIGNUP_EMAIL="$SMOKE_SIGNUP_EMAIL" \
    SMOKE_SIGNUP_PASSWORD="${SMOKE_SIGNUP_PASSWORD:-${SMOKE_PASSWORD:-}}" \
    SMOKE_SIGNUP_NAME="${SMOKE_SIGNUP_NAME:-Public Signup Smoke}" \
    SMOKE_CAPTCHA_TOKEN="${SMOKE_CAPTCHA_TOKEN:-}" \
    SMOKE_EXPECT_EMAIL_CONFIRMATION="${SMOKE_EXPECT_EMAIL_CONFIRMATION:-}" \
    npm run smoke:public-signup
else
  echo "Skipping deployed public signup smoke because SMOKE_SIGNUP_EMAIL is not set."
fi

if ! curl --silent --show-error --fail --location --max-time 20 --head \
  "$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" >/dev/null; then
  curl --silent --show-error --fail --location --max-time 20 \
    --output /dev/null "$NEXT_PUBLIC_ALPHA_FEEDBACK_URL" ||
    fail "NEXT_PUBLIC_ALPHA_FEEDBACK_URL did not return a successful HTTP response."
fi

tmp_dir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

worker_body="$tmp_dir/worker.json"

missing_status="$(
  curl --silent --show-error --output "$tmp_dir/worker-missing.json" \
    --write-out "%{http_code}" \
    "$APP_URL/api/internal/jobs" || true
)"

if [[ "$missing_status" != "401" ]]; then
  fail "worker route without bearer returned $missing_status; expected 401."
fi

wrong_status="$(
  curl --silent --show-error --output "$tmp_dir/worker-wrong.json" \
    --write-out "%{http_code}" \
    -H "Authorization: Bearer wrong-secret" \
    "$APP_URL/api/internal/jobs" || true
)"

if [[ "$wrong_status" != "401" ]]; then
  fail "worker route with wrong bearer returned $wrong_status; expected 401."
fi

correct_status="$(
  curl --silent --show-error --output "$worker_body" \
    --write-out "%{http_code}" \
    -H "Authorization: Bearer $CRON_SECRET" \
    "$APP_URL/api/internal/jobs" || true
)"

if [[ "$correct_status" != "200" ]]; then
  fail "worker route with CRON_SECRET returned $correct_status; expected 200."
fi

node - "$worker_body" <<'NODE'
const fs = require("node:fs");
const payload = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));

if (!payload.ok || typeof payload.runId !== "string" || payload.runId.length === 0) {
  console.error("Worker response must include ok=true and a runId.");
  process.exit(1);
}
NODE

SMOKE_BASE_URL="$APP_URL" \
SMOKE_WORKER_SECRET="$CRON_SECRET" \
npm run smoke:upload-flow

SMOKE_BASE_URL="$APP_URL" \
npm run smoke:alpha-trust

echo "Deployed alpha verification passed."
