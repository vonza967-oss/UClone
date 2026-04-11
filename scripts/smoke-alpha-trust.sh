#!/usr/bin/env bash

set -euo pipefail

if ! command -v npx >/dev/null 2>&1; then
  echo "npx is required to run the alpha trust browser smoke test." >&2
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
SMOKE_REGISTER="${SMOKE_REGISTER:-0}"
SMOKE_RUN_ID="${SMOKE_RUN_ID:-$(date +%s)}"
SESSION="uat"
PWCLI=(npx --yes --package @playwright/cli playwright-cli --session "$SESSION")

base_url_json="$(BASE_URL="$BASE_URL" node -p "JSON.stringify(process.env.BASE_URL)")"
email_json="$(SMOKE_EMAIL="$SMOKE_EMAIL" node -p "JSON.stringify(process.env.SMOKE_EMAIL)")"
password_json="$(SMOKE_PASSWORD="$SMOKE_PASSWORD" node -p "JSON.stringify(process.env.SMOKE_PASSWORD)")"
smoke_register_json="$(SMOKE_REGISTER="$SMOKE_REGISTER" node -p "JSON.stringify(process.env.SMOKE_REGISTER === '1')")"
run_id_json="$(SMOKE_RUN_ID="$SMOKE_RUN_ID" node -p "JSON.stringify(process.env.SMOKE_RUN_ID)")"

cleanup() {
  "${PWCLI[@]}" close >/dev/null 2>&1 || true
}

trap cleanup EXIT

echo "Starting alpha trust browser smoke test against $BASE_URL"

if [[ "${SMOKE_PROVISION_USER:-0}" == "1" ]]; then
  SMOKE_EMAIL="$SMOKE_EMAIL" SMOKE_PASSWORD="$SMOKE_PASSWORD" SMOKE_PROVISION_USER=1 SMOKE_PROVISION_ONLY=1 npx tsx scripts/seed-alpha-smoke-data.ts >/dev/null
fi

"${PWCLI[@]}" delete-data >/dev/null 2>&1 || true
"${PWCLI[@]}" open about:blank >/dev/null
"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  const email = ${email_json};
  const password = ${password_json};
  const shouldRegister = ${smoke_register_json};

  await page.goto(baseUrl + '/login', { waitUntil: 'networkidle' });

  if (shouldRegister) {
    const registerForm = page.locator('form[action=\"/login/register\"]');
    await registerForm.getByLabel('Name').fill('Alpha Smoke Tester');
    await registerForm.getByLabel('Email').fill(email);
    await registerForm.getByLabel('Password').fill(password);
    await registerForm.getByRole('button', { name: 'Create account' }).click();
  } else {
    const signInForm = page.locator('form').filter({ hasText: 'Sign inWelcome back' });
    await signInForm.getByLabel('Email').fill(email);
    await signInForm.getByLabel('Password').fill(password);
    await signInForm.getByRole('button', { name: 'Sign in' }).click();
  }

  await page.waitForURL('**/app**', { timeout: 20000 });

  const feedbackHref = await page.getByRole('link', { name: 'Alpha feedback' }).getAttribute('href');
  if (!feedbackHref || !feedbackHref.startsWith('http')) {
    throw new Error('Expected Alpha feedback link to point at a configured external capture URL.');
  }

  await page.goto(baseUrl + '/app/entries', { waitUntil: 'networkidle' });

  const section = page.locator('section[id=\"section-values\"]');
  const textForm = section.locator('form[action=\"/app/entries/text\"]');
  await textForm.getByLabel('Title').fill('Alpha paste smoke note');
  await textForm.getByLabel('Mode').selectOption('paste');
  await textForm.getByLabel('Content').fill('Alpha paste smoke source says browser smoke should prove paste-mode save.');
  await textForm.getByRole('button', { name: 'Save raw entry' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('extraction started automatically'), null, { timeout: 20000 });

  const entriesText = await page.locator('body').textContent() || '';
  if (!entriesText.includes('Alpha paste smoke note') || !entriesText.includes('paste')) {
    throw new Error('Expected paste-mode raw entry to remain visible.');
  }

  return 'signed-in-and-paste-saved';
}" >/dev/null

SMOKE_EMAIL="$SMOKE_EMAIL" SMOKE_PASSWORD="$SMOKE_PASSWORD" SMOKE_RUN_ID="$SMOKE_RUN_ID" npx tsx scripts/seed-alpha-smoke-data.ts >/dev/null

"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  const runId = ${run_id_json};
  const prefix = 'Alpha smoke ' + runId;

  function candidate(label) {
    return page.locator('section[id^=\"candidate-\"]').filter({ hasText: label }).first();
  }

  async function bodyText() {
    return (await page.locator('body').textContent()) || '';
  }

  await page.goto(baseUrl + '/app/review', { waitUntil: 'networkidle' });
  let reviewText = await bodyText();
  for (const label of [
    prefix + ' approve candidate',
    prefix + ' edit candidate',
    prefix + ' reject candidate',
    prefix + ' merge candidate',
    prefix + ' pending-only candidate',
  ]) {
    if (!reviewText.includes(label)) {
      throw new Error('Expected seeded review candidate: ' + label);
    }
  }

  const editCard = candidate(prefix + ' edit candidate');
  await editCard.getByLabel('Label').fill(prefix + ' edited candidate');
  await editCard.getByLabel('Candidate').fill('Alpha edited marker should remain pending until explicit approval.');
  await editCard.getByRole('button', { name: 'Save edits' }).click();
  await page.waitForLoadState('networkidle');
  reviewText = await bodyText();
  if (!reviewText.includes(prefix + ' edited candidate') || !reviewText.includes('edits were saved')) {
    throw new Error('Expected candidate edit to persist.');
  }

  const rejectCard = candidate(prefix + ' reject candidate');
  await rejectCard.getByRole('button', { name: 'Reject candidate' }).click();
  await page.waitForLoadState('networkidle');
  reviewText = await bodyText();
  if (!reviewText.includes('Candidate rejected.') || reviewText.includes(prefix + ' reject candidate')) {
    throw new Error('Expected candidate rejection to remove the pending card.');
  }

  const approveCard = candidate(prefix + ' approve candidate');
  await approveCard.getByRole('button', { name: 'Approve as new memory' }).click();
  await page.waitForLoadState('networkidle');
  reviewText = await bodyText();
  if (!reviewText.includes('was approved and added to long-term memory')) {
    throw new Error('Expected candidate approval notice.');
  }

  const mergeCard = candidate(prefix + ' merge candidate');
  const mergeSelect = mergeCard.getByLabel('Target memory');
  const selectedTarget = await mergeSelect.inputValue();
  if (!selectedTarget) {
    await mergeSelect.evaluate((select) => {
      const element = select;
      const option = Array.from(element.options).find((item) => item.value);
      if (!option) {
        throw new Error('No merge target option was available.');
      }
      element.value = option.value;
      element.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  await mergeCard.getByRole('button', { name: 'Merge into selected memory' }).click();
  await page.waitForLoadState('networkidle');
  reviewText = await bodyText();
  if (!reviewText.includes('was merged into approved memory')) {
    throw new Error('Expected candidate merge notice.');
  }

  await page.goto(baseUrl + '/app/profile', { waitUntil: 'networkidle' });
  const profileText = await bodyText();
  if (!profileText.includes('This dashboard is generated from approved memory only')) {
    throw new Error('Expected approved-only profile copy.');
  }
  if (!profileText.includes('Alpha approved marker should appear in profile after approval.')) {
    throw new Error('Expected approved candidate to appear in profile.');
  }
  if (!profileText.includes('Alpha merged marker should appear after merge.')) {
    throw new Error('Expected merged candidate value to appear in profile.');
  }
  for (const blocked of [
    'ALPHA_PENDING_SHOULD_NOT_APPEAR_IN_PROFILE',
    'Alpha rejected marker should not appear in profile.',
    'Alpha edited marker should remain pending until explicit approval.',
  ]) {
    if (profileText.includes(blocked)) {
      throw new Error('Profile included unapproved memory: ' + blocked);
    }
  }

  const sourceLink = page.getByRole('link', { name: /Open linked source/ }).first();
  await sourceLink.click();
  await page.waitForLoadState('networkidle');
  if (!page.url().includes('/app/entries#entry-')) {
    throw new Error('Expected profile source link to navigate to an entries anchor.');
  }
  const sourceText = await bodyText();
  if (!sourceText.includes('Recent raw entries')) {
    throw new Error('Expected source link destination to be the entries page.');
  }

  await page.getByRole('button', { name: 'Log out' }).click();
  await page.waitForURL('**/login**', { timeout: 20000 });
  await page.goto(baseUrl + '/app', { waitUntil: 'networkidle' });
  if (!page.url().includes('/login')) {
    throw new Error('Expected signed-out protected route visit to redirect to login.');
  }

  return 'alpha-trust-ok';
}" >/dev/null

echo "Alpha trust browser smoke test passed."
