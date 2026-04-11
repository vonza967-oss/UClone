#!/usr/bin/env bash

set -euo pipefail

if ! command -v npx >/dev/null 2>&1; then
  echo "npx is required to run the browser smoke test." >&2
  exit 1
fi

if [[ -z "${SMOKE_EMAIL:-}" ]]; then
  echo "SMOKE_EMAIL is required." >&2
  exit 1
fi

if [[ -z "${SMOKE_PASSWORD:-}" ]]; then
  echo "SMOKE_PASSWORD is required." >&2
  exit 1
fi

BASE_URL="${SMOKE_BASE_URL:-http://localhost:3200}"
PWCLI=(npx --yes --package @playwright/cli playwright-cli --session uclone-core-smoke)

base_url_json="$(node -p "JSON.stringify(process.env.BASE_URL)" BASE_URL="$BASE_URL")"
email_json="$(node -p "JSON.stringify(process.env.SMOKE_EMAIL)")"
password_json="$(node -p "JSON.stringify(process.env.SMOKE_PASSWORD)")"

cleanup() {
  "${PWCLI[@]}" close >/dev/null 2>&1 || true
}

trap cleanup EXIT

echo "Starting browser smoke test against $BASE_URL"

"${PWCLI[@]}" delete-data >/dev/null 2>&1 || true
"${PWCLI[@]}" open about:blank >/dev/null
"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  const email = ${email_json};
  const password = ${password_json};

  await page.goto(baseUrl + '/app', { waitUntil: 'networkidle' });
  if (!page.url().includes('/login')) {
    throw new Error('Expected unauthenticated /app visit to redirect to /login.');
  }

  await page.locator('form').filter({ hasText: 'Sign inWelcome backUse this' }).getByLabel('Email').fill(email);
  await page.locator('form').filter({ hasText: 'Sign inWelcome backUse this' }).getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL('**/app**');
  await page.waitForLoadState('networkidle');

  const signedInText = await page.locator('body').textContent();
  if (!signedInText || !signedInText.includes('Signed in as')) {
    throw new Error('Expected signed-in app chrome after login.');
  }

  const checks = [
    ['/app/entries', 'Ingestion'],
    ['/app/review', 'Review'],
    ['/app/profile', 'Profile dashboard'],
  ];

  for (const [path, marker] of checks) {
    await page.goto(baseUrl + path, { waitUntil: 'networkidle' });
    const bodyText = await page.locator('body').textContent();
    if (!bodyText || !bodyText.includes(marker)) {
      throw new Error('Expected marker \"' + marker + '\" on ' + path + '.');
    }
  }

  return 'ok';
}" >/dev/null

echo "Browser smoke test passed."
