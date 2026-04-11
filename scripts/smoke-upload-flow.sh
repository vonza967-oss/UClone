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
worker_secret_json="$(
  SMOKE_WORKER_SECRET="${SMOKE_WORKER_SECRET:-}" \
    node -p "JSON.stringify(process.env.SMOKE_WORKER_SECRET || null)"
)"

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
  const workerSecret = ${worker_secret_json};

  async function runWorker(label) {
    if (!workerSecret) {
      return;
    }

    const response = await page.request.get(baseUrl + '/api/internal/jobs', {
      headers: {
        authorization: 'Bearer ' + workerSecret,
      },
      timeout: 60000,
    });

    if (!response.ok()) {
      throw new Error(label + ' worker run returned HTTP ' + response.status() + '.');
    }

    const payload = await response.json();
    if (!payload.ok || !payload.runId) {
      throw new Error(label + ' worker run did not return a successful runId payload.');
    }
  }

  await page.goto(baseUrl + '/login', { waitUntil: 'networkidle' });

  if (shouldRegister) {
    const registerForm = page.locator('form[action=\"/login/register\"]');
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
  const textForm = section.locator('form[action=\"/app/entries/text\"]');
  await textForm.getByLabel('Title').fill('Values smoke note');
  await textForm.getByLabel('Content').fill('I value direct feedback, thoughtful collaboration, and careful review before launch.');
  await textForm.getByRole('button', { name: 'Save raw entry' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('extraction started automatically'), null, { timeout: 20000 });

  if (!page.url().includes('/app/entries')) {
    throw new Error('Expected raw-entry save to stay on the entries page.');
  }
  if (page.url().includes('notice=')) {
    throw new Error('Expected enhanced raw-entry save to avoid the notice redirect URL.');
  }

  const afterRawSaveBody = await page.locator('body').textContent();
  if (!afterRawSaveBody || !afterRawSaveBody.includes('Values smoke note')) {
    throw new Error('Expected saved raw entry to remain visible in the current section.');
  }
  if (!afterRawSaveBody.includes('Latest extraction job')) {
    throw new Error('Expected automatic extraction job status after raw-entry save.');
  }

  await runWorker('raw-entry');

  const uploadForm = section.locator('form[action=\"/app/entries/upload\"]');

  await uploadForm.getByLabel('Title').fill('Invalid upload');
  await uploadForm.getByLabel('File').setInputFiles(invalidUploadPath);
  await uploadForm.getByRole('button', { name: 'Upload file' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('Only UTF-8 TXT, Markdown, CSV, and JSON files are supported right now.'), null, { timeout: 20000 });

  const invalidBody = await page.locator('body').textContent();
  if (!invalidBody || !invalidBody.includes('Only UTF-8 TXT, Markdown, CSV, and JSON files are supported right now.')) {
    throw new Error('Expected invalid upload rejection notice.');
  }
  if (!page.url().includes('/app/entries') || page.url().includes('notice=')) {
    throw new Error('Expected invalid upload rejection to stay inside the entries experience.');
  }
  if (invalidBody.includes('Server action not found.')) {
    throw new Error('Invalid upload should not end on the server action error page.');
  }

  const uploadFormAgain = page.locator('section[id=\"section-values\"] form[action=\"/app/entries/upload\"]');
  await uploadFormAgain.getByLabel('Title').fill('Values upload');
  await uploadFormAgain.getByLabel('File').setInputFiles(validUploadPath);
  await uploadFormAgain.getByRole('button', { name: 'Upload file' }).click();
  await page.waitForFunction(() => document.body.innerText.includes('was uploaded and saved as a raw entry'), null, { timeout: 20000 });

  const successBody = await page.locator('body').textContent();
  if (!successBody || !successBody.includes('was uploaded and saved as a raw entry.')) {
    throw new Error('Expected successful upload notice.');
  }
  if (!successBody.includes('extraction started automatically')) {
    throw new Error('Expected successful upload to start extraction automatically.');
  }
  if (!successBody.includes('upload-valid-')) {
    throw new Error('Expected the uploaded file to appear on the entries page.');
  }
  if (!page.url().includes('/app/entries') || page.url().includes('notice=')) {
    throw new Error('Expected successful upload to stay inside the entries experience.');
  }
  if (successBody.includes('Server action not found.')) {
    throw new Error('Valid upload should not end on the server action error page.');
  }

  await runWorker('upload');

  let reviewText = '';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.goto(baseUrl + '/app/review', { waitUntil: 'networkidle' });
    reviewText = await page.locator('body').textContent() || '';
    if (reviewText && !reviewText.includes('No pending candidates right now') && reviewText.includes('Values')) {
      break;
    }
    await page.waitForTimeout(1000);
  }

  if (!reviewText || reviewText.includes('No pending candidates right now')) {
    throw new Error('Expected automatic extraction to create reviewable candidates.');
  }
  if (!reviewText.includes('Values')) {
    throw new Error('Expected the values candidates to land in review.');
  }

  await page.goto(baseUrl + '/app/entries', { waitUntil: 'networkidle' });
  const entriesText = await page.locator('body').textContent();
  if (!entriesText || !entriesText.includes('Latest extraction job')) {
    throw new Error('Expected extraction job status to remain visible on entries.');
  }
  if (!entriesText.includes('completed')) {
    throw new Error('Expected automatic extraction jobs to complete.');
  }

  return 'ok';
}" >/dev/null

echo "Upload browser smoke test passed."
