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

if [[ -z "${CRON_SECRET:-}" ]]; then
  echo "CRON_SECRET is required so the smoke run can process queued extraction work." >&2
  exit 1
fi

BASE_URL="${SMOKE_BASE_URL:-http://localhost:3200}"
SMOKE_REGISTER="${SMOKE_REGISTER:-0}"
SESSION="uup"
PWCLI=(npx --yes --package @playwright/cli playwright-cli --session "$SESSION")

mkdir -p output/playwright
VALID_UPLOAD_PATH="$(mktemp output/playwright/upload-valid-XXXXXX.md)"
INVALID_UPLOAD_PATH="$(mktemp output/playwright/upload-invalid-XXXXXX.exe)"

cat > "$VALID_UPLOAD_PATH" <<'EOF'
# Values note

I value direct feedback, thoughtful collaboration, and careful review before launch.
EOF

printf 'MZnotreally' > "$INVALID_UPLOAD_PATH"

base_url_json="$(BASE_URL="$BASE_URL" node -p "JSON.stringify(process.env.BASE_URL)")"
email_json="$(SMOKE_EMAIL="$SMOKE_EMAIL" node -p "JSON.stringify(process.env.SMOKE_EMAIL)")"
password_json="$(SMOKE_PASSWORD="$SMOKE_PASSWORD" node -p "JSON.stringify(process.env.SMOKE_PASSWORD)")"
valid_upload_json="$(VALID_UPLOAD_PATH="$VALID_UPLOAD_PATH" node -p "JSON.stringify(process.env.VALID_UPLOAD_PATH)")"
invalid_upload_json="$(INVALID_UPLOAD_PATH="$INVALID_UPLOAD_PATH" node -p "JSON.stringify(process.env.INVALID_UPLOAD_PATH)")"
smoke_register_json="$(SMOKE_REGISTER="$SMOKE_REGISTER" node -p "JSON.stringify(process.env.SMOKE_REGISTER === '1')")"

cleanup() {
  rm -f "$VALID_UPLOAD_PATH" "$INVALID_UPLOAD_PATH"
  "${PWCLI[@]}" close >/dev/null 2>&1 || true
}

trap cleanup EXIT

echo "Starting upload browser smoke test against $BASE_URL"

"${PWCLI[@]}" delete-data >/dev/null 2>&1 || true
"${PWCLI[@]}" open about:blank >/dev/null
"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  const email = ${email_json};
  const password = ${password_json};
  const validUploadPath = ${valid_upload_json};
  const invalidUploadPath = ${invalid_upload_json};
  const shouldRegister = ${smoke_register_json};

  await page.goto(baseUrl + '/login', { waitUntil: 'networkidle' });

  if (shouldRegister) {
    const registerForm = page.locator('form').filter({ hasText: 'RegisterCreate account' });
    await registerForm.getByLabel('Name').fill('Upload Smoke Tester');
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
  await page.goto(baseUrl + '/app/entries', { waitUntil: 'networkidle' });

  const section = page.locator('section[id=\"section-values\"]');
  const uploadForm = section.locator('form[action=\"/app/entries/upload\"]');

  await uploadForm.getByLabel('Title').fill('Invalid upload');
  await uploadForm.getByLabel('File').setInputFiles(invalidUploadPath);
  await uploadForm.getByRole('button', { name: 'Upload file' }).click();
  await page.waitForLoadState('networkidle');

  const invalidBody = await page.locator('body').textContent();
  if (!invalidBody || !invalidBody.includes('Only UTF-8 TXT, Markdown, CSV, and JSON files are supported right now.')) {
    throw new Error('Expected invalid upload rejection notice.');
  }
  if (invalidBody.includes('Server action not found.')) {
    throw new Error('Invalid upload should not end on the server action error page.');
  }

  await page.goto(baseUrl + '/app/entries', { waitUntil: 'networkidle' });
  const uploadFormAgain = page.locator('section[id=\"section-values\"] form[action=\"/app/entries/upload\"]');
  await uploadFormAgain.getByLabel('Title').fill('Values upload');
  await uploadFormAgain.getByLabel('File').setInputFiles(validUploadPath);
  await uploadFormAgain.getByRole('button', { name: 'Upload file' }).click();
  await page.waitForLoadState('networkidle');

  const successBody = await page.locator('body').textContent();
  if (!successBody || !successBody.includes('was uploaded and saved as a raw entry.')) {
    throw new Error('Expected successful upload notice.');
  }
  if (!successBody.includes('upload-valid-')) {
    throw new Error('Expected the uploaded file to appear on the entries page.');
  }
  if (successBody.includes('Server action not found.')) {
    throw new Error('Valid upload should not end on the server action error page.');
  }

  await section.locator('form[action=\"/app/extract\"]').getByRole('button').click();
  await page.waitForLoadState('networkidle');
  if (!page.url().includes('/app?job=')) {
    throw new Error('Expected extraction to queue after the upload.');
  }

  return 'queued';
}" >/dev/null

curl --fail --silent --show-error \
  -X POST \
  -H "Authorization: Bearer $CRON_SECRET" \
  "$BASE_URL/api/internal/jobs" >/dev/null

"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  await page.goto(baseUrl + '/app/review', { waitUntil: 'networkidle' });
  const reviewText = await page.locator('body').textContent();
  if (!reviewText || reviewText.includes('No pending candidates right now')) {
    throw new Error('Expected upload-driven extraction to create reviewable candidates.');
  }
  if (!reviewText.includes('Values')) {
    throw new Error('Expected the upload candidate to land in review.');
  }

  await page.goto(baseUrl + '/app/entries', { waitUntil: 'networkidle' });
  const entriesText = await page.locator('body').textContent();
  if (!entriesText || !entriesText.includes('Latest extraction job')) {
    throw new Error('Expected extraction job status to remain visible on entries.');
  }
  if (!entriesText.includes('completed')) {
    throw new Error('Expected the upload-backed extraction job to complete.');
  }

  return 'ok';
}" >/dev/null

echo "Upload browser smoke test passed."
