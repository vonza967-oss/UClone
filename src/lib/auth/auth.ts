import { compare, hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";

import { getDb } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { readSession, startSession } from "@/lib/auth/session";
import { UserRegistrationSchema, UserSignInSchema } from "@/lib/schemas";

export async function registerUser(rawInput: unknown) {
  const input = UserRegistrationSchema.parse(rawInput);
  const db = await getDb();

  const existingUser = await db.query.users.findFirst({
    where: eq(users.email, input.email),
  });

  if (existingUser) {
    throw new Error("An account already exists for this email.");
  }

  const now = new Date();
  const user = {
    id: randomUUID(),
    name: input.name,
    email: input.email,
    passwordHash: await hash(input.password, 10),
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(users).values(user);
  await startSession({
    userId: user.id,
    email: user.email,
    name: user.name,
  });

  return user;
}

export async function signInUser(rawInput: unknown) {
  const input = UserSignInSchema.parse(rawInput);
  const db = await getDb();

  const user = await db.query.users.findFirst({
    where: eq(users.email, input.email),
  });

  if (!user) {
    throw new Error("No user was found for that email.");
  }

  const passwordMatches = await compare(input.password, user.passwordHash);

  if (!passwordMatches) {
    throw new Error("The email and password combination is invalid.");
  }

  await startSession({
    userId: user.id,
    email: user.email,
    name: user.name,
  });

  return user;
}

export async function getCurrentUser() {
  const session = await readSession();

  if (!session) {
    return null;
  }

  const db = await getDb();
  return db.query.users.findFirst({
    where: eq(users.id, session.userId),
  });
}

export async function requireCurrentUser() {
  const user = await getCurrentUser();

  if (!user) {
    redirect("/login");
  }

  return user;
}
