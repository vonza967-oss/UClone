#!/usr/bin/env bash

set -euo pipefail

if ! command -v npx >/dev/null 2>&1; then
  echo "npx is required to run the public signup browser smoke test." >&2
  exit 1
fi

BASE_URL="${SMOKE_BASE_URL:-http://localhost:3200}"
SIGNUP_NAME="${SMOKE_SIGNUP_NAME:-Public Signup Smoke}"
SIGNUP_EMAIL="${SMOKE_SIGNUP_EMAIL:-${SMOKE_EMAIL:-}}"
SIGNUP_PASSWORD="${SMOKE_SIGNUP_PASSWORD:-${SMOKE_PASSWORD:-}}"
CAPTCHA_TOKEN="${SMOKE_CAPTCHA_TOKEN:-}"
EXPECT_EMAIL_CONFIRMATION="${SMOKE_EXPECT_EMAIL_CONFIRMATION:-}"
SESSION="ups"
PWCLI=(npx --yes --package @playwright/cli playwright-cli --session "$SESSION")

if [[ -z "$SIGNUP_EMAIL" ]]; then
  echo "SMOKE_SIGNUP_EMAIL or SMOKE_EMAIL is required." >&2
  exit 1
fi

if [[ -z "$SIGNUP_PASSWORD" ]]; then
  echo "SMOKE_SIGNUP_PASSWORD or SMOKE_PASSWORD is required." >&2
  exit 1
fi

base_url_json="$(BASE_URL="$BASE_URL" node -p "JSON.stringify(process.env.BASE_URL)")"
name_json="$(SIGNUP_NAME="$SIGNUP_NAME" node -p "JSON.stringify(process.env.SIGNUP_NAME)")"
email_json="$(SIGNUP_EMAIL="$SIGNUP_EMAIL" node -p "JSON.stringify(process.env.SIGNUP_EMAIL)")"
password_json="$(SIGNUP_PASSWORD="$SIGNUP_PASSWORD" node -p "JSON.stringify(process.env.SIGNUP_PASSWORD)")"
captcha_token_json="$(CAPTCHA_TOKEN="$CAPTCHA_TOKEN" node -p "JSON.stringify(process.env.CAPTCHA_TOKEN || null)")"
expect_email_confirmation_json="$(
  EXPECT_EMAIL_CONFIRMATION="$EXPECT_EMAIL_CONFIRMATION" \
    node -p "JSON.stringify(process.env.EXPECT_EMAIL_CONFIRMATION || null)"
)"

cleanup() {
  "${PWCLI[@]}" close >/dev/null 2>&1 || true
}

trap cleanup EXIT

echo "Starting public signup browser smoke test against $BASE_URL"

"${PWCLI[@]}" delete-data >/dev/null 2>&1 || true
"${PWCLI[@]}" open about:blank >/dev/null
"${PWCLI[@]}" run-code "async page => {
  const baseUrl = ${base_url_json};
  const name = ${name_json};
  const email = ${email_json};
  const password = ${password_json};
  const captchaToken = ${captcha_token_json};
  const expectEmailConfirmation = ${expect_email_confirmation_json};

  await page.goto(baseUrl + '/login', { waitUntil: 'networkidle' });

  const signInForm = page.locator('form[action=\"/login/sign-in\"]');
  const registerForm = page.locator('form[action=\"/login/register\"]');

  if ((await signInForm.count()) !== 1) {
    throw new Error('Expected a distinct sign-in form on /login.');
  }
  if ((await registerForm.count()) !== 1) {
    throw new Error('Expected a public signup form on /login.');
  }

  await registerForm.getByLabel('Name').fill(name);
  await registerForm.getByLabel('Email').fill(email);
  await registerForm.getByLabel('Password').fill(password);

  if (captchaToken) {
    await registerForm.evaluate((form, token) => {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = 'captchaToken';
      input.value = token;
      form.appendChild(input);
    }, captchaToken);
  }

  await registerForm.getByRole('button', { name: 'Create account' }).click();
  await page.waitForLoadState('networkidle');

  const bodyText = (await page.locator('body').textContent()) || '';
  const signedIn = page.url().includes('/app') || bodyText.includes('Signed in as');
  const confirmationRequired = bodyText.includes('Check your email to confirm it');

  if (bodyText.includes('Please complete the CAPTCHA challenge')) {
    throw new Error('Signup requires CAPTCHA. Provide SMOKE_CAPTCHA_TOKEN from a test CAPTCHA configuration, or run this smoke before enabling CAPTCHA.');
  }

  if (expectEmailConfirmation === '1' && !confirmationRequired) {
    throw new Error('Expected email confirmation after signup, but the app entered a signed-in flow.');
  }

  if (expectEmailConfirmation === '0' && !signedIn) {
    throw new Error('Expected immediate signed-in signup, but the app asked for email confirmation.');
  }

  if (!signedIn && !confirmationRequired) {
    throw new Error('Expected signup to either enter the app or show the email-confirmation notice.');
  }

  if (signedIn) {
    await page.getByRole('button', { name: 'Log out' }).click();
    await page.waitForURL('**/login**', { timeout: 20000 });
  }

  return confirmationRequired ? 'signup-confirmation-required' : 'signup-signed-in';
}" >/dev/null

echo "Public signup browser smoke test passed."
