import path from "node:path";
import { mkdir } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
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

declare global {
  var __ucloneDbPromise: Promise<DatabaseBundle> | undefined;
}

async function createDatabaseBundle(): Promise<DatabaseBundle> {
  if (process.env.DATABASE_URL) {
    const pool = new Pool({
      connectionString: process.env.DATABASE_URL,
    });

    await ensureDatabaseSetup(async (sql) => {
      await pool.query(sql);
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

  const client = new PGlite(dataDir);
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
