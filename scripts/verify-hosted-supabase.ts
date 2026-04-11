import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import {
  createClient,
  type SupabaseClient as SupabaseClientType,
} from "@supabase/supabase-js";

const REQUIRED_TABLES = [
  "users",
  "uploaded_files",
  "raw_entries",
  "extraction_jobs",
  "memory_candidates",
  "approved_memories",
  "embedding_jobs",
  "profile_snapshots",
] as const;

const REQUIRED_RPCS = [
  "uclone_request_user_id",
  "uclone_to_facts_json",
  "uclone_distinct_jsonb_array",
  "uclone_approve_candidate",
  "uclone_merge_candidate_into_memory",
  "uclone_create_profile_snapshot",
] as const;

const REQUIRED_PUBLIC_POLICIES = [
  "users_self_access",
  "uploaded_files_self_access",
  "raw_entries_self_access",
  "extraction_jobs_self_access",
  "memory_candidates_self_access",
  "approved_memories_self_access",
  "embedding_jobs_self_access",
  "profile_snapshots_self_access",
] as const;

const REQUIRED_STORAGE_POLICIES = [
  "storage_objects_select_own",
  "storage_objects_insert_own",
  "storage_objects_update_own",
  "storage_objects_delete_own",
] as const;

const REQUIRED_BUCKET = "uclone-raw-uploads";
const RECONCILIATION_SQL = path.join(process.cwd(), "docs", "hosted-supabase-bootstrap.sql");
const RECONCILIATION_DOC = path.join(process.cwd(), "docs", "hosted-supabase-reconciliation.md");
const LOCAL_ENV = path.join(process.cwd(), ".env.local");

type CheckResult = {
  label: string;
  ok: boolean;
  detail: string;
};

type LooseTable = {
  Row: Record<string, unknown>;
  Insert: Record<string, unknown>;
  Update: Record<string, unknown>;
  Relationships: [];
};

type LooseDatabase = {
  public: {
    Tables: Record<string, LooseTable>;
    Views: Record<string, never>;
    Functions: Record<
      string,
      {
        Args: Record<string, unknown>;
        Returns: unknown;
      }
    >;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

type SupabaseClient = SupabaseClientType<LooseDatabase, "public", "public">;

type SeededIsolationRows = {
  storagePath: string;
  tableRows: Array<{
    table: string;
    id: string;
    update: Record<string, unknown>;
  }>;
  approveCandidateId: string;
  mergeCandidateId: string;
  mergeTargetMemoryId: string;
};

function loadDotEnv(source: string) {
  const env: Record<string, string> = {};

  for (const line of source.split(/\r?\n/)) {
    if (!line || /^\s*#/.test(line) || !line.includes("=")) {
      continue;
    }

    const separatorIndex = line.indexOf("=");
    env[line.slice(0, separatorIndex).trim()] = line.slice(separatorIndex + 1).trim();
  }

  return env;
}

async function readRequiredFile(filePath: string) {
  return readFile(filePath, "utf8");
}

function createResult(label: string, ok: boolean, detail: string): CheckResult {
  return { label, ok, detail };
}

function logResult(result: CheckResult) {
  const prefix = result.ok ? "PASS" : "FAIL";
  console.log(`${prefix} ${result.label}: ${result.detail}`);
}

function isMissingFunctionError(error: { code?: string; message: string } | null) {
  return Boolean(
    error &&
      (error.code === "PGRST202" ||
        error.message.includes("schema cache") ||
        error.message.includes("Could not find the function")),
  );
}

function formatClientError(error: { code?: string; message: string } | null | undefined) {
  return error ? `${error.code ?? "unknown"} ${error.message}` : "no client error";
}

function countReturnedRows(data: unknown) {
  if (Array.isArray(data)) {
    return data.length;
  }

  return data ? 1 : 0;
}

function isHttpUrl(value: string | undefined) {
  if (!value) {
    return false;
  }

  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function createAuthenticatedClient(url: string, anonKey: string, accessToken: string) {
  return createClient<LooseDatabase>(url, anonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

async function createTemporarySignedInUser(input: {
  admin: SupabaseClient;
  anon: SupabaseClient;
  url: string;
  anonKey: string;
  email: string;
  password: string;
  name: string;
}) {
  const { data: createdUser, error: createUserError } = await input.admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: { name: input.name },
  });

  if (createUserError || !createdUser.user) {
    throw new Error(createUserError?.message ?? "createUser did not return a user");
  }

  const { data: signInData, error: signInError } =
    await input.anon.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });

  if (signInError || !signInData.session) {
    throw new Error(signInError?.message ?? "signInWithPassword did not return a session");
  }

  return {
    id: createdUser.user.id,
    email: input.email,
    client: createAuthenticatedClient(
      input.url,
      input.anonKey,
      signInData.session.access_token,
    ),
  };
}

async function seedIsolationRows(input: {
  client: SupabaseClient;
  userId: string;
  email: string;
  label: string;
}) {
  const now = new Date().toISOString();
  const uploadedFileId = randomUUID();
  const rawEntryId = randomUUID();
  const extractionJobId = randomUUID();
  const approveCandidateId = randomUUID();
  const mergeCandidateId = randomUUID();
  const updateDeleteCandidateId = randomUUID();
  const mergeTargetMemoryId = randomUUID();
  const embeddingJobId = randomUUID();
  const storagePath = `${input.userId}/hosted-isolation-${Date.now()}.txt`;
  const sourceText = `${input.label} source evidence for cross-account isolation.`;

  const userUpsert = await input.client
    .from("users")
    .upsert(
      {
        id: input.userId,
        email: input.email,
        name: input.label,
        created_at: now,
        updated_at: now,
      },
      { onConflict: "id" },
    )
    .select("id")
    .single();

  if (userUpsert.error) {
    throw new Error(`Could not seed isolation user row. ${userUpsert.error.message}`);
  }

  const uploadResult = await input.client.storage
    .from(REQUIRED_BUCKET)
    .upload(storagePath, Buffer.from(sourceText), {
      contentType: "text/plain",
      upsert: false,
    });

  if (uploadResult.error) {
    throw new Error(`Could not seed isolation storage object. ${uploadResult.error.message}`);
  }

  const uploadedFileInsert = await input.client
    .from("uploaded_files")
    .insert({
      id: uploadedFileId,
      user_id: input.userId,
      section: "identity",
      bucket_name: REQUIRED_BUCKET,
      original_name: `${input.label}.txt`,
      stored_name: path.basename(storagePath),
      mime_type: "text/plain",
      byte_size: Buffer.byteLength(sourceText),
      storage_path: storagePath,
      extracted_text: sourceText,
      created_at: now,
    })
    .select("id")
    .single();

  if (uploadedFileInsert.error) {
    throw new Error(`Could not seed uploaded_files. ${uploadedFileInsert.error.message}`);
  }

  const rawEntryInsert = await input.client
    .from("raw_entries")
    .insert({
      id: rawEntryId,
      user_id: input.userId,
      section: "identity",
      input_method: "write",
      title: `${input.label} raw entry`,
      content_text: sourceText,
      content_hash: `hosted-isolation-${randomUUID()}`,
      uploaded_file_id: uploadedFileId,
      metadata: {},
      last_extracted_at: now,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (rawEntryInsert.error) {
    throw new Error(`Could not seed raw_entries. ${rawEntryInsert.error.message}`);
  }

  const extractionJobInsert = await input.client
    .from("extraction_jobs")
    .insert({
      id: extractionJobId,
      user_id: input.userId,
      section: "identity",
      status: "completed",
      model: "gpt-5.4-mini",
      source_signature: `hosted-isolation-${randomUUID()}`,
      raw_entry_ids: [rawEntryId],
      candidate_count: 3,
      retry_count: 0,
      failure_details: {},
      result_summary: {},
      completed_at: now,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (extractionJobInsert.error) {
    throw new Error(`Could not seed extraction_jobs. ${extractionJobInsert.error.message}`);
  }

  const evidence = [
    {
      rawEntryId,
      snippet: sourceText,
      rationale: "Hosted isolation fixture.",
    },
  ];
  const sourceRecordIds = [rawEntryId];
  const candidateRows = [
    {
      id: approveCandidateId,
      label: `${input.label} approve candidate`,
      value: `${input.label} approve candidate value.`,
      review_flag: "standard",
      merge_target_memory_id: null,
    },
    {
      id: mergeCandidateId,
      label: `${input.label} merge candidate`,
      value: `${input.label} merge candidate value.`,
      review_flag: "duplicate",
      merge_target_memory_id: mergeTargetMemoryId,
    },
    {
      id: updateDeleteCandidateId,
      label: `${input.label} update delete candidate`,
      value: `${input.label} update delete candidate value.`,
      review_flag: "standard",
      merge_target_memory_id: null,
    },
  ].map((candidate) => ({
    ...candidate,
    user_id: input.userId,
    extraction_job_id: extractionJobId,
    section: "identity",
    status: "pending",
    kind: "fact",
    summary: candidate.value,
    facts: [candidate.value],
    evidence,
    confidence: 0.88,
    confidence_rationale: "Hosted isolation fixture.",
    source_entry_id: rawEntryId,
    source_excerpt: sourceText,
    signal: "confirmed",
    deduplication_key: `hosted-isolation-${candidate.id}`,
    idempotency_key: `hosted-isolation-${candidate.id}`,
    contradiction_memory_ids: [],
    needs_user_confirmation: true,
    source_record_ids: sourceRecordIds,
    normalized_text: candidate.value,
    normalized_text_hash: `hosted-isolation-${candidate.id}`,
    embedding_status: "not_requested",
    similarity_suggestions: [],
    created_at: now,
    updated_at: now,
  }));

  const candidateInsert = await input.client
    .from("memory_candidates")
    .insert(candidateRows)
    .select("id");

  if (candidateInsert.error) {
    throw new Error(`Could not seed memory_candidates. ${candidateInsert.error.message}`);
  }

  const approvedMemoryInsert = await input.client
    .from("approved_memories")
    .insert({
      id: mergeTargetMemoryId,
      user_id: input.userId,
      memory_candidate_id: null,
      section: "identity",
      kind: "fact",
      label: `${input.label} approved memory`,
      value: `${input.label} approved memory value.`,
      summary: `${input.label} approved memory value.`,
      facts: [`${input.label} approved memory value.`],
      evidence,
      confidence: 0.9,
      confidence_rationale: "Hosted isolation fixture.",
      source_entry_id: rawEntryId,
      source_excerpt: sourceText,
      needs_user_confirmation: false,
      source_record_ids: sourceRecordIds,
      normalized_text: `${input.label} approved memory value.`,
      normalized_text_hash: `hosted-isolation-${mergeTargetMemoryId}`,
      embedding_status: "not_requested",
      deleted_at: null,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (approvedMemoryInsert.error) {
    throw new Error(`Could not seed approved_memories. ${approvedMemoryInsert.error.message}`);
  }

  const embeddingJobInsert = await input.client
    .from("embedding_jobs")
    .insert({
      id: embeddingJobId,
      user_id: input.userId,
      record_type: "approved_memory",
      record_id: mergeTargetMemoryId,
      section: "identity",
      status: "pending",
      model: "text-embedding-3-small",
      normalized_text: `${input.label} approved memory value.`,
      normalized_text_hash: `hosted-isolation-${embeddingJobId}`,
      retry_count: 0,
      created_at: now,
      updated_at: now,
    })
    .select("id")
    .single();

  if (embeddingJobInsert.error) {
    throw new Error(`Could not seed embedding_jobs. ${embeddingJobInsert.error.message}`);
  }

  const snapshotResult = await input.client.rpc("uclone_create_profile_snapshot", {
    p_snapshot_id: randomUUID(),
    p_source_signature: `hosted-isolation-${randomUUID()}`,
    p_snapshot: {
      headline: `${input.label} profile snapshot`,
    },
    p_generated_from_memory_ids: [mergeTargetMemoryId],
  });

  if (snapshotResult.error || !snapshotResult.data) {
    throw new Error(
      `Could not seed profile snapshot. ${snapshotResult.error?.message ?? "No snapshot returned"}`,
    );
  }

  const snapshotId = String((snapshotResult.data as { id: string }).id);

  return {
    storagePath,
    tableRows: [
      {
        table: "users",
        id: input.userId,
        update: { name: `${input.label} cross-account mutation` },
      },
      {
        table: "uploaded_files",
        id: uploadedFileId,
        update: { original_name: "cross-account-mutation.txt" },
      },
      {
        table: "raw_entries",
        id: rawEntryId,
        update: { title: `${input.label} cross-account mutation`, updated_at: now },
      },
      {
        table: "extraction_jobs",
        id: extractionJobId,
        update: { retry_count: 1, updated_at: now },
      },
      {
        table: "memory_candidates",
        id: updateDeleteCandidateId,
        update: { label: `${input.label} cross-account mutation`, updated_at: now },
      },
      {
        table: "approved_memories",
        id: mergeTargetMemoryId,
        update: { label: `${input.label} cross-account mutation`, updated_at: now },
      },
      {
        table: "embedding_jobs",
        id: embeddingJobId,
        update: { retry_count: 1, updated_at: now },
      },
      {
        table: "profile_snapshots",
        id: snapshotId,
        update: { is_latest: false },
      },
    ],
    approveCandidateId,
    mergeCandidateId,
    mergeTargetMemoryId,
  };
}

async function appendCrossAccountDenialChecks(input: {
  results: CheckResult[];
  userAClient: SupabaseClient;
  userBRows: SeededIsolationRows;
}) {
  const deleteOrder = [
    "profile_snapshots",
    "embedding_jobs",
    "approved_memories",
    "memory_candidates",
    "extraction_jobs",
    "raw_entries",
    "uploaded_files",
    "users",
  ];
  const rowsForDelete = [...input.userBRows.tableRows].sort(
    (left, right) => deleteOrder.indexOf(left.table) - deleteOrder.indexOf(right.table),
  );

  for (const row of input.userBRows.tableRows) {
    const selectResult = await input.userAClient
      .from(row.table)
      .select("id")
      .eq("id", row.id);

    input.results.push(
      createResult(
        `cross-account select denied for ${row.table}`,
        Boolean(selectResult.error) || countReturnedRows(selectResult.data) === 0,
        selectResult.error
          ? `denied with ${formatClientError(selectResult.error)}`
          : countReturnedRows(selectResult.data) === 0
            ? "returned no rows"
            : "returned another user's row",
      ),
    );
  }

  const downloadResult = await input.userAClient.storage
    .from(REQUIRED_BUCKET)
    .download(input.userBRows.storagePath);
  input.results.push(
    createResult(
      "cross-account storage download denied",
      Boolean(downloadResult.error) || !downloadResult.data,
      downloadResult.error ? downloadResult.error.message : "download returned data",
    ),
  );

  const overwriteResult = await input.userAClient.storage
    .from(REQUIRED_BUCKET)
    .upload(input.userBRows.storagePath, Buffer.from("cross-account overwrite"), {
      contentType: "text/plain",
      upsert: true,
    });
  input.results.push(
    createResult(
      "cross-account storage overwrite denied",
      Boolean(overwriteResult.error),
      overwriteResult.error ? overwriteResult.error.message : "overwrite unexpectedly succeeded",
    ),
  );

  const removeResult = await input.userAClient.storage
    .from(REQUIRED_BUCKET)
    .remove([input.userBRows.storagePath]);
  input.results.push(
    createResult(
      "cross-account storage delete denied",
      Boolean(removeResult.error) || countReturnedRows(removeResult.data) === 0,
      removeResult.error
        ? removeResult.error.message
        : countReturnedRows(removeResult.data) === 0
          ? "returned no deleted objects"
          : "deleted another user's object",
    ),
  );

  const approveResult = await input.userAClient.rpc("uclone_approve_candidate", {
    p_candidate_id: input.userBRows.approveCandidateId,
    p_memory_id: randomUUID(),
    p_kind: "fact",
    p_label: "Cross-account approval attempt",
    p_value: "Cross-account approval attempt.",
    p_confidence: 0.9,
  });
  input.results.push(
    createResult(
      "cross-account approve RPC denied",
      Boolean(approveResult.error),
      approveResult.error ? approveResult.error.message : "approved another user's candidate",
    ),
  );

  const mergeResult = await input.userAClient.rpc("uclone_merge_candidate_into_memory", {
    p_candidate_id: input.userBRows.mergeCandidateId,
    p_target_memory_id: input.userBRows.mergeTargetMemoryId,
    p_kind: "fact",
    p_label: "Cross-account merge attempt",
    p_value: "Cross-account merge attempt.",
    p_confidence: 0.9,
  });
  input.results.push(
    createResult(
      "cross-account merge RPC denied",
      Boolean(mergeResult.error),
      mergeResult.error ? mergeResult.error.message : "merged another user's candidate",
    ),
  );

  for (const row of input.userBRows.tableRows) {
    const updateResult = await input.userAClient
      .from(row.table)
      .update(row.update)
      .eq("id", row.id)
      .select("id");

    input.results.push(
      createResult(
        `cross-account update denied for ${row.table}`,
        Boolean(updateResult.error) || countReturnedRows(updateResult.data) === 0,
        updateResult.error
          ? `denied with ${formatClientError(updateResult.error)}`
          : countReturnedRows(updateResult.data) === 0
            ? "updated no rows"
            : "updated another user's row",
      ),
    );
  }

  for (const row of rowsForDelete) {
    const deleteResult = await input.userAClient
      .from(row.table)
      .delete()
      .eq("id", row.id)
      .select("id");

    input.results.push(
      createResult(
        `cross-account delete denied for ${row.table}`,
        Boolean(deleteResult.error) || countReturnedRows(deleteResult.data) === 0,
        deleteResult.error
          ? `denied with ${formatClientError(deleteResult.error)}`
          : countReturnedRows(deleteResult.data) === 0
            ? "deleted no rows"
            : "deleted another user's row",
      ),
    );
  }
}

async function main() {
  const results: CheckResult[] = [];
  const sql = await readRequiredFile(RECONCILIATION_SQL);
  const doc = await readRequiredFile(RECONCILIATION_DOC);

  for (const table of REQUIRED_TABLES) {
    results.push(
      createResult(
        `docs/sql includes table ${table}`,
        sql.includes(`public.${table}`) && doc.includes(`\`${table}\``),
        sql.includes(`public.${table}`) && doc.includes(`\`${table}\``)
          ? "present in reconciliation artifacts"
          : "missing from reconciliation artifacts",
      ),
    );
  }

  for (const rpc of REQUIRED_RPCS) {
    results.push(
      createResult(
        `docs/sql includes function ${rpc}`,
        sql.includes(`function public.${rpc}`) && doc.includes(`\`${rpc}\``),
        sql.includes(`function public.${rpc}`) && doc.includes(`\`${rpc}\``)
          ? "present in reconciliation artifacts"
          : "missing from reconciliation artifacts",
      ),
    );
  }

  for (const policy of REQUIRED_PUBLIC_POLICIES) {
    results.push(
      createResult(
        `docs/sql includes public policy ${policy}`,
        sql.includes(policy),
        sql.includes(policy) ? "present" : "missing",
      ),
    );
  }

  for (const policy of REQUIRED_STORAGE_POLICIES) {
    results.push(
      createResult(
        `docs/sql includes storage policy ${policy}`,
        sql.includes(policy),
        sql.includes(policy) ? "present" : "missing",
      ),
    );
  }

  results.push(
    createResult(
      `docs/sql includes storage bucket ${REQUIRED_BUCKET}`,
      sql.includes(REQUIRED_BUCKET) && doc.includes(`\`${REQUIRED_BUCKET}\``),
      sql.includes(REQUIRED_BUCKET) && doc.includes(`\`${REQUIRED_BUCKET}\``)
        ? "present in reconciliation artifacts"
        : "missing from reconciliation artifacts",
    ),
  );

  const envSource = await readRequiredFile(LOCAL_ENV).catch(() => null);

  if (!envSource) {
    results.push(
      createResult(
        ".env.local present for live verification",
        false,
        "missing .env.local; live Supabase verification skipped",
      ),
    );
  } else {
    const env = {
      ...process.env,
      ...loadDotEnv(envSource),
    };
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;
    const cronSecret = env.CRON_SECRET;
    const feedbackUrl = env.NEXT_PUBLIC_ALPHA_FEEDBACK_URL;

    results.push(
      createResult(
        "alpha feedback URL configured",
        isHttpUrl(feedbackUrl),
        isHttpUrl(feedbackUrl)
          ? "NEXT_PUBLIC_ALPHA_FEEDBACK_URL is set to an http(s) capture URL"
          : "NEXT_PUBLIC_ALPHA_FEEDBACK_URL is required for private alpha feedback capture",
      ),
    );

    results.push(
      createResult(
        "CRON_SECRET configured for hosted worker",
        Boolean(cronSecret && cronSecret.length >= 16 && cronSecret !== "your-cron-secret"),
        cronSecret && cronSecret.length >= 16 && cronSecret !== "your-cron-secret"
          ? "CRON_SECRET is present and long enough"
          : "CRON_SECRET must be set to a non-placeholder value with at least 16 characters",
      ),
    );

    if (!url || !anonKey || !serviceRoleKey) {
      results.push(
        createResult(
          ".env.local contains Supabase credentials",
          false,
          "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY are required",
        ),
      );
    } else {
      const admin: SupabaseClient = createClient<LooseDatabase>(url, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
      const anon: SupabaseClient = createClient<LooseDatabase>(url, anonKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });

      for (const table of REQUIRED_TABLES) {
        const { error } = await admin.from(table).select("id", { head: true, count: "exact" });
        results.push(
          createResult(
            `service-role table visibility ${table}`,
            !error,
            error ? `${error.code ?? "unknown"} ${error.message}` : "reachable via service role",
          ),
        );
      }

      const { data: buckets, error: bucketError } = await admin.storage.listBuckets();
      const bucketExists = !bucketError && (buckets ?? []).some((bucket) => bucket.id === REQUIRED_BUCKET);
      results.push(
        createResult(
          `storage bucket ${REQUIRED_BUCKET} exists`,
          bucketExists,
          bucketError
            ? bucketError.message
            : bucketExists
              ? "bucket listed by service role"
              : "bucket not found",
        ),
      );

      const email = `codex-hosted-verify-${Date.now()}@example.com`;
      const password = "TempPass123456!";
      const { data: createdUser, error: createUserError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { name: "Hosted Verify Probe" },
      });

      if (createUserError || !createdUser.user) {
        results.push(
          createResult(
            "temporary auth user creation",
            false,
            createUserError?.message ?? "createUser did not return a user",
          ),
        );
      } else {
        const tempUserId = createdUser.user.id;
        let uploadedPath: string | null = null;
        let isolationUserBId: string | null = null;
        let isolationStoragePath: string | null = null;

        try {
          const { data: signInData, error: signInError } = await anon.auth.signInWithPassword({
            email,
            password,
          });

          if (signInError || !signInData.session) {
            results.push(
              createResult(
                "temporary auth user sign-in",
                false,
                signInError?.message ?? "signInWithPassword did not return a session",
              ),
            );
          } else {
            const userClient: SupabaseClient = createClient<LooseDatabase>(url, anonKey, {
              global: {
                headers: {
                  Authorization: `Bearer ${signInData.session.access_token}`,
                },
              },
              auth: {
                autoRefreshToken: false,
                persistSession: false,
              },
            });

            const now = new Date().toISOString();
            const userUpsert = await userClient
              .from("users")
              .upsert(
                {
                  id: tempUserId,
                  email,
                  name: "Hosted Verify Probe",
                  created_at: now,
                  updated_at: now,
                },
                { onConflict: "id" },
              )
              .select("id")
              .single();

            results.push(
              createResult(
                "authenticated users upsert",
                !userUpsert.error,
                userUpsert.error
                  ? `${userUpsert.error.code ?? "unknown"} ${userUpsert.error.message}`
                  : "own user row writable",
              ),
            );

            for (const table of REQUIRED_TABLES.filter((table) => table !== "users")) {
              const { error } = await userClient
                .from(table)
                .select("id", { head: true, count: "exact" })
                .eq("user_id", tempUserId);

              results.push(
                createResult(
                  `authenticated select on ${table}`,
                  !error,
                  error ? `${error.code ?? "unknown"} ${error.message}` : "reachable via authenticated session",
                ),
              );
            }

            uploadedPath = `${tempUserId}/verification-${Date.now()}.txt`;
            const uploadResult = await userClient.storage
              .from(REQUIRED_BUCKET)
              .upload(uploadedPath, Buffer.from("hosted verification"), {
                contentType: "text/plain",
                upsert: false,
              });

            results.push(
              createResult(
                "authenticated storage upload to own prefix",
                !uploadResult.error,
                uploadResult.error ? uploadResult.error.message : `uploaded ${uploadedPath}`,
              ),
            );

            if (!uploadResult.error) {
              const uploadedFileInsert = await userClient
                .from("uploaded_files")
                .insert({
                  id: randomUUID(),
                  user_id: tempUserId,
                  section: "identity",
                  bucket_name: REQUIRED_BUCKET,
                  original_name: "verification.txt",
                  stored_name: path.basename(uploadedPath),
                  mime_type: "text/plain",
                  byte_size: Buffer.byteLength("hosted verification"),
                  storage_path: uploadedPath,
                  extracted_text: "hosted verification",
                  created_at: new Date().toISOString(),
                })
                .select("id")
                .single();

              results.push(
                createResult(
                  "authenticated uploaded_files insert",
                  !uploadedFileInsert.error,
                  uploadedFileInsert.error
                    ? `${uploadedFileInsert.error.code ?? "unknown"} ${uploadedFileInsert.error.message}`
                    : "metadata row writable",
                ),
              );
            }

            const rawEntryId = randomUUID();
            const rawEntryInsert = await userClient
              .from("raw_entries")
              .insert({
                id: rawEntryId,
                user_id: tempUserId,
                section: "identity",
                input_method: "write",
                title: "Hosted verification entry",
                content_text: "I like careful rollouts.",
                content_hash: `verify-${Date.now()}`,
                metadata: {},
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .select("id")
              .single();

            results.push(
              createResult(
                "authenticated raw_entries insert",
                !rawEntryInsert.error,
                rawEntryInsert.error
                  ? `${rawEntryInsert.error.code ?? "unknown"} ${rawEntryInsert.error.message}`
                  : "raw entry writable",
              ),
            );

            const extractionJobInsert = await userClient
              .from("extraction_jobs")
              .insert({
                id: randomUUID(),
                user_id: tempUserId,
                section: "identity",
                status: "pending",
                model: "gpt-5.4-mini",
                source_signature: `verify-signature-${Date.now()}`,
                raw_entry_ids: rawEntryInsert.error ? [] : [rawEntryId],
                candidate_count: 0,
                retry_count: 0,
                failure_details: {},
                result_summary: {},
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              })
              .select("id")
              .single();

            results.push(
              createResult(
                "authenticated extraction_jobs insert",
                !extractionJobInsert.error,
                extractionJobInsert.error
                  ? `${extractionJobInsert.error.code ?? "unknown"} ${extractionJobInsert.error.message}`
                  : "extraction job writable",
              ),
            );

            const requestUserIdResult = await userClient.rpc("uclone_request_user_id");
            results.push(
              createResult(
                "authenticated RPC uclone_request_user_id returns signed-in user",
                !requestUserIdResult.error && requestUserIdResult.data === tempUserId,
                requestUserIdResult.error
                  ? `${requestUserIdResult.error.code ?? "unknown"} ${requestUserIdResult.error.message}`
                  : requestUserIdResult.data === tempUserId
                    ? "rpc returned the current user id"
                    : `rpc returned ${String(requestUserIdResult.data)}`,
              ),
            );

            const approveResult = await userClient.rpc("uclone_approve_candidate", {
              p_candidate_id: randomUUID(),
              p_memory_id: randomUUID(),
              p_kind: "fact",
              p_label: "Hosted verification",
              p_value: "I like careful rollouts.",
              p_confidence: 0.9,
            });
            results.push(
              createResult(
                "authenticated RPC uclone_approve_candidate reachable",
                !isMissingFunctionError(approveResult.error),
                approveResult.error
                  ? `${approveResult.error.code ?? "unknown"} ${approveResult.error.message}`
                  : "call succeeded",
              ),
            );

            const mergeResult = await userClient.rpc("uclone_merge_candidate_into_memory", {
              p_candidate_id: randomUUID(),
              p_target_memory_id: randomUUID(),
              p_kind: "fact",
              p_label: "Hosted verification",
              p_value: "I like careful rollouts.",
              p_confidence: 0.9,
            });
            results.push(
              createResult(
                "authenticated RPC uclone_merge_candidate_into_memory reachable",
                !isMissingFunctionError(mergeResult.error),
                mergeResult.error
                  ? `${mergeResult.error.code ?? "unknown"} ${mergeResult.error.message}`
                  : "call succeeded",
              ),
            );

            const snapshotResult = await userClient.rpc("uclone_create_profile_snapshot", {
              p_snapshot_id: randomUUID(),
              p_source_signature: `verify-profile-${Date.now()}`,
              p_snapshot: {
                summary: "Hosted verification snapshot",
              },
              p_generated_from_memory_ids: [],
            });
            results.push(
              createResult(
                "authenticated RPC uclone_create_profile_snapshot succeeds",
                !snapshotResult.error,
                snapshotResult.error
                  ? `${snapshotResult.error.code ?? "unknown"} ${snapshotResult.error.message}`
                  : "profile snapshot RPC succeeded",
              ),
            );

            try {
              const userB = await createTemporarySignedInUser({
                admin,
                anon,
                url,
                anonKey,
                email: `codex-hosted-verify-b-${Date.now()}@example.com`,
                password,
                name: "Hosted Verify Probe B",
              });
              isolationUserBId = userB.id;
              results.push(
                createResult(
                  "temporary second auth user creation",
                  true,
                  "created and signed in second probe user",
                ),
              );

              const userBRows = await seedIsolationRows({
                client: userB.client,
                userId: userB.id,
                email: userB.email,
                label: "Hosted Verify Probe B",
              });
              isolationStoragePath = userBRows.storagePath;
              results.push(
                createResult(
                  "two-user isolation fixture seeded",
                  true,
                  "created rows, storage object, and RPC-owned snapshot for User B",
                ),
              );

              await appendCrossAccountDenialChecks({
                results,
                userAClient: userClient,
                userBRows,
              });
            } catch (isolationError) {
              results.push(
                createResult(
                  "two-user cross-account isolation verification",
                  false,
                  isolationError instanceof Error
                    ? isolationError.message
                    : String(isolationError),
                ),
              );
            }
          }
        } finally {
          if (isolationStoragePath) {
            await admin.storage.from(REQUIRED_BUCKET).remove([isolationStoragePath]).catch(() => undefined);
          }

          if (isolationUserBId) {
            await admin.auth.admin.deleteUser(isolationUserBId).catch(() => undefined);
          }

          if (uploadedPath) {
            await admin.storage.from(REQUIRED_BUCKET).remove([uploadedPath]).catch(() => undefined);
          }

          await admin.auth.admin.deleteUser(tempUserId).catch(() => undefined);
        }
      }
    }
  }

  console.log(`Hosted Supabase verification for ${new Date().toISOString()}`);
  for (const result of results) {
    logResult(result);
  }

  const failures = results.filter((result) => !result.ok);

  if (failures.length > 0) {
    console.error(`\nVerification failed with ${failures.length} failing check(s).`);
    process.exit(1);
  }

  console.log("\nVerification passed.");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
