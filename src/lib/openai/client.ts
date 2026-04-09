import OpenAI from "openai";

import {
  OPENAI_HELPER_MODEL,
  OPENAI_PRIMARY_MODEL,
} from "@/lib/constants";

let client: OpenAI | null = null;

export function getOpenAIClient() {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured.");
  }

  client ??= new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  return client;
}

export function getPrimaryModel() {
  return process.env.OPENAI_PRIMARY_MODEL ?? OPENAI_PRIMARY_MODEL;
}

export function getHelperModel() {
  return process.env.OPENAI_HELPER_MODEL ?? OPENAI_HELPER_MODEL;
}
