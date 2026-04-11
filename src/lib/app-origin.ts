type AppOriginEnv = {
  NODE_ENV?: string;
  RENDER_EXTERNAL_URL?: string;
  APP_URL?: string;
  PUBLIC_APP_URL?: string;
};

type RequestLike = {
  headers: Headers;
  url: string;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1"]);
const PLACEHOLDER_HOSTS = new Set([
  "your-app.onrender.com",
  "your-alpha-app.example.com",
  "your-real-deployed-alpha-url",
]);

function firstHeaderValue(value: string | null) {
  return value?.split(",")[0]?.trim().replace(/^"|"$/g, "") ?? null;
}

function forwardedHeaderValue(headers: Headers, key: "host" | "proto") {
  const forwarded = headers.get("forwarded");

  if (!forwarded) {
    return null;
  }

  const firstForwarded = forwarded.split(",")[0] ?? "";
  for (const part of firstForwarded.split(";")) {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (rawName?.toLowerCase() === key) {
      return rawValue.join("=").trim().replace(/^"|"$/g, "") || null;
    }
  }

  return null;
}

function normalizeProto(value: string | null) {
  const proto = firstHeaderValue(value)?.replace(/:$/, "").toLowerCase();
  return proto === "http" || proto === "https" ? proto : null;
}

function normalizeHost(value: string | null) {
  const host = firstHeaderValue(value);

  if (!host || /[\s/@\\?#]/.test(host)) {
    return null;
  }

  return host;
}

function originFromUrl(value: string | undefined) {
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol)) {
      return null;
    }

    return url.origin;
  } catch {
    return null;
  }
}

function originFromForwardedHeaders(request: RequestLike, env: AppOriginEnv) {
  const host =
    normalizeHost(request.headers.get("x-forwarded-host")) ??
    normalizeHost(forwardedHeaderValue(request.headers, "host"));

  if (!host) {
    return null;
  }

  const proto =
    normalizeProto(request.headers.get("x-forwarded-proto")) ??
    normalizeProto(forwardedHeaderValue(request.headers, "proto")) ??
    (env.NODE_ENV === "production"
      ? "https"
      : originFromUrl(request.url)?.split(":")[0] ?? "http");

  return originFromUrl(`${proto}://${host}`);
}

function isLocalHost(hostname: string) {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return LOCAL_HOSTS.has(normalized) || normalized.endsWith(".localhost");
}

function isPlaceholderHost(hostname: string) {
  const normalized = hostname.toLowerCase();
  return PLACEHOLDER_HOSTS.has(normalized) || normalized.endsWith(".example.com");
}

function isSafeOrigin(origin: string, env: AppOriginEnv) {
  const url = new URL(origin);
  const isProduction = env.NODE_ENV === "production";

  if (isPlaceholderHost(url.hostname)) {
    return false;
  }

  if (isProduction && isLocalHost(url.hostname)) {
    return false;
  }

  return true;
}

export function getAppOrigin(
  request: RequestLike,
  env: AppOriginEnv = process.env,
) {
  const candidates = [
    originFromForwardedHeaders(request, env),
    originFromUrl(env.RENDER_EXTERNAL_URL),
    originFromUrl(env.APP_URL),
    originFromUrl(env.PUBLIC_APP_URL),
    env.NODE_ENV === "production" ? null : originFromUrl(request.url),
  ];

  for (const origin of candidates) {
    if (origin && isSafeOrigin(origin, env)) {
      return origin;
    }
  }

  throw new Error(
    "Could not resolve a safe public app origin for redirects. Configure forwarded headers, RENDER_EXTERNAL_URL, APP_URL, or PUBLIC_APP_URL.",
  );
}

export function getAppUrl(
  request: RequestLike,
  href: string,
  env: AppOriginEnv = process.env,
) {
  if (!href.startsWith("/") || href.startsWith("//")) {
    throw new Error("App URLs must use app-relative paths.");
  }

  return new URL(href, getAppOrigin(request, env));
}
