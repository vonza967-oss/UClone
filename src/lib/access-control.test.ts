import { readFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { getSqlMigrations } from "@/lib/db/setup";

describe("access control migration", () => {
  it("enables RLS for every user data table and private storage bucket access", async () => {
    const migrations = await getSqlMigrations();
    const sql = migrations.map((migration) => migration.sql).join("\n");
    const hostedSql = await readFile(
      path.join(process.cwd(), "docs/hosted-supabase-bootstrap.sql"),
      "utf8",
    );

    expect(sql).toContain("alter table public.users enable row level security;");
    expect(sql).toContain("alter table public.uploaded_files enable row level security;");
    expect(sql).toContain("alter table public.raw_entries enable row level security;");
    expect(sql).toContain("alter table public.extraction_jobs enable row level security;");
    expect(sql).toContain("alter table public.memory_candidates enable row level security;");
    expect(sql).toContain("alter table public.approved_memories enable row level security;");
    expect(sql).toContain("alter table public.embedding_jobs enable row level security;");
    expect(sql).toContain("alter table public.profile_snapshots enable row level security;");
    expect(sql).toContain("create policy storage_objects_select_own");
    expect(sql).toContain("create policy storage_objects_insert_own");
    expect(sql).toContain("create policy storage_objects_update_own");
    expect(sql).toContain("create policy storage_objects_delete_own");
    expect(sql).toContain("grant usage on schema public to anon, authenticated, service_role;");
    expect(sql).toContain(
      "grant execute on function public.uclone_create_profile_snapshot(uuid, text, jsonb, jsonb)",
    );

    expect(hostedSql).toContain("create policy storage_objects_insert_own");
    expect(hostedSql).toContain("create policy storage_objects_update_own");
    expect(hostedSql).toContain("create policy storage_objects_delete_own");
    expect(hostedSql).toContain("grant execute on function public.uclone_approve_candidate");
    expect(hostedSql).toContain("grant execute on function public.uclone_create_profile_snapshot");
  });

  it("keeps user-facing runtime access on the request-scoped Supabase client", async () => {
    const [dataSource, uploadSource] = await Promise.all([
      readFile(path.join(process.cwd(), "src/lib/data-supabase.ts"), "utf8"),
      readFile(path.join(process.cwd(), "src/lib/uploads.ts"), "utf8"),
    ]);

    expect(dataSource).toContain("getSupabaseUserClientForUser");
    expect(uploadSource).toContain("getSupabaseUserClientForUser");
    expect(uploadSource).not.toContain('from "@/lib/supabase/admin"');
  });
});
