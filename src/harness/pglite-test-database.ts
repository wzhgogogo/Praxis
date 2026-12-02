import { PGlite } from "@electric-sql/pglite";
import { applyPostgresMigrations } from "../infrastructure/postgres/migrations.js";
import type { SqlDatabase, SqlExecutor } from "../infrastructure/postgres/sql-database.js";

function sqlExecutor(connection: Pick<PGlite, "query">): SqlExecutor {
  return {
    async query<Row>(sql: string, parameters: readonly unknown[] = []) {
      const result = await connection.query<Row>(sql, [...parameters]);
      return { rows: result.rows, affectedRows: result.affectedRows ?? 0 };
    },
  };
}

async function createSnapshot(): Promise<Blob> {
  const template = await PGlite.create();
  try {
    const database: SqlDatabase = {
      ...sqlExecutor(template),
      transaction: callback => template.transaction(tx => callback(sqlExecutor(tx))),
    };
    await applyPostgresMigrations(database);
    return await template.dumpDataDir("none");
  } finally {
    await template.close();
  }
}

let snapshot: Promise<Blob> | undefined;

// Each caller owns and closes its database. Only the migration snapshot is shared.
export async function createMigratedTestDatabase(): Promise<PGlite> {
  snapshot ??= createSnapshot().catch((error: unknown) => {
    snapshot = undefined;
    throw error;
  });
  return PGlite.create({ loadDataDir: await snapshot });
}
