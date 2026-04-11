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
  "pending",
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

export const OPENAI_DEFAULT_MODEL = "gpt-5.4-mini";
export const SUPABASE_UPLOAD_BUCKET = "uclone-raw-uploads";
export const LOW_CONFIDENCE_THRESHOLD = 0.65;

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

export const INPUT_METHOD_GUIDANCE = [
  {
    id: "write",
    title: "Write",
    description: "Use for fresh notes, recollections, or short facts you can type directly.",
  },
  {
    id: "paste",
    title: "Paste",
    description: "Use for copied notes, documents, or text from another trusted source.",
  },
  {
    id: "upload",
    title: "Upload",
    description: "Use for a file you want preserved as source evidence alongside extracted text.",
  },
] as const;

export const SECTION_INTAKE_GUIDANCE: Record<
  Section,
  {
    whatBelongs: string;
    prompt: string;
    examples: [string, string];
  }
> = {
  identity: {
    whatBelongs: "Stable facts, identity details, locations, roles, and biographical anchors.",
    prompt: "Add facts that would still help a reviewer understand the user months from now.",
    examples: ["Where the user lives now", "How the user describes themself"],
  },
  values: {
    whatBelongs: "Principles, non-negotiables, motivations, and boundaries.",
    prompt: "Capture statements that explain what matters most and what the user protects.",
    examples: ["What the user refuses to compromise on", "Why a principle matters"],
  },
  communication: {
    whatBelongs: "Tone preferences, feedback style, pacing, and collaboration expectations.",
    prompt: "Add examples of how the user wants to be spoken to or how they prefer to communicate.",
    examples: ["Preferred feedback style", "Tone that feels respectful or productive"],
  },
  preferences: {
    whatBelongs: "Likes, dislikes, defaults, routines, and recurring choices.",
    prompt: "Capture defaults that make day-to-day decisions easier to understand.",
    examples: ["Preferred work environment", "Food, travel, or planning defaults"],
  },
  goals: {
    whatBelongs: "Active goals, desired outcomes, milestones, and projects in motion.",
    prompt: "Add goals that are current enough for a tester to validate during review.",
    examples: ["A launch target", "A project outcome the user wants"],
  },
  people: {
    whatBelongs: "Important relationships, collaborators, and recurring social context.",
    prompt: "Describe who matters, how they relate to the user, and why they matter.",
    examples: ["Close collaborator or family member", "Relationship context worth remembering"],
  },
  "work-study": {
    whatBelongs: "Roles, responsibilities, skills, schools, and work context.",
    prompt: "Add details that explain what the user does and the context they operate in.",
    examples: ["Current role or responsibility", "Area of study or expertise"],
  },
  timeline: {
    whatBelongs: "Events, dates, transitions, durations, and milestones.",
    prompt: "Include time anchors whenever possible so the extracted memory stays testable.",
    examples: ["When something changed", "A milestone tied to a month or year"],
  },
  vault: {
    whatBelongs: "Sensitive references, private context, or material that still needs provenance.",
    prompt: "Use for source material that should stay inspectable and evidence-backed.",
    examples: ["Sensitive notes that need careful review", "Reference material worth preserving"],
  },
};
