export function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

export function sentenceCase(value: string) {
  return value
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function toFactsFromTextarea(value: string) {
  return value
    .split("\n")
    .map((line) => line.trim().replace(/^- /, ""))
    .filter(Boolean);
}

export function formatDateTime(date: Date | string | null | undefined) {
  if (!date) {
    return "Not available";
  }

  const resolved = typeof date === "string" ? new Date(date) : date;

  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(resolved);
}

export function buildNoticeHref(
  pathname: string,
  message: string,
  kind: "success" | "error" = "success",
  options: {
    actionHref?: string;
    actionLabel?: string;
    context?: string;
    section?: string;
  } = {},
) {
  const url = new URL(pathname, "https://uclone.local");

  url.searchParams.set("notice", message);
  url.searchParams.set("noticeType", kind);

  if (options.actionHref) {
    url.searchParams.set("noticeActionHref", options.actionHref);
  }

  if (options.actionLabel) {
    url.searchParams.set("noticeActionLabel", options.actionLabel);
  }

  if (options.context) {
    url.searchParams.set("noticeContext", options.context);
  }

  if (options.section) {
    url.searchParams.set("noticeSection", options.section);
  }

  return `${url.pathname}${url.search}${url.hash}`;
}

export function takeSnippet(value: string, limit = 220) {
  const cleaned = value.replace(/\s+/g, " ").trim();

  if (cleaned.length <= limit) {
    return cleaned;
  }

  return `${cleaned.slice(0, limit - 1).trim()}…`;
}

export function unique<T>(values: T[]) {
  return [...new Set(values)];
}
