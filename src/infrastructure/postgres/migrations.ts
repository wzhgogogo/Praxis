import type { SqlDatabase } from "./sql-database.js";
import type { SqlExecutor } from "./sql-database.js";

interface PostgresMigration {
  id: string;
  statements?: string[];
  apply?: (transaction: SqlExecutor) => Promise<void>;
}

async function tableHasColumn(
  transaction: SqlExecutor,
  tableName: string,
  columnName: string,
): Promise<boolean> {
  const result = await transaction.query<{ column_name: string }>(
    `SELECT column_name
       FROM information_schema.columns
      WHERE table_schema = current_schema()
        AND table_name = $1
        AND column_name = $2`,
    [tableName, columnName],
  );
  return result.rows.length > 0;
}

export const POSTGRES_MIGRATIONS: PostgresMigration[] = [
  {
    id: "0001-task-runtime",
    statements: [
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        definition_version TEXT NOT NULL,
        lifecycle_state TEXT NOT NULL,
        domain_state_schema_version TEXT NOT NULL,
        domain_state JSONB NOT NULL,
        outcome JSONB,
        version INTEGER NOT NULL CHECK (version >= 0),
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS task_events (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        task_version INTEGER NOT NULL CHECK (task_version > 0),
        event_type TEXT NOT NULL,
        payload JSONB NOT NULL,
        occurred_at TIMESTAMPTZ NOT NULL,
        trace JSONB NOT NULL,
        UNIQUE (task_id, task_version)
      )`,
      `CREATE INDEX IF NOT EXISTS task_events_task_time_idx
        ON task_events (task_id, occurred_at, id)`,
      `CREATE TABLE IF NOT EXISTS task_commands (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        task_version INTEGER NOT NULL CHECK (task_version > 0),
        command_type TEXT NOT NULL,
        category TEXT NOT NULL CHECK (
          category IN ('READ', 'PREPARE', 'POLICY', 'EXTERNAL_WRITE', 'VERIFY', 'WAIT')
        ),
        idempotency_key TEXT NOT NULL,
        payload JSONB NOT NULL,
        issued_at TIMESTAMPTZ NOT NULL,
        trace JSONB NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('PENDING', 'LEASED', 'SUCCEEDED', 'RECOVERY_REQUIRED')
        ),
        available_at TIMESTAMPTZ NOT NULL,
        lease_owner TEXT,
        lease_expires_at TIMESTAMPTZ,
        delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
        last_error TEXT,
        completed_at TIMESTAMPTZ,
        UNIQUE (task_id, idempotency_key)
      )`,
      `CREATE INDEX IF NOT EXISTS task_commands_pending_idx
        ON task_commands (status, available_at, issued_at, id)`,
      `CREATE INDEX IF NOT EXISTS task_commands_lease_idx
        ON task_commands (status, lease_expires_at)`,
    ],
  },
  {
    id: "0002-recovery-coordinator",
    statements: [
      `ALTER TABLE task_commands
        DROP CONSTRAINT IF EXISTS task_commands_status_check`,
      `ALTER TABLE task_commands
        ADD CONSTRAINT task_commands_status_check CHECK (
          status IN (
            'PENDING', 'LEASED', 'SUCCEEDED',
            'RECOVERY_REQUIRED', 'RECOVERY_DISPATCHED'
          )
        )`,
    ],
  },
  {
    id: "0003-goal-task-graph",
    statements: [
      `CREATE TABLE IF NOT EXISTS goals (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL CHECK (
          status IN ('ACTIVE', 'ACHIEVED', 'FAILED', 'CANCELLED')
        ),
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS goal_task_memberships (
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id) ON DELETE CASCADE,
        parent_task_id TEXT REFERENCES tasks(id) ON DELETE RESTRICT,
        critical BOOLEAN NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (goal_id, task_id),
        CHECK (parent_task_id IS NULL OR parent_task_id <> task_id)
      )`,
      `CREATE INDEX IF NOT EXISTS goal_task_memberships_parent_idx
        ON goal_task_memberships (goal_id, parent_task_id)`,
      `CREATE TABLE IF NOT EXISTS task_dependencies (
        goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
        upstream_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        downstream_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        condition TEXT NOT NULL CHECK (
          condition IN (
            'UPSTREAM_SUCCEEDED', 'UPSTREAM_TERMINAL',
            'ANY_UPSTREAM_SUCCEEDED', 'ALL_UPSTREAM_SUCCEEDED'
          )
        ),
        created_at TIMESTAMPTZ NOT NULL,
        PRIMARY KEY (goal_id, upstream_task_id, downstream_task_id),
        CHECK (upstream_task_id <> downstream_task_id)
      )`,
      `CREATE INDEX IF NOT EXISTS task_dependencies_downstream_idx
        ON task_dependencies (goal_id, downstream_task_id)`,
    ],
  },
  {
    id: "0004-task-triggers",
    statements: [
      `CREATE TABLE IF NOT EXISTS task_triggers (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        expected_task_version INTEGER CHECK (expected_task_version >= 0),
        idempotency_key TEXT NOT NULL,
        trigger_at TIMESTAMPTZ NOT NULL,
        payload JSONB NOT NULL,
        trace JSONB NOT NULL,
        status TEXT NOT NULL CHECK (
          status IN ('PENDING', 'LEASED', 'DISPATCHED', 'OBSOLETE', 'FAILED')
        ),
        available_at TIMESTAMPTZ NOT NULL,
        lease_owner TEXT,
        lease_expires_at TIMESTAMPTZ,
        delivery_attempts INTEGER NOT NULL DEFAULT 0 CHECK (delivery_attempts >= 0),
        last_error TEXT,
        dispatched_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (task_id, idempotency_key)
      )`,
      `CREATE INDEX IF NOT EXISTS task_triggers_due_idx
        ON task_triggers (status, trigger_at, available_at, created_at, id)`,
      `CREATE INDEX IF NOT EXISTS task_triggers_lease_idx
        ON task_triggers (status, lease_expires_at)`,
    ],
  },
  {
    id: "0005-agent-workspace",
    statements: [
      `CREATE TABLE IF NOT EXISTS workspace_users (
        id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS workspace_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS workspace_sessions_user_idx
        ON workspace_sessions (user_id, expires_at)`,
      `CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
        root_task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id) ON DELETE CASCADE,
        create_request_id TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL,
        UNIQUE (user_id, create_request_id)
      )`,
      `CREATE INDEX IF NOT EXISTS conversations_user_updated_idx
        ON conversations (user_id, updated_at DESC, id)`,
      `CREATE TABLE IF NOT EXISTS conversation_messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
        content TEXT NOT NULL,
        request_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (conversation_id, request_id)
      )`,
      `CREATE INDEX IF NOT EXISTS conversation_messages_time_idx
        ON conversation_messages (conversation_id, created_at, id)`,
    ],
  },
  {
    id: "0006-restaurant-agent-trajectory",
    statements: [
      `CREATE TABLE IF NOT EXISTS restaurant_agent_trajectory_steps (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        step_number INTEGER NOT NULL CHECK (step_number > 0),
        occurred_at TIMESTAMPTZ NOT NULL,
        state_version_before INTEGER NOT NULL CHECK (state_version_before >= 0),
        state_hash_before TEXT NOT NULL,
        evidence_refs JSONB NOT NULL,
        capabilities JSONB NOT NULL,
        agent_action JSONB,
        decision_summary TEXT,
        model_attempt JSONB,
        action_validation JSONB,
        execution_route TEXT,
        observation JSONB,
        state_version_after INTEGER,
        state_hash_after TEXT,
        step_outcome TEXT NOT NULL,
        UNIQUE (task_id, step_number)
      )`,
      `CREATE INDEX IF NOT EXISTS restaurant_agent_trajectory_task_idx
        ON restaurant_agent_trajectory_steps (task_id, step_number)`,
    ],
  },
  {
    id: "0007-restaurant-agent-trajectory-causal-refs",
    async apply(transaction) {
      const tableName = "restaurant_agent_trajectory_steps";
      const hasCausalRefs = await tableHasColumn(transaction, tableName, "causal_refs");
      const hasEvidenceRefs = await tableHasColumn(transaction, tableName, "evidence_refs");

      if (!hasCausalRefs) {
        await transaction.query(`ALTER TABLE ${tableName} ADD COLUMN causal_refs JSONB`);
      }
      if (hasEvidenceRefs) {
        await transaction.query(
          `UPDATE ${tableName}
              SET causal_refs = jsonb_build_object(
                'eventIds', '[]'::jsonb,
                'commandIds', '[]'::jsonb,
                'attemptIds', '[]'::jsonb,
                'evidenceIds', COALESCE(evidence_refs, '[]'::jsonb)
              )
            WHERE causal_refs IS NULL`,
        );
        await transaction.query(`ALTER TABLE ${tableName} DROP COLUMN evidence_refs`);
      }
      await transaction.query(`ALTER TABLE ${tableName} ALTER COLUMN causal_refs SET NOT NULL`);
      await transaction.query(`ALTER TABLE ${tableName} ADD COLUMN IF NOT EXISTS proposal_id TEXT`);
    },
  },
  {
    id: "0008-restaurant-agent-trajectory-decision-context",
    statements: [
      `ALTER TABLE restaurant_agent_trajectory_steps
        ADD COLUMN IF NOT EXISTS context_schema_version TEXT`,
      `ALTER TABLE restaurant_agent_trajectory_steps
        ADD COLUMN IF NOT EXISTS decision_context JSONB`,
    ],
  },
  {
    id: "0009-restaurant-live-read-trajectory",
    statements: [
      `ALTER TABLE restaurant_agent_trajectory_steps
        ADD COLUMN IF NOT EXISTS execution_metadata JSONB`,
    ],
  },
  {
    id: "0010-restaurant-booking-handoff-feedback",
    statements: [
      `CREATE TABLE restaurant_booking_departures (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        request_id TEXT NOT NULL,
        candidate_id TEXT NOT NULL,
        offer_id TEXT NOT NULL,
        provider TEXT NOT NULL CHECK (provider IN ('TABELOG', 'TABLECHECK')),
        departed_at TIMESTAMPTZ NOT NULL,
        prompted_at TIMESTAMPTZ,
        answer TEXT CHECK (answer IN ('YES', 'NO', 'SKIP')),
        answered_at TIMESTAMPTZ,
        provenance TEXT NOT NULL DEFAULT 'USER_REPORTED' CHECK (provenance = 'USER_REPORTED'),
        UNIQUE (conversation_id, request_id),
        CHECK ((answer IS NULL AND answered_at IS NULL) OR
          (answer IS NOT NULL AND answered_at IS NOT NULL AND prompted_at IS NOT NULL))
      )`,
      `CREATE UNIQUE INDEX restaurant_booking_feedback_once_per_case_idx
        ON restaurant_booking_departures (conversation_id) WHERE prompted_at IS NOT NULL`,
    ],
  },
  {
    id: "0011-per-departure-booking-feedback",
    statements: ["DROP INDEX restaurant_booking_feedback_once_per_case_idx"],
  },
  {
    id: "0012-pilot-auth-quota-and-telemetry",
    statements: [
      `ALTER TABLE workspace_users ADD COLUMN email TEXT UNIQUE CHECK (email = lower(email)),
         ADD COLUMN status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
         ADD COLUMN google_subject TEXT UNIQUE`,
      `CREATE TABLE pilot_invited_emails (
         email TEXT PRIMARY KEY CHECK (email = lower(email))
       )`,
      `CREATE TABLE pilot_invite_codes (
         code_hash TEXT PRIMARY KEY, email TEXT NOT NULL CHECK (email = lower(email)),
         expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ
       )`,
      `CREATE TABLE pilot_email_challenges (
         id TEXT PRIMARY KEY, email TEXT NOT NULL, proof_hash TEXT NOT NULL, invite_hash TEXT,
         expires_at TIMESTAMPTZ NOT NULL, attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
         used_at TIMESTAMPTZ
       )`,
      `CREATE TABLE pilot_oauth_states (
         state_hash TEXT PRIMARY KEY, verifier TEXT NOT NULL, invite_hash TEXT, expires_at TIMESTAMPTZ NOT NULL
       )`,
      `CREATE TABLE pilot_auth_limits (
         bucket_key TEXT NOT NULL, window_start BIGINT NOT NULL, attempts INTEGER NOT NULL CHECK (attempts > 0),
         PRIMARY KEY (bucket_key, window_start)
       )`,
      `CREATE TABLE pilot_daily_quota (
         uid TEXT REFERENCES workspace_users(id) ON DELETE CASCADE,
         tokyo_date DATE, count INTEGER NOT NULL CHECK (count BETWEEN 1 AND 10),
         PRIMARY KEY (uid, tokyo_date)
       )`,
      `CREATE TABLE pilot_read_requests (
         uid TEXT REFERENCES workspace_users(id) ON DELETE CASCADE, request_key TEXT,
         started_at TIMESTAMPTZ NOT NULL, finished_at TIMESTAMPTZ,
         PRIMARY KEY (uid, request_key)
       )`,
      `CREATE INDEX pilot_read_active_idx ON pilot_read_requests (uid) WHERE finished_at IS NULL`,
      `CREATE TABLE pilot_usefulness_feedback (
         id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
         case_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, useful BOOLEAN NOT NULL,
         comment TEXT CHECK (length(comment) <= 500), created_at TIMESTAMPTZ NOT NULL,
         UNIQUE (uid, case_id)
       )`,
      `CREATE TABLE pilot_analytics_events (
         id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
         event_type TEXT NOT NULL, stage TEXT, duration_ms INTEGER, failure_code TEXT, occurred_at TIMESTAMPTZ NOT NULL
       )`,
    ],
  },
  {
    id: "0013-pilot-telemetry-attribution-and-rls",
    statements: [
      `ALTER TABLE workspace_users ADD COLUMN acquisition_channel TEXT, ADD COLUMN acquisition JSONB,
         ADD COLUMN preferred_channel TEXT CHECK (preferred_channel IN ('WEB','LINE','WHATSAPP','OTHER')),
         ADD COLUMN preferred_channel_note TEXT CHECK (length(preferred_channel_note) <= 200)`,
      `ALTER TABLE restaurant_booking_departures ADD COLUMN outcome_note TEXT CHECK (length(outcome_note) <= 500)`,
      `ALTER TABLE pilot_analytics_events ADD COLUMN case_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,
         ADD COLUMN client_session_id TEXT, ADD COLUMN seq INTEGER, ADD COLUMN app_sha TEXT, ADD COLUMN props JSONB`,
      `CREATE INDEX pilot_events_time_idx ON pilot_analytics_events (occurred_at)`,
      `CREATE INDEX pilot_events_user_time_idx ON pilot_analytics_events (uid, occurred_at)`,
      `CREATE UNIQUE INDEX pilot_events_client_seq_idx ON pilot_analytics_events (uid, client_session_id, seq)
         WHERE client_session_id IS NOT NULL AND seq IS NOT NULL`,
      `CREATE TABLE pilot_global_daily_limits (
         scope TEXT CHECK (scope IN ('READ_TOKYO','EMAIL_UTC')), bucket_date DATE,
         count INTEGER NOT NULL CHECK (count >= 0), PRIMARY KEY (scope, bucket_date)
       )`,
      `CREATE TABLE pilot_model_invocations (
         invocation_id TEXT PRIMARY KEY, uid TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
         case_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, request_task_id TEXT,
         occurred_at TIMESTAMPTZ NOT NULL, app_sha TEXT, purpose TEXT NOT NULL, prompt_version TEXT NOT NULL,
         model TEXT NOT NULL, outcome TEXT NOT NULL, latency_ms INTEGER NOT NULL, input_tokens INTEGER,
         cached_input_tokens INTEGER, output_tokens INTEGER, reasoning_tokens INTEGER, error_code TEXT
       )`,
      `CREATE INDEX pilot_invocations_case_time_idx ON pilot_model_invocations (case_id, occurred_at)`,
      `CREATE INDEX pilot_invocations_time_idx ON pilot_model_invocations (occurred_at)`,
    ],
    async apply(tx) {
      // Scope RLS to application relations, leaving unrelated public tables alone.
      for (const table of [
        "praxis_schema_migrations", "tasks", "task_events", "task_commands", "goals", "goal_task_memberships",
        "task_dependencies", "task_triggers", "workspace_users", "workspace_sessions", "conversations",
        "conversation_messages", "restaurant_agent_trajectory_steps", "restaurant_booking_departures",
        "pilot_invited_emails", "pilot_invite_codes", "pilot_email_challenges", "pilot_oauth_states", "pilot_auth_limits",
        "pilot_daily_quota", "pilot_read_requests", "pilot_usefulness_feedback", "pilot_analytics_events",
        "pilot_global_daily_limits", "pilot_model_invocations",
      ]) await tx.query(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    },
  },
  {
    id: "0014-pilot-shared-results",
    statements: [
      `CREATE TABLE public.pilot_shared_results (
        token TEXT PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES workspace_users(id) ON DELETE CASCADE,
        task_version INTEGER NOT NULL CHECK (task_version >= 0),
        snapshot JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL,
        UNIQUE (user_id, case_id, task_version)
      )`,
      "ALTER TABLE public.pilot_shared_results ENABLE ROW LEVEL SECURITY",
    ],
  },
];

export async function applyPostgresMigrations(database: SqlDatabase): Promise<void> {
  await database.transaction(async (transaction) => {
    await transaction.query(
      `CREATE TABLE IF NOT EXISTS praxis_schema_migrations (
        id TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )`,
    );

    for (const migration of POSTGRES_MIGRATIONS) {
      const existing = await transaction.query<{ id: string }>(
        "SELECT id FROM praxis_schema_migrations WHERE id = $1",
        [migration.id],
      );
      if (existing.rows.length > 0) {
        continue;
      }
      for (const statement of migration.statements ?? []) {
        await transaction.query(statement);
      }
      await migration.apply?.(transaction);
      await transaction.query(
        "INSERT INTO praxis_schema_migrations (id) VALUES ($1)",
        [migration.id],
      );
    }
  });
}
