import "server-only";

import { type Section } from "@/lib/constants";
import {
  OPENAI_EMBEDDING_MODEL,
  TEXT_EMBEDDING_DIMENSIONS,
  type EmbeddingRecordType,
} from "@/lib/embeddings/types";
import { createEmbeddings, canUseOpenAIEmbeddings } from "@/lib/openai/service";
import { hashValue, normalizeComparableText } from "@/lib/memory-analysis";

const LOCAL_EMBEDDING_DIMENSIONS = TEXT_EMBEDDING_DIMENSIONS;

function hashTokenToIndex(token: string, salt: string) {
  const digest = hashValue(`${salt}:${token}`);
  return Number.parseInt(digest.slice(0, 8), 16) % LOCAL_EMBEDDING_DIMENSIONS;
}

function tokenizeEmbeddingText(value: string) {
  const tokens = normalizeComparableText(value)
    .split(" ")
    .filter((token) => token.length > 1);

  const bigrams = tokens.slice(0, -1).map((token, index) => `${token}_${tokens[index + 1]}`);
  return [...tokens, ...bigrams];
}

export function normalizeEmbeddingVector(values: number[]) {
  const magnitude = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));

  if (!Number.isFinite(magnitude) || magnitude === 0) {
    return values.map(() => 0);
  }

  return values.map((value) => value / magnitude);
}

function createLocalEmbedding(text: string) {
  const vector = new Array(LOCAL_EMBEDDING_DIMENSIONS).fill(0);
  const tokens = tokenizeEmbeddingText(text);

  for (const token of tokens) {
    vector[hashTokenToIndex(token, "token")] += 1;
  }

  const characters = normalizeComparableText(text).replace(/\s+/g, "");
  for (let index = 0; index < characters.length - 2; index += 1) {
    const trigram = characters.slice(index, index + 3);
    vector[hashTokenToIndex(trigram, "trigram")] += 0.35;
  }

  return normalizeEmbeddingVector(vector);
}

export function cosineSimilarity(left: number[], right: number[]) {
  if (left.length === 0 || right.length === 0 || left.length !== right.length) {
    return 0;
  }

  let dotProduct = 0;

  for (let index = 0; index < left.length; index += 1) {
    dotProduct += (left[index] ?? 0) * (right[index] ?? 0);
  }

  return Math.max(-1, Math.min(1, dotProduct));
}

export function buildNormalizedTextForEmbedding(input: {
  section: Section;
  kind: string;
  label: string;
  value: string;
  recordType: EmbeddingRecordType;
}) {
  return normalizeComparableText(
    [
      input.recordType.replace(/_/g, " "),
      input.section,
      input.kind,
      input.label,
      input.value,
    ].join(" "),
  );
}

export function buildNormalizedTextHash(normalizedText: string) {
  return hashValue(normalizedText);
}

export function getEmbeddingModel() {
  return canUseOpenAIEmbeddings() ? OPENAI_EMBEDDING_MODEL : "local-hash-embedding-v1";
}

export async function generateEmbeddingsForTexts(texts: string[]) {
  if (texts.length === 0) {
    return [];
  }

  if (canUseOpenAIEmbeddings()) {
    const embeddings = await createEmbeddings({
      model: OPENAI_EMBEDDING_MODEL,
      input: texts,
      dimensions: TEXT_EMBEDDING_DIMENSIONS,
    });

    return embeddings.map((embedding) => normalizeEmbeddingVector(embedding));
  }

  return texts.map((text) => createLocalEmbedding(text));
}
