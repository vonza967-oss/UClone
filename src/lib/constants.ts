export const APP_NAME = "UClone Core";

export const SECTION_OPTIONS = [
  "identity",
  "values",
  "communication",
  "preferences",
  "goals",
  "people",
  "work-study",
  "timeline",
  "vault",
] as const;

export type Section = (typeof SECTION_OPTIONS)[number];

export const INPUT_METHOD_OPTIONS = ["write", "paste", "upload"] as const;
export type InputMethod = (typeof INPUT_METHOD_OPTIONS)[number];

export const EXTRACTION_STATUS_OPTIONS = [
  "queued",
  "processing",
  "completed",
  "failed",
] as const;
export type ExtractionStatus = (typeof EXTRACTION_STATUS_OPTIONS)[number];

export const CANDIDATE_STATUS_OPTIONS = [
  "pending",
  "approved",
  "rejected",
] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUS_OPTIONS)[number];

export const EXTRACTION_KIND_OPTIONS = [
  "fact",
  "preference",
  "goal",
  "person",
  "relationship",
  "project",
  "event",
  "habit",
  "value",
  "boundary",
  "tone_pattern",
  "uncertainty",
] as const;
export type ExtractionKind = (typeof EXTRACTION_KIND_OPTIONS)[number];

export const OPENAI_PRIMARY_MODEL = "gpt-5.4";
export const OPENAI_HELPER_MODEL = "gpt-5.4-mini";

export const NAV_ITEMS = [
  { href: "/app", label: "Overview" },
  { href: "/app/entries", label: "Entries" },
  { href: "/app/review", label: "Review" },
  { href: "/app/profile", label: "Profile" },
] as const;

export const SECTION_DESCRIPTIONS: Record<Section, string> = {
  identity: "Who the user is, how they identify, and core biographical anchors.",
  values: "Beliefs, principles, and what matters most to the user.",
  communication: "Preferred tone, clarity, cadence, and interaction style.",
  preferences: "Likes, dislikes, defaults, and quality-of-life choices.",
  goals: "Current ambitions, desired outcomes, and milestones.",
  people: "Important relationships, social context, and recurring collaborators.",
  "work-study": "Roles, schools, skills, responsibilities, and expertise.",
  timeline: "Important events, dates, periods, and turning points.",
  vault: "Sensitive or reference material the user wants preserved carefully.",
};
