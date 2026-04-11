import "server-only";

import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { ZodType } from "zod";

import { OPENAI_DEFAULT_MODEL } from "@/lib/constants";
import { OPENAI_EMBEDDING_MODEL } from "@/lib/embeddings/types";
import { getServerEnv, hasConfiguredOpenAIKey } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logServerError, logServerInfo } from "@/lib/observability";

let client: OpenAI | null = null;

function getOpenAIClient() {
  const env = getServerEnv();

  client ??= new OpenAI({
    apiKey: env.OPENAI_API_KEY,
  });

  return client;
}

export function getOpenAIModel() {
  return getServerEnv().OPENAI_MODEL ?? OPENAI_DEFAULT_MODEL;
}

export function canUseOpenAIResponses() {
  if (process.env.VITEST) {
    return false;
  }

  return hasConfiguredOpenAIKey();
}

export function canUseOpenAIEmbeddings() {
  if (process.env.VITEST) {
    return false;
  }

  return hasConfiguredOpenAIKey();
}

export async function parseStructuredResponse<T>({
  model = getOpenAIModel(),
  schema,
  schemaName,
  input,
}: {
  model?: string;
  schema: ZodType<T>;
  schemaName: string;
  input: Parameters<OpenAI["responses"]["parse"]>[0]["input"];
}) {
  logServerInfo("openai.responses.request", {
    model,
    schema_name: schemaName,
    input_item_count: Array.isArray(input) ? input.length : 1,
  });

  let response: Awaited<ReturnType<OpenAI["responses"]["parse"]>>;

  try {
    response = await getOpenAIClient().responses.parse({
      model,
      input,
      store: false,
      text: {
        format: zodTextFormat(schema, schemaName),
      },
    });
  } catch (error) {
    const requestId =
      error && typeof error === "object" && "request_id" in error
        ? error.request_id
        : null;
    const errorMessage = error instanceof Error ? error.message : null;
    const errorStatus =
      error && typeof error === "object" && "status" in error
        ? error.status
        : null;

    logServerError("openai.responses.failed", {
      error_code: "openai_request_failed",
      model,
      schema_name: schemaName,
      request_id: typeof requestId === "string" ? requestId : null,
      error_message: errorMessage,
      status: typeof errorStatus === "number" ? errorStatus : null,
    });

    throw new AppError("openai_request_failed", undefined, {
      cause: error,
      metadata: {
        requestId: typeof requestId === "string" ? requestId : null,
        model,
        schemaName,
      },
    });
  }

  logServerInfo("openai.responses.response", {
    request_id: response._request_id ?? null,
    model: response.model ?? model,
    schema_name: schemaName,
    input_tokens: response.usage?.input_tokens ?? null,
    output_tokens: response.usage?.output_tokens ?? null,
    total_tokens: response.usage?.total_tokens ?? null,
  });

  try {
    return schema.parse(response.output_parsed);
  } catch (error) {
    logServerError("openai.responses.invalid", {
      error_code: "openai_response_invalid",
      request_id: response._request_id ?? null,
      model: response.model ?? model,
      schema_name: schemaName,
    });

    throw new AppError("openai_response_invalid", undefined, {
      cause: error,
      metadata: {
        requestId: response._request_id ?? null,
        model: response.model ?? model,
        schemaName,
      },
    });
  }
}

export async function createEmbeddings({
  model = OPENAI_EMBEDDING_MODEL,
  input,
  dimensions,
}: {
  model?: string;
  input: string[];
  dimensions?: number;
}) {
  logServerInfo("openai.embeddings.request", {
    model,
    input_count: input.length,
    dimensions: dimensions ?? null,
  });

  let response: Awaited<ReturnType<OpenAI["embeddings"]["create"]>>;

  try {
    response = await getOpenAIClient().embeddings.create({
      model,
      input,
      dimensions,
    });
  } catch (error) {
    const requestId =
      error && typeof error === "object" && "request_id" in error
        ? error.request_id
        : null;

    logServerError("openai.embeddings.failed", {
      error_code: "openai_request_failed",
      model,
      request_id: typeof requestId === "string" ? requestId : null,
    });

    throw new AppError("openai_request_failed", "Embedding generation couldn't finish right now.", {
      cause: error,
      metadata: {
        requestId: typeof requestId === "string" ? requestId : null,
        model,
      },
    });
  }

  logServerInfo("openai.embeddings.response", {
    request_id: response._request_id ?? null,
    model: response.model ?? model,
    input_tokens: response.usage?.prompt_tokens ?? null,
    total_embeddings: response.data.length,
  });

  return response.data.map((item) => item.embedding);
}
