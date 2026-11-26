import { randomUUID } from "node:crypto";
import { StaleTaskVersionError } from "../../core/task-runtime/errors.js";
import type { BookingDepartureReceipt, BookingFeedbackAnswer } from "../../domains/restaurant/booking-feedback.js";
import type { SqlExecutor } from "./sql-database.js";
import type { ConversationMessage, WorkspaceUser } from "../../application/agent-workspace.js";
import type { SqlDatabase } from "./sql-database.js";

interface UserRow {
  id: string;
  display_name: string;
}

interface ConversationRow {
  id: string;
  user_id: string;
  root_task_id: string;
  create_request_id: string;
  title: string;
  created_at: unknown;
  updated_at: unknown;
}

interface MessageRow {
  id: string;
  role: ConversationMessage["role"];
  content: string;
  created_at: unknown;
}

export interface ConversationRecord {
  id: string;
  userId: string;
  rootTaskId: string;
  createRequestId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return new Date(value).toISOString();
  throw new Error(`Unsupported PostgreSQL timestamp value: ${String(value)}`);
}

function conversation(row: ConversationRow): ConversationRecord {
  return {
    id: row.id,
    userId: row.user_id,
    rootTaskId: row.root_task_id,
    createRequestId: row.create_request_id,
    title: row.title,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

interface DepartureRow {
  id:string; candidate_id:string; offer_id:string; provider:"TABELOG"|"TABLECHECK";
  departed_at:unknown; prompted_at:unknown|null; answer:BookingFeedbackAnswer|null; answered_at:unknown|null;
}
function departure(row:DepartureRow,caseId:string):BookingDepartureReceipt {
  return {id:row.id,caseId,candidateId:row.candidate_id,offerId:row.offer_id,provider:row.provider,
    departedAt:toIsoString(row.departed_at),provenance:"USER_REPORTED",
    ...(row.prompted_at ? {promptedAt:toIsoString(row.prompted_at)} : {}),
    ...(row.answer ? {answer:row.answer} : {}),...(row.answered_at ? {answeredAt:toIsoString(row.answered_at)} : {})};
}
async function lockBookingCase(transaction:SqlExecutor,userId:string,caseId:string) {
  const result=await transaction.query<{id:string;version:number}>(
    `SELECT c.id, t.version FROM conversations c JOIN tasks t ON t.id=c.root_task_id
     WHERE c.root_task_id=$1 AND c.user_id=$2 FOR UPDATE OF c, t`,[caseId,userId]);
  if(!result.rows[0])throw new Error("Booking Case is not available");
  return result.rows[0];
}

export class PostgresAgentWorkspaceStore {
  constructor(private readonly database: SqlDatabase) {}

  async upsertUser(user: WorkspaceUser, now: string): Promise<void> {
    await this.database.query(
      `INSERT INTO workspace_users (id, display_name, created_at, updated_at)
       VALUES ($1, $2, $3, $3)
       ON CONFLICT (id) DO UPDATE
       SET display_name = EXCLUDED.display_name, updated_at = EXCLUDED.updated_at`,
      [user.id, user.displayName, now],
    );
  }

  async createSession(input: {
    tokenHash: string;
    userId: string;
    expiresAt: string;
    createdAt: string;
  }): Promise<void> {
    await this.database.query(
      `INSERT INTO workspace_sessions (token_hash, user_id, expires_at, created_at)
       VALUES ($1, $2, $3, $4)`,
      [input.tokenHash, input.userId, input.expiresAt, input.createdAt],
    );
  }

  async findSessionUser(tokenHash: string, now: string, requireEmail = false): Promise<WorkspaceUser | null> {
    const result = await this.database.query<UserRow>(
      `SELECT user_record.id, user_record.display_name
       FROM workspace_sessions AS session
       JOIN workspace_users AS user_record ON user_record.id = session.user_id
       WHERE session.token_hash = $1 AND session.expires_at > $2 AND user_record.status = 'ACTIVE'
         AND (NOT $3::boolean OR user_record.email IS NOT NULL)`,
      [tokenHash, now, requireEmail],
    );
    const row = result.rows[0];
    return row ? { id: row.id, displayName: row.display_name } : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.database.query("DELETE FROM workspace_sessions WHERE token_hash = $1", [tokenHash]);
  }

  async createConversation(input: {
    id: string;
    userId: string;
    rootTaskId: string;
    createRequestId: string;
    title: string;
    now: string;
  }): Promise<ConversationRecord> {
    const result = await this.database.query<ConversationRow>(
      `INSERT INTO conversations (
         id, user_id, root_task_id, create_request_id, title, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $6)
       RETURNING id, user_id, root_task_id, create_request_id, title, created_at, updated_at`,
      [input.id, input.userId, input.rootTaskId, input.createRequestId, input.title, input.now],
    );
    return conversation(result.rows[0]!);
  }

  async findConversationByCreateRequest(
    userId: string,
    requestId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.database.query<ConversationRow>(
      `SELECT id, user_id, root_task_id, create_request_id, title, created_at, updated_at
       FROM conversations
       WHERE user_id = $1 AND create_request_id = $2`,
      [userId, requestId],
    );
    return result.rows[0] ? conversation(result.rows[0]) : null;
  }

  async findConversationForUser(
    userId: string,
    conversationId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.database.query<ConversationRow>(
      `SELECT id, user_id, root_task_id, create_request_id, title, created_at, updated_at
       FROM conversations
       WHERE id = $1 AND user_id = $2`,
      [conversationId, userId],
    );
    return result.rows[0] ? conversation(result.rows[0]) : null;
  }

  async findConversationByTaskForUser(
    userId: string,
    taskId: string,
  ): Promise<ConversationRecord | null> {
    const result = await this.database.query<ConversationRow>(
      `SELECT id, user_id, root_task_id, create_request_id, title, created_at, updated_at
       FROM conversations
       WHERE root_task_id = $1 AND user_id = $2`,
      [taskId, userId],
    );
    return result.rows[0] ? conversation(result.rows[0]) : null;
  }

  async listInterruptedRestaurantReads(): Promise<ConversationRecord[]> {
    const result = await this.database.query<ConversationRow>(
      `SELECT c.id, c.user_id, c.root_task_id, c.create_request_id, c.title, c.created_at, c.updated_at
       FROM conversations c JOIN tasks t ON t.id = c.root_task_id
       WHERE t.task_type = 'restaurant.booking'
         AND (t.domain_state->>'phase' IN ('UNDERSTANDING', 'SEARCHING', 'SELECTION_REQUIRED')
              OR (t.domain_state->'pageQuestion'->>'requestId' IS NOT NULL
                  AND t.domain_state->'pageQuestion'->>'result' IS NULL))
       ORDER BY c.id`,
    );
    return result.rows.map(conversation);
  }

  async listConversationsForUser(userId: string): Promise<ConversationRecord[]> {
    const result = await this.database.query<ConversationRow>(
      `SELECT id, user_id, root_task_id, create_request_id, title, created_at, updated_at
       FROM conversations
       WHERE user_id = $1
       ORDER BY updated_at DESC, id ASC`,
      [userId],
    );
    return result.rows.map(conversation);
  }

  async appendMessage(input: {
    id: string;
    conversationId: string;
    role: ConversationMessage["role"];
    content: string;
    requestId: string;
    createdAt: string;
  }): Promise<void> {
    await this.database.transaction(async (transaction) => {
      await transaction.query(
        `INSERT INTO conversation_messages (
           id, conversation_id, role, content, request_id, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (conversation_id, request_id) DO NOTHING`,
        [
          input.id,
          input.conversationId,
          input.role,
          input.content,
          input.requestId,
          input.createdAt,
        ],
      );
      await transaction.query(
        `UPDATE conversations
         SET updated_at = GREATEST(updated_at, $2)
         WHERE id = $1`,
        [input.conversationId, input.createdAt],
      );
    });
  }

  async listMessages(conversationId: string): Promise<ConversationMessage[]> {
    const result = await this.database.query<MessageRow>(
      `SELECT id, role, content, created_at
       FROM conversation_messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC, id ASC`,
      [conversationId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: toIsoString(row.created_at),
    }));
  }
  async hasUnpromptedBookingDeparture(conversationId: string): Promise<boolean> {
    const result = await this.database.query<{ available: boolean }>(
      `SELECT prompted_at IS NULL AS available
       FROM restaurant_booking_departures
       WHERE conversation_id = $1
       ORDER BY departed_at DESC, id DESC
       LIMIT 1`,
      [conversationId],
    );
    return result.rows[0]?.available === true;
  }
  async recordBookingDeparture(input:{userId:string;caseId:string;expectedVersion:number;requestId:string;candidateId:string;offerId:string;provider:"TABELOG"|"TABLECHECK";now:string}):Promise<BookingDepartureReceipt> {
    return this.database.transaction(async transaction=>{
      const record=await lockBookingCase(transaction,input.userId,input.caseId);
      if(record.version!==input.expectedVersion)throw new StaleTaskVersionError(input.expectedVersion,record.version);
      const prior=await transaction.query<DepartureRow>(`SELECT * FROM restaurant_booking_departures WHERE conversation_id=$1 AND request_id=$2`,[record.id,input.requestId]);
      if(prior.rows[0]){
        const row=prior.rows[0];if(row.candidate_id!==input.candidateId||row.offer_id!==input.offerId||row.provider!==input.provider)throw new Error("Departure request ID belongs to another handoff");
        return departure(row,input.caseId);
      }
      const result=await transaction.query<DepartureRow>(`INSERT INTO restaurant_booking_departures
        (id,conversation_id,request_id,candidate_id,offer_id,provider,departed_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,["departure:"+randomUUID(),record.id,input.requestId,input.candidateId,input.offerId,input.provider,input.now]);
      return departure(result.rows[0]!,input.caseId);
    });
  }
  async claimBookingFeedback(userId: string, caseId: string, now: string): Promise<BookingDepartureReceipt | undefined> {
    return this.database.transaction(async transaction => {
      const record = await lockBookingCase(transaction, userId, caseId);
      const claimed = await transaction.query<DepartureRow>(
        `UPDATE restaurant_booking_departures
         SET prompted_at = $2
         WHERE id = (
           SELECT id FROM restaurant_booking_departures
           WHERE conversation_id = $1
           ORDER BY departed_at DESC, id DESC
           LIMIT 1
         ) AND prompted_at IS NULL
         RETURNING *`,
        [record.id, now],
      );
      return claimed.rows[0] ? departure(claimed.rows[0], caseId) : undefined;
    });
  }
  async answerBookingFeedback(input:{userId:string;caseId:string;departureId:string;answer:BookingFeedbackAnswer;note?:string | null;now:string}):Promise<BookingDepartureReceipt> {
    return this.database.transaction(async transaction=>{
      const record=await lockBookingCase(transaction,input.userId,input.caseId);
      const result=await transaction.query<DepartureRow>(`SELECT * FROM restaurant_booking_departures WHERE id=$1 AND conversation_id=$2`,[input.departureId,record.id]);
      const row=result.rows[0];if(!row?.prompted_at)throw new Error("Feedback requires this Case's claimed departure prompt");
      if (row.answer) {
        if (input.note && row.answer !== "SKIP") {
          await transaction.query(
            "UPDATE restaurant_booking_departures SET outcome_note=$2 WHERE id=$1 AND outcome_note IS DISTINCT FROM $2",
            [input.departureId,input.note]);
        } else if (row.answer !== input.answer) {
          throw new Error("Feedback has already been recorded");
        }
        return departure(row,input.caseId);
      }
      const saved=await transaction.query<DepartureRow>(`UPDATE restaurant_booking_departures SET answer=$2,answered_at=$3,outcome_note=$4 WHERE id=$1 RETURNING *`,[input.departureId,input.answer,input.now,input.note ?? null]);
      return departure(saved.rows[0]!,input.caseId);
    });
  }

}
