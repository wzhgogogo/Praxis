import { randomUUID } from "node:crypto";
import type { SqlDatabase, SqlExecutor } from "./sql-database.js";

type Account = { id: string; display_name: string; status: string; google_subject: string | null };
export type ReadStage = "SEARCH" | "EDIT" | "ANOTHER_BATCH" | "REFRESH" | "QUESTION" | "LOCATION";
export type ReadDenial = "DAILY_QUOTA" | "CONCURRENT_QUOTA" | "REQUEST_ALREADY_ACCEPTED" | "ACCOUNT_DISABLED";
const activeAccount = "SELECT id FROM workspace_users WHERE id=$1 AND status='ACTIVE' FOR UPDATE";

export class PostgresPilotStore {
  constructor(private readonly database: SqlDatabase) {}

  async authAttempt(key: string, now: Date, limit: number): Promise<boolean> {
    const window = Math.floor(now.valueOf() / 900_000);
    const result = await this.database.query(
      `INSERT INTO pilot_auth_limits VALUES ($1,$2,1)
       ON CONFLICT (bucket_key,window_start) DO UPDATE SET attempts=pilot_auth_limits.attempts+1
       WHERE pilot_auth_limits.attempts < $3 RETURNING attempts`, [key, window, limit]);
    return result.rows.length === 1;
  }

  async eligible(email: string, inviteHash: string | null, now: Date): Promise<boolean> {
    const result = await this.database.query<{ allowed: boolean }>(
      `SELECT NOT EXISTS (SELECT 1 FROM workspace_users WHERE email=$1 AND status='DISABLED') AND (
           EXISTS (SELECT 1 FROM workspace_users WHERE email=$1 AND status='ACTIVE')
           OR EXISTS (SELECT 1 FROM pilot_invited_emails WHERE email=$1)
           OR EXISTS (SELECT 1 FROM pilot_invite_codes WHERE email=$1 AND code_hash=$2 AND expires_at>$3 AND used_at IS NULL))
           AS allowed`, [email, inviteHash, now.toISOString()]);
    return result.rows[0]?.allowed === true;
  }

  async createEmailChallenge(input: {id: string; email: string; proof: string; invite: string | null; expires: Date}): Promise<void> {
    await this.database.query(
      "INSERT INTO pilot_email_challenges (id,email,proof_hash,invite_hash,expires_at) VALUES ($1,$2,$3,$4,$5)",
      [input.id, input.email, input.proof, input.invite, input.expires.toISOString()]);
  }

  async useEmailChallenge(id: string, matches: (proof: string) => boolean, now: Date, tokenHash: string) {
    return this.database.transaction(async tx => {
      const { rows } = await tx.query<{email:string; proof_hash:string; invite_hash:string|null}>(
        `SELECT email,proof_hash,invite_hash FROM pilot_email_challenges
         WHERE id=$1 AND used_at IS NULL AND attempts<5 AND expires_at>$2 FOR UPDATE`, [id, now.toISOString()]);
      const challenge = rows[0];
      if (!challenge) return null;
      if (!matches(challenge.proof_hash)) {
        await tx.query("UPDATE pilot_email_challenges SET attempts=attempts+1 WHERE id=$1", [id]);
        return null;
      }
      await tx.query("UPDATE pilot_email_challenges SET used_at=$2 WHERE id=$1", [id, now.toISOString()]);
      return this.activate(tx, challenge.email, challenge.invite_hash, now, tokenHash);
    });
  }

  async createOAuthState(stateHash: string, verifier: string, inviteHash: string | null, expiry: Date): Promise<void> {
    await this.database.query("INSERT INTO pilot_oauth_states VALUES ($1,$2,$3,$4)", [stateHash, verifier, inviteHash, expiry.toISOString()]);
  }

  async useOAuthState(stateHash: string, now: Date) {
    const result = await this.database.query<{verifier:string; invite_hash:string|null}>(
      "DELETE FROM pilot_oauth_states WHERE state_hash=$1 AND expires_at>$2 RETURNING verifier,invite_hash",
      [stateHash, now.toISOString()]);
    return result.rows[0];
  }

  async googleLogin(email: string, inviteHash: string | null, now: Date, tokenHash: string, subject: string) {
    return this.database.transaction(tx => this.activate(tx, email, inviteHash, now, tokenHash, subject));
  }

  private async activate(tx: SqlExecutor, email: string, inviteHash: string | null, now: Date, tokenHash: string, subject?: string) {
    // Use the same email lock for both verified sign-in paths, including first use.
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [email]);
    const existing = (await tx.query<Account>(
      "SELECT id,display_name,status,google_subject FROM workspace_users WHERE email=$1 FOR UPDATE", [email])).rows[0];
    if (existing && (existing.status !== "ACTIVE" || subject && existing.google_subject && existing.google_subject !== subject)) return null;
    if (subject && (await tx.query("SELECT 1 FROM workspace_users WHERE google_subject=$1 AND email<>$2", [subject,email])).rows.length) return null;
    const time = now.toISOString();
    if (!existing) {
      const allowed = await tx.query("SELECT 1 FROM pilot_invited_emails WHERE email=$1", [email]);
      if (!allowed.rows.length) {
        const used = await tx.query(
          `UPDATE pilot_invite_codes SET used_at=$3
           WHERE email=$1 AND code_hash=$2 AND expires_at>$3 AND used_at IS NULL RETURNING code_hash`, [email, inviteHash, time]);
        if (!used.rows.length) return null;
      }
    }
    const id = existing?.id ?? randomUUID();
    const displayName = existing?.display_name ?? "Pilot member";
    if (!existing) {
      await tx.query(
        "INSERT INTO workspace_users (id,display_name,email,google_subject,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$5)",
        [id,displayName,email,subject ?? null,time]);
    } else if (subject && !existing.google_subject) {
      await tx.query("UPDATE workspace_users SET google_subject=$2,updated_at=$3 WHERE id=$1", [id,subject,time]);
    }
    await tx.query("INSERT INTO workspace_sessions (token_hash,user_id,expires_at,created_at) VALUES ($1,$2,$3,$4)",
      [tokenHash,id,new Date(now.valueOf()+7*86400_000).toISOString(),time]);
    return { id, displayName };
  }

  async admitRead(uid: string, requestKey: string, stage: ReadStage, now: Date): Promise<ReadDenial | undefined> {
    return this.database.transaction(async tx => {
      if (!(await tx.query(activeAccount, [uid])).rows.length) return "ACCOUNT_DISABLED";
      if ((await tx.query("SELECT 1 FROM pilot_read_requests WHERE uid=$1 AND request_key=$2", [uid,requestKey])).rows.length) {
        return "REQUEST_ALREADY_ACCEPTED";
      }
      const pending = await tx.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM pilot_read_requests WHERE uid=$1 AND finished_at IS NULL", [uid]);
      if (pending.rows[0]!.count >= 5) return "CONCURRENT_QUOTA";
      const quota = await tx.query(
        `INSERT INTO pilot_daily_quota (uid,tokyo_date,count) VALUES ($1,($2::timestamptz AT TIME ZONE 'Asia/Tokyo')::date,1)
         ON CONFLICT (uid,tokyo_date) DO UPDATE SET count=pilot_daily_quota.count+1
         WHERE pilot_daily_quota.count<10 RETURNING count`, [uid,now.toISOString()]);
      if (!quota.rows.length) return "DAILY_QUOTA";
      await tx.query("INSERT INTO pilot_read_requests (uid,request_key,started_at) VALUES ($1,$2,$3)", [uid,requestKey,now.toISOString()]);
      await this.event(tx, uid, "READ_STARTED", now, stage);
      return undefined;
    });
  }

  async finishRead(uid: string, key: string, stage: ReadStage, now: Date, duration: number, failure: string | null): Promise<void> {
    await this.database.transaction(async tx => {
      const result = await tx.query(
        "UPDATE pilot_read_requests SET finished_at=$3 WHERE uid=$1 AND request_key=$2 AND finished_at IS NULL RETURNING uid",
        [uid,key,now.toISOString()]);
      if (result.rows.length) await this.event(tx,uid,"READ_FINISHED",now,stage,duration,failure);
    });
  }

  async finishInterruptedReads(now: Date): Promise<void> {
    await this.database.query("UPDATE pilot_read_requests SET finished_at=$1 WHERE finished_at IS NULL", [now.toISOString()]);
  }

  async recordUsefulness(uid: string, caseId: string, useful: boolean, comment: string | null, now: Date): Promise<boolean> {
    return this.database.transaction(async tx => {
      if (!(await tx.query(activeAccount,[uid])).rows.length) return false;
      if (!(await tx.query("SELECT 1 FROM conversations WHERE user_id=$1 AND root_task_id=$2",[uid,caseId])).rows.length) return false;
      const result = await tx.query(
        `INSERT INTO pilot_usefulness_feedback VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (uid,case_id)
         DO UPDATE SET useful=EXCLUDED.useful,comment=EXCLUDED.comment WHERE
         (pilot_usefulness_feedback.useful,pilot_usefulness_feedback.comment) IS DISTINCT FROM (EXCLUDED.useful,EXCLUDED.comment)
         RETURNING id`, [randomUUID(),uid,caseId,useful,comment,now.toISOString()]);
      if (result.rows.length) await this.event(tx,uid,"USEFULNESS_FEEDBACK",now);
      return true;
    });
  }

  private async event(tx: SqlExecutor, uid: string, type: string, now: Date, stage: ReadStage | null = null,
    duration: number | null = null, failure: string | null = null): Promise<void> {
    await tx.query("INSERT INTO pilot_analytics_events VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [randomUUID(),uid,type,stage,duration,failure,now.toISOString()]);
  }

  async cleanup(now: Date): Promise<number> {
    const time = now.toISOString();
    return this.database.transaction(async tx => {
      const sessions = await tx.query("DELETE FROM workspace_sessions WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_email_challenges WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_oauth_states WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_invite_codes WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_auth_limits WHERE window_start < $1",[Math.floor(now.valueOf()/900_000)-1]);
      return sessions.affectedRows;
    });
  }

  async deleteUser(uid: string): Promise<boolean> {
    return this.database.transaction(async tx => {
      const initial = (await tx.query<{ email: string | null }>("SELECT email FROM workspace_users WHERE id=$1",[uid])).rows[0];
      if (!initial) return false;
      if (initial.email) await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[initial.email]);
      const user = (await tx.query<{ email: string | null }>("SELECT email FROM workspace_users WHERE id=$1 FOR UPDATE",[uid])).rows[0];
      if (!user) return false;
      if (user.email) {
        await tx.query("DELETE FROM pilot_invited_emails WHERE email=$1",[user.email]);
        await tx.query("DELETE FROM pilot_email_challenges WHERE email=$1",[user.email]);
        await tx.query("DELETE FROM pilot_invite_codes WHERE email=$1",[user.email]);
      }
      // Workspace tasks are created as roots, with no shared user ownership.
      await tx.query("DELETE FROM tasks WHERE id IN (SELECT root_task_id FROM conversations WHERE user_id=$1)",[uid]);
      await tx.query("DELETE FROM workspace_users WHERE id=$1",[uid]);
      return true;
    });
  }
}
