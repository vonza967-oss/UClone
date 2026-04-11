import { redirect } from "next/navigation";

import { FormPendingState } from "@/components/form-pending-state";
import { FormSubmitButton } from "@/components/form-submit-button";
import { NoticeBanner } from "@/components/notice-banner";
import { DEMO_USER } from "@/lib/demo";
import { getCurrentUser } from "@/lib/auth/auth";

export default async function LoginPage() {
  const user = await getCurrentUser();
  const allowRegistration = process.env.NODE_ENV !== "production";

  if (user) {
    redirect("/app");
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(255,227,181,0.8),_rgba(245,239,229,0.95)_45%,_#efe8db_100%)]">
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-4 py-12 sm:px-6 lg:flex-row lg:items-center lg:gap-10 lg:px-8">
        <section className="mb-10 max-w-2xl lg:mb-0">
          <p className="font-mono text-xs uppercase tracking-[0.4em] text-stone-500">
            UClone Core V1
          </p>
          <h1 className="mt-4 max-w-xl font-display text-5xl leading-tight text-stone-950">
            Build an evidence-backed model of the user, one memory at a time.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-stone-700">
            Capture raw information, extract structured memory candidates, review
            them deliberately, and generate a profile strictly from approved
            memory.
          </p>

          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            {[
              "Raw entries stay traceable.",
              "Every memory keeps evidence.",
              "Nothing durable bypasses review.",
            ].map((item) => (
              <div
                key={item}
                className="rounded-[1.75rem] border border-stone-300/70 bg-white/70 p-4 text-sm text-stone-700 shadow-sm backdrop-blur"
              >
                {item}
              </div>
            ))}
          </div>

          <div className="mt-8 rounded-[1.75rem] border border-stone-300/70 bg-white/75 p-5 shadow-sm backdrop-blur">
            <p className="font-semibold text-stone-900">Private alpha: what a tester should do</p>
            <ol className="mt-3 space-y-2 text-sm leading-6 text-stone-700">
              <li>1. Sign in with the account prepared for your alpha session.</li>
              <li>2. Let extraction start automatically and inspect the candidate evidence.</li>
              <li>3. Approve or reject the candidate on the review screen.</li>
              <li>4. Open the profile dashboard and verify the source links feel trustworthy.</li>
            </ol>
            <p className="mt-4 text-sm leading-6 text-stone-600">
              Best first-pass uploads: TXT, Markdown, CSV, or JSON. The app is focused on
              understanding only, not replies or automation.
            </p>
          </div>
        </section>

        <section className="w-full max-w-2xl rounded-[2rem] border border-stone-300/80 bg-white/90 p-6 shadow-[0_24px_80px_rgba(80,56,20,0.12)] backdrop-blur sm:p-8">
          <div className="space-y-4">
            <NoticeBanner />
            {process.env.NODE_ENV !== "production" ? (
              <section className="rounded-[1.5rem] border border-[rgba(181,91,62,0.24)] bg-[rgba(255,245,240,0.92)] p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                      Local Demo Login
                    </p>
                    <p className="mt-2 text-sm leading-7 text-stone-700">
                      Use the seeded development account for the five-minute walkthrough.
                    </p>
                    <p className="mt-3 text-sm text-stone-600">
                      <span className="font-semibold text-stone-900">Email:</span>{" "}
                      <code>{DEMO_USER.email}</code>
                    </p>
                    <p className="mt-1 text-sm text-stone-600">
                      <span className="font-semibold text-stone-900">Password:</span>{" "}
                      <code>{DEMO_USER.password}</code>
                    </p>
                  </div>

                  <form action="/login/demo" method="post">
                    <button
                      type="submit"
                      className="rounded-full bg-stone-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
                    >
                      Use demo account
                    </button>
                  </form>
                </div>
              </section>
            ) : null}
            <div className={allowRegistration ? "grid gap-6 lg:grid-cols-2" : "grid gap-6"}>
              <form action="/login/sign-in" method="post" className="space-y-4 rounded-[1.5rem] border border-stone-200 bg-stone-50/80 p-5">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                    Sign in
                  </p>
                  <h2 className="mt-2 font-display text-2xl text-stone-950">
                    Welcome back
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-stone-600">
                    Use the pre-provisioned Supabase account prepared for your private alpha session.
                  </p>
                </div>

                <label className="block space-y-2">
                  <span className="text-sm text-stone-600">Email</span>
                  <input
                    name="email"
                    type="email"
                    required
                    className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                  />
                </label>

                <label className="block space-y-2">
                  <span className="text-sm text-stone-600">Password</span>
                  <input
                    name="password"
                    type="password"
                    required
                    minLength={8}
                    className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                  />
                </label>

                <FormSubmitButton
                  pendingLabel="Signing in..."
                  className="w-full rounded-full bg-stone-950 px-4 py-3 text-sm font-semibold text-white transition hover:bg-stone-800"
                >
                  Sign in
                </FormSubmitButton>
                <FormPendingState message="Checking the account and starting the authenticated app session." />
              </form>

              {allowRegistration ? (
              <form action="/login/register" method="post" className="space-y-4 rounded-[1.5rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5">
                <div>
                  <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                    Local registration
                  </p>
                  <h2 className="mt-2 font-display text-2xl text-stone-950">
                    Create account
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-stone-600">
                    Available for local development only. Production alpha testers should use operator-provisioned accounts.
                  </p>
                </div>

                <label className="block space-y-2">
                  <span className="text-sm text-stone-600">Name</span>
                  <input
                    name="name"
                    type="text"
                    required
                    className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                  />
                </label>

                <label className="block space-y-2">
                  <span className="text-sm text-stone-600">Email</span>
                  <input
                    name="email"
                    type="email"
                    required
                    className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                  />
                </label>

                <label className="block space-y-2">
                  <span className="text-sm text-stone-600">Password</span>
                  <input
                    name="password"
                    type="password"
                    required
                    minLength={8}
                    className="w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 outline-none transition focus:border-stone-950"
                  />
                </label>

                <FormSubmitButton
                  pendingLabel="Creating account..."
                  className="w-full rounded-full bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[var(--accent-deep)]"
                >
                  Create account
                </FormSubmitButton>
                <FormPendingState message="Creating the account and preparing the authenticated workspace." />
              </form>
              ) : (
                <section className="rounded-[1.5rem] border border-[rgba(181,91,62,0.22)] bg-[rgba(255,245,240,0.92)] p-5">
                  <p className="font-mono text-xs uppercase tracking-[0.3em] text-stone-500">
                    Invite-only alpha
                  </p>
                  <h2 className="mt-2 font-display text-2xl text-stone-950">
                    Accounts are prepared before each session.
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-stone-600">
                    Public signup is not the alpha path. Ask the operator for the email and temporary password assigned to your session.
                  </p>
                </section>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
