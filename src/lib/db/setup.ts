const DATABASE_BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS uploaded_files (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section text NOT NULL,
  original_name text NOT NULL,
  stored_name text NOT NULL,
  mime_type text NOT NULL,
  byte_size integer NOT NULL,
  storage_path text NOT NULL,
  extracted_text text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS raw_entries (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section text NOT NULL,
  input_method text NOT NULL,
  title text NOT NULL,
  content_text text NOT NULL,
  uploaded_file_id uuid REFERENCES uploaded_files(id) ON DELETE SET NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_extracted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS extraction_jobs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  section text NOT NULL,
  status text NOT NULL,
  model text NOT NULL,
  raw_entry_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  candidate_count integer NOT NULL DEFAULT 0,
  error_message text,
  result_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memory_candidates (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  extraction_job_id uuid NOT NULL REFERENCES extraction_jobs(id) ON DELETE CASCADE,
  section text NOT NULL,
  status text NOT NULL,
  kind text NOT NULL DEFAULT 'fact',
  label text NOT NULL,
  value text NOT NULL DEFAULT '',
  summary text NOT NULL,
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence real NOT NULL,
  source_entry_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000',
  source_excerpt text NOT NULL DEFAULT '',
  needs_user_confirmation boolean NOT NULL DEFAULT true,
  source_record_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS approved_memories (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  memory_candidate_id uuid REFERENCES memory_candidates(id) ON DELETE SET NULL,
  section text NOT NULL,
  kind text NOT NULL DEFAULT 'fact',
  label text NOT NULL,
  value text NOT NULL DEFAULT '',
  summary text NOT NULL,
  facts jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  confidence real NOT NULL,
  source_entry_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000',
  source_excerpt text NOT NULL DEFAULT '',
  needs_user_confirmation boolean NOT NULL DEFAULT false,
  source_record_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE memory_candidates ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'fact';
ALTER TABLE memory_candidates ADD COLUMN IF NOT EXISTS value text NOT NULL DEFAULT '';
ALTER TABLE memory_candidates ADD COLUMN IF NOT EXISTS source_entry_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000';
ALTER TABLE memory_candidates ADD COLUMN IF NOT EXISTS source_excerpt text NOT NULL DEFAULT '';
ALTER TABLE memory_candidates ADD COLUMN IF NOT EXISTS needs_user_confirmation boolean NOT NULL DEFAULT true;

ALTER TABLE approved_memories ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'fact';
ALTER TABLE approved_memories ADD COLUMN IF NOT EXISTS value text NOT NULL DEFAULT '';
ALTER TABLE approved_memories ADD COLUMN IF NOT EXISTS source_entry_id uuid NOT NULL DEFAULT '00000000-0000-4000-8000-000000000000';
ALTER TABLE approved_memories ADD COLUMN IF NOT EXISTS source_excerpt text NOT NULL DEFAULT '';
ALTER TABLE approved_memories ADD COLUMN IF NOT EXISTS needs_user_confirmation boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS profile_snapshots (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version integer NOT NULL,
  source_signature text NOT NULL,
  snapshot jsonb NOT NULL,
  generated_from_memory_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_latest boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS raw_entries_user_section_idx ON raw_entries (user_id, section, created_at DESC);
CREATE INDEX IF NOT EXISTS memory_candidates_user_status_idx ON memory_candidates (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS approved_memories_user_section_idx ON approved_memories (user_id, section, created_at DESC);
CREATE INDEX IF NOT EXISTS extraction_jobs_user_created_idx ON extraction_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS profile_snapshots_user_latest_idx ON profile_snapshots (user_id, is_latest, created_at DESC);
`;

export async function ensureDatabaseSetup(executeSql: (sql: string) => Promise<unknown>) {
  await executeSql(DATABASE_BOOTSTRAP_SQL);
}
