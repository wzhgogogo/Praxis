import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { PostgresPilotStore, ReadDenial, ReadStage } from "../infrastructure/postgres/postgres-pilot-store.js";
import { WorkspaceRequestError } from "./workspace-request-error.js";

const errors: Record<ReadDenial, [number, string]> = {
  DAILY_QUOTA: [429, "You have used today's 10 queries. Your quota resets at midnight in Tokyo."],
  CONCURRENT_QUOTA: [429, "You already have five reads in progress."],
  REQUEST_ALREADY_ACCEPTED: [409, "This read request has already been accepted."],
  ACCOUNT_DISABLED: [401, "Your session is unavailable."],
};

type Reading = { retained: boolean; finish: (failure?: string) => Promise<void> };
export type ReadLog = { event: "READ_STARTED" | "READ_FINISHED" | "READ_QUOTA_DENIED" | "READ_ACCOUNTING_FAILED"; stage: ReadStage; durationMs?: number; code?: string };

export class PilotReadQuota {
  private readonly context = new AsyncLocalStorage<Reading>();

  constructor(private readonly store: PostgresPilotStore, private readonly now: () => Date,
    private readonly log: (event: ReadLog) => void = () => {}) {}

  async run<T>(uid: string, taskId: string, requestId: string, stage: ReadStage, work: () => Promise<T>): Promise<T> {
    const key = createHash("sha256").update(JSON.stringify([taskId, requestId])).digest("hex");
    const denial = await this.store.admitRead(uid,key,stage,this.now());
    if (denial) {
      this.log({ event:"READ_QUOTA_DENIED",stage,code:denial });
      const [status,message] = errors[denial];
      throw new WorkspaceRequestError(status,denial,message);
    }
    this.log({ event:"READ_STARTED",stage });
    const started = performance.now();
    const read: Reading = {
      retained: false,
      finish: async (failure) => {
        const durationMs = Math.round(performance.now()-started);
        try {
          await this.store.finishRead(uid,key,stage,this.now(),durationMs,failure ?? null);
          this.log({ event:"READ_FINISHED",stage,durationMs,...(failure ? {code:failure} : {}) });
        } catch {
          this.log({ event:"READ_ACCOUNTING_FAILED",stage,code:"READ_ACCOUNTING_FAILED" });
        }
      },
    };
    let failure: string | undefined;
    try {
      return await this.context.run(read,work);
    } catch (error) {
      failure = "READ_REQUEST_FAILED";
      throw error;
    } finally {
      if (!read.retained) await read.finish(failure);
    }
  }

  /** Transfer the lease to the existing background read, including its settlement. */
  retain(): Reading["finish"] | undefined {
    const read = this.context.getStore();
    if (!read) return;
    read.retained = true;
    return read.finish;
  }
}
