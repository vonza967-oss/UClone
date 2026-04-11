import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { createClient } from "@supabase/supabase-js";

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
    const env = loadDotEnv(envSource);
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !anonKey || !serviceRoleKey) {
      results.push(
        createResult(
          ".env.local contains Supabase credentials",
          false,
          "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY are required",
        ),
      );
    } else {
      const admin = createClient(url, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
      const anon = createClient(url, anonKey, {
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
            const userClient = createClient(url, anonKey, {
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
          }
        } finally {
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
