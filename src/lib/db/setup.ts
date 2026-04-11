import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

export type SqlMigration = {
  name: string;
  sql: string;
};

export async function getSqlMigrations(): Promise<SqlMigration[]> {
  const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith(".sql"))
    .sort();

  return Promise.all(
    files.map(async (file) => ({
      name: file,
      sql: await readFile(path.join(migrationsDir, file), "utf8"),
    })),
  );
}

export async function ensureDatabaseSetup(executeSql: (sql: string) => Promise<unknown>) {
  const migrations = await getSqlMigrations();

  for (const migration of migrations) {
    await executeSql(migration.sql);
  }
}
