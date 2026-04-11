export const DEMO_USER = {
  email: "demo@uclone.local",
  password: "uclone-demo-password",
  name: "UClone Demo",
} as const;

export const DEMO_REVIEW_LABELS = {
  mergeCandidate: "Role scope from uploaded brief",
  openQuestionCandidate: "Private demo timing",
} as const;

export const DEMO_WALKTHROUGH_STEPS = [
  {
    id: "step-1",
    title: "Sign in to the local demo account",
    body: "Use the Demo login on /login to open the pre-seeded workspace in development.",
    href: "/login",
    cta: "Open login",
  },
  {
    id: "step-2",
    title: "Seed the current dev account",
    body: "From Overview, click Seed current dev account to load the exact demo state used by the walkthrough.",
    href: "/app",
    cta: "Open overview",
  },
  {
    id: "step-3",
    title: "Inspect the source material",
    body: "Open Entries to see one typed raw entry and one uploaded brief already attached to the work-study section.",
    href: "/app/entries",
    cta: "Open entries",
  },
  {
    id: "step-4",
    title: "Merge and approve on Review",
    body: `Open Review, merge "${DEMO_REVIEW_LABELS.mergeCandidate}" into the suggested approved memory, then approve "${DEMO_REVIEW_LABELS.openQuestionCandidate}".`,
    href: "/app/review",
    cta: "Open review",
  },
  {
    id: "step-5",
    title: "Confirm the profile output",
    body: "Open Profile and confirm that the open-questions area stays separate from the confirmed profile cards.",
    href: "/app/profile",
    cta: "Open profile",
  },
] as const;
