import { Pool } from "pg";

import { getSqlMigrations } from "../src/lib/db/setup";

process.loadEnvFile(".env.local");

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required in .env.local before running npm run db:migrate.");
}

async function main() {
  const pool = new Pool({
    connectionString: databaseUrl,
  });

  try {
    await pool.query(`
      create table if not exists public.schema_migrations (
        id text primary key,
        applied_at timestamptz not null default now()
      )
    `);

    const { rows } = await pool.query<{ id: string }>(
      "select id from public.schema_migrations",
    );
    const appliedMigrationIds = new Set(rows.map((row) => row.id));
    const migrations = await getSqlMigrations();

    for (const migration of migrations) {
      if (appliedMigrationIds.has(migration.name)) {
        continue;
      }

      const client = await pool.connect();

      try {
        await client.query("begin");
        await client.query(migration.sql);
        await client.query(
          "insert into public.schema_migrations (id) values ($1)",
          [migration.name],
        );
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw new Error(
          `Failed while applying migration ${migration.name}: ${
            error instanceof Error ? error.message : "Unknown migration error."
          }`,
        );
      } finally {
        client.release();
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
