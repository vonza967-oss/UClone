import path from "node:path";
import { mkdir } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite/vector";
import { drizzle as drizzleNode } from "drizzle-orm/node-postgres";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { Pool } from "pg";

import { ensureDatabaseSetup } from "@/lib/db/setup";
import { schema } from "@/lib/db/schema";

type AppDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

type DatabaseBundle = {
  db: AppDatabase;
};

const PGLITE_SUPABASE_ROLE_BOOTSTRAP_SQL = `
create schema if not exists auth;

do $$
begin
  create role anon;
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create role authenticated;
exception
  when duplicate_object then null;
end
$$;

do $$
begin
  create role service_role;
exception
  when duplicate_object then null;
end
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
`;

declare global {
  var __ucloneDbPromise: Promise<DatabaseBundle> | undefined;
}

async function createDatabaseBundle(): Promise<DatabaseBundle> {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });

    return {
      db: drizzleNode(pool, { schema }),
    };
  }

  const configuredDataDir = process.env.PGLITE_DATA_DIR;
  const dataDir = configuredDataDir ?? path.join(process.cwd(), ".data", "pglite");

  if (dataDir !== "memory://") {
    await mkdir(dataDir, { recursive: true });
  }

  const client = new PGlite(dataDir, {
    extensions: {
      vector,
    },
  });
  await client.exec(PGLITE_SUPABASE_ROLE_BOOTSTRAP_SQL);
  await ensureDatabaseSetup(async (sql) => {
    await client.exec(sql);
  });

  return {
    db: drizzlePglite(client, { schema }),
  };
}

export async function getDb() {
  globalThis.__ucloneDbPromise ??= createDatabaseBundle();
  return (await globalThis.__ucloneDbPromise).db;
}
