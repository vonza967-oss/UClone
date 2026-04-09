import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { z } from "zod";

const COOKIE_NAME = "uclone_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

const SessionPayloadSchema = z.object({
  userId: z.string().uuid(),
  email: z.email(),
  name: z.string().nullable(),
});

function getSessionSecret() {
  return new TextEncoder().encode(
    process.env.SESSION_SECRET ?? "uclone-core-local-dev-secret",
  );
}

export async function createSessionToken(payload: z.infer<typeof SessionPayloadSchema>) {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(getSessionSecret());
}

export async function readSession() {
  const token = (await cookies()).get(COOKIE_NAME)?.value;

  if (!token) {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, getSessionSecret());
    return SessionPayloadSchema.parse(payload);
  } catch {
    return null;
  }
}

export async function startSession(payload: z.infer<typeof SessionPayloadSchema>) {
  const token = await createSessionToken(payload);
  const cookieStore = await cookies();

  cookieStore.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSession() {
  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}
