import assert from "node:assert/strict";
import test from "node:test";
import type { PGlite } from "@electric-sql/pglite";
import { POSTGRES_MIGRATIONS } from "../infrastructure/postgres/migrations.js";
import { createMigratedTestDatabase } from "./pglite-test-database.js";

async function assertMigratedAndEmpty(db: PGlite) {
  const ledger = await db.query<{ id: string }>("SELECT id FROM praxis_schema_migrations ORDER BY id");
  assert.equal(ledger.rows.length, POSTGRES_MIGRATIONS.length);
  assert.deepEqual(ledger.rows.map(row => row.id), POSTGRES_MIGRATIONS.map(migration => migration.id).sort());

  const tables = await db.query<{ name: string; rls: boolean }>(`
    SELECT relname AS name, relrowsecurity AS rls
      FROM pg_class JOIN pg_namespace ON pg_namespace.oid = pg_class.relnamespace
     WHERE nspname = 'public' AND relkind = 'r'
     ORDER BY relname
  `);
  assert.equal(tables.rows.length, 26);
  assert.deepEqual(tables.rows.filter(table => !table.rls), []);
  const businessTables = tables.rows.filter(table => table.name !== "praxis_schema_migrations");
  assert.equal(businessTables.length, 25);
  for (const { name } of businessTables) {
    const table = '"' + name.replaceAll('"', '""') + '"';
    const result = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM " + table);
    assert.equal(result.rows[0]?.count, 0, name);
  }
}

async function seedWorkspace(db: PGlite, displayName: string) {
  await db.transaction(async tx => {
    await tx.query("INSERT INTO workspace_users (id, display_name, created_at, updated_at) VALUES ('user', $1, now(), now())", [displayName]);
    await tx.exec(`
      INSERT INTO tasks (id, run_id, task_type, definition_version, lifecycle_state, domain_state_schema_version, domain_state, version, created_at, updated_at)
        VALUES ('task', 'run', 'restaurant', '1', 'ACTIVE', '1', '{}', 1, now(), now());
      INSERT INTO conversations (id, user_id, root_task_id, create_request_id, title, created_at, updated_at)
        VALUES ('case', 'user', 'task', 'create', 'Fixture case', now(), now());
      INSERT INTO task_events (id, task_id, task_version, event_type, payload, occurred_at, trace)
        VALUES ('event', 'task', 1, 'CREATED', '{}', now(), '{}');
      INSERT INTO task_commands (id, task_id, task_version, command_type, category, idempotency_key, payload, issued_at, trace, status, available_at)
        VALUES ('outbox', 'task', 1, 'SEARCH', 'READ', 'read', '{}', now(), '{}', 'PENDING', now());
      INSERT INTO restaurant_booking_departures (id, conversation_id, request_id, candidate_id, offer_id, provider, departed_at)
        VALUES ('departure', 'case', 'leave', 'candidate', 'offer', 'TABELOG', now());
      INSERT INTO pilot_shared_results (token, case_id, user_id, task_version, snapshot, created_at)
        VALUES ('fixture-share-token', 'task', 'user', 1, '{}', now());
    `);
  });
}

test("parallel first callers get isolated migrated databases and later clones stay empty", async t => {
  const open = async () => {
    const db = await createMigratedTestDatabase();
    t.after(async () => { if (!db.closed) await db.close(); });
    return db;
  };
  const [a, b] = await Promise.all([open(), open()]);
  assert.notEqual(a, b);
  await assertMigratedAndEmpty(a);
  await seedWorkspace(a, "Only in A");
  await assertMigratedAndEmpty(b);
  await seedWorkspace(b, "Only in B");
  const readUser = (db: PGlite) => db.query<{ display_name: string }>(
    "SELECT display_name FROM workspace_users WHERE id = 'user'",
  );
  assert.deepEqual((await readUser(a)).rows, [{ display_name: "Only in A" }]);
  assert.deepEqual((await readUser(b)).rows, [{ display_name: "Only in B" }]);

  await a.close();
  assert.equal(a.closed, true);
  await assert.rejects(async () => readUser(a));
  assert.deepEqual((await readUser(b)).rows, [{ display_name: "Only in B" }]);
  const next = await open();
  await assertMigratedAndEmpty(next);
});
