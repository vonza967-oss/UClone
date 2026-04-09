import type { Section } from "@/lib/constants";
import {
  ExtractionOutputSchema,
  type ExtractionOutput,
} from "@/lib/schemas";
import { takeSnippet } from "@/lib/utils";

type ExtractionEntry = {
  id: string;
  title: string;
  contentText: string;
};

function inferKind(text: string) {
  const normalized = text.toLowerCase();

  if (/\b(goal|want to|plan to|aim to|hope to)\b/.test(normalized)) {
    return "goal" as const;
  }

  if (/\bprefer|like|love|enjoy|favorite\b/.test(normalized)) {
    return "preference" as const;
  }

  if (/\bvalue|matters|principle|belief|honesty|fairness\b/.test(normalized)) {
    return "value" as const;
  }

  if (/\bboundary|won't|will not|need space|do not want\b/.test(normalized)) {
    return "boundary" as const;
  }

  if (/\bhabit|usually|every day|often|routine\b/.test(normalized)) {
    return "habit" as const;
  }

  if (/\bproject|building|launch|ship|work on\b/.test(normalized)) {
    return "project" as const;
  }

  if (/\bfriend|partner|manager|teammate|mother|father|sister|brother\b/.test(normalized)) {
    return "person" as const;
  }

  if (/\brelationship|close to|works with|reports to\b/.test(normalized)) {
    return "relationship" as const;
  }

  if (/\buncertain|maybe|not sure|probably|might\b/.test(normalized)) {
    return "uncertainty" as const;
  }

  return "fact" as const;
}

function splitStatements(entries: ExtractionEntry[]) {
  const seen = new Set<string>();

  return entries.flatMap((entry) =>
    entry.contentText
      .split(/\n|\.\s+/)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 12)
      .flatMap((statement) => {
        const key = `${entry.id}:${statement.toLowerCase()}`;

        if (seen.has(key)) {
          return [];
        }

        seen.add(key);
        return [{ entry, statement }];
      }),
  );
}

function deriveLabel(section: Section, statement: string, title: string) {
  const compact = statement.replace(/\s+/g, " ").trim();

  if (compact.length <= 60) {
    return compact;
  }

  if (title.trim().length > 0) {
    return title.trim();
  }

  return `${section} memory`;
}

export async function extractCandidatesWithMock(input: {
  section: Section;
  entries: ExtractionEntry[];
}): Promise<ExtractionOutput> {
  const statements = splitStatements(input.entries);

  if (statements.length === 0) {
    return {
      section: input.section,
      candidates: [],
    };
  }

  const candidates = statements.slice(0, 6).map(({ entry, statement }) => ({
    kind: inferKind(statement),
    label: deriveLabel(input.section, statement, entry.title),
    value: statement,
    confidence: /\bmaybe|probably|might|not sure\b/i.test(statement) ? 0.46 : 0.74,
    source_entry_id: entry.id,
    source_excerpt: takeSnippet(statement, 220),
    needs_user_confirmation: /\bmaybe|probably|might|not sure\b/i.test(statement),
  }));

  return ExtractionOutputSchema.parse({
    section: input.section,
    candidates,
  });
}
