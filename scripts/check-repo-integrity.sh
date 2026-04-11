#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Checking .env.local ignore rules..."

if git ls-files --error-unmatch .env.local >/dev/null 2>&1; then
  echo "::error title=.env.local is tracked::.env.local must never be committed."
  exit 1
fi

if ! git check-ignore -q .env.local; then
  echo "::error title=.env.local is not ignored::.env.local must be ignored by git."
  exit 1
fi

echo "Checking for tracked environment files..."

tracked_env_files="$(git ls-files '.env*' ':!.env.example')"

if [[ -n "$tracked_env_files" ]]; then
  echo "::error title=Tracked env files found::Only .env.example may be committed."
  printf '%s\n' "$tracked_env_files"
  exit 1
fi

echo "Scanning tracked files for likely secret material..."

has_findings=0

scan_pattern() {
  local label="$1"
  local pattern="$2"
  local matches

  matches="$(git grep -nI -E --full-name -e "$pattern" -- . || true)"

  if [[ -n "$matches" ]]; then
    echo "::error title=${label}::Likely secret detected in a tracked file."
    printf '%s\n' "$matches"
    has_findings=1
  fi
}

scan_pattern "OpenAI key" "OPENAI_API_KEY[[:space:]]*[:=][[:space:]]*[\"']?sk-(proj-)?[A-Za-z0-9_-]{20,}"
scan_pattern "Supabase key" "(SUPABASE_SERVICE_ROLE_KEY|NEXT_PUBLIC_SUPABASE_ANON_KEY)[[:space:]]*[:=][[:space:]]*[\"']?eyJ[A-Za-z0-9._-]{20,}"
scan_pattern "GitHub token" "(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})"
scan_pattern "AWS access key" "AKIA[0-9A-Z]{16}"
scan_pattern "Google API key" "AIza[0-9A-Za-z_-]{35}"
scan_pattern "Stripe secret key" "sk_(live|test)_[A-Za-z0-9]{16,}"
scan_pattern "Slack token" "xox[baprs]-[A-Za-z0-9-]{10,}"
scan_pattern "Private key" "-----BEGIN ([A-Z0-9 ]+ )?PRIVATE KEY-----"

if [[ "$has_findings" -ne 0 ]]; then
  exit 1
fi

echo "Repo integrity checks passed."
