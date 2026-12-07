import { AsyncLocalStorage } from "node:async_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { ModelGatewayError } from "../core/model/errors.js";

import type { ModelCallOptions, ModelGateway, ModelRequest, ModelResponse } from "../core/model/contracts.js";

const READ_NETWORK_BACKOFF_MS = 600;

interface ModelRunScope {
  taskId: string;
  calls: number;
  startedAt: number;
  deadlineAt: number;
  controller: AbortController;
  holds: number;
  timer: ReturnType<typeof setTimeout>;
  finished: boolean;
}
export interface ModelRunUsage { calls: number; startedAt: number; deadlineAt: number; elapsedMs: number; }

/** Applies the H001 whole-read deadline and model ceiling from before semantic work through the Agent loop. */
export class RunBoundedModelGateway implements ModelGateway {
  private readonly scopes = new AsyncLocalStorage<ModelRunScope>();
  private readonly active = new Map<string, ModelRunScope>();
  private readonly completed = new Map<string, ModelRunUsage>();

  constructor(private readonly delegate: ModelGateway, private readonly maxCalls: number, private readonly timeoutMs: number, private readonly now: () => number = Date.now) {}

  async run<T>(taskId: string, work: (signal: AbortSignal) => Promise<T>, deadlineAt?: number, publish = true): Promise<T> {
    const startedAt = this.now();
    return this.withScope(taskId, { calls: 0, startedAt, deadlineAt: Math.min(startedAt + this.timeoutMs, deadlineAt ?? Infinity) }, work, publish);
  }

  private async withScope<T>(taskId: string, previous: Pick<ModelRunUsage, "calls" | "startedAt" | "deadlineAt">, work: (signal: AbortSignal) => Promise<T>, publish: boolean): Promise<T> {
    const controller = new AbortController();
    const scope: ModelRunScope = {
      taskId, calls: previous.calls, startedAt: previous.startedAt, deadlineAt: previous.deadlineAt, controller,
      holds: 0, finished: false,
      timer: setTimeout(() => controller.abort(Object.assign(new Error("Read-run deadline reached"), { code: "RUN_DEADLINE_EXCEEDED" })), Math.max(0, previous.deadlineAt - this.now())),
    };
    if (publish && !this.active.has(taskId)) this.active.set(taskId, scope);
    try {
      return await this.scopes.run(scope, () => work(controller.signal));
    } finally {
      if (scope.holds === 0) this.finish(scope);
    }
  }

  /** Keeps this run's deadline active for work launched by the persistent read lifecycle. */
  hold(): () => void {
    const scope = this.scopes.getStore();
    if (!scope || scope.finished) return () => undefined;
    scope.holds += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      scope.holds -= 1;
      if (scope.holds === 0) this.finish(scope);
    };
  }

  /** A committed mutation owns the exported read budget, not a later conflicting contender. */
  claim(): void {
    const scope = this.scopes.getStore();
    if (scope && !scope.finished) this.active.set(scope.taskId, scope);
  }

  usage(taskId: string): ModelRunUsage | undefined {
    const local = this.scopes.getStore();
    const scope = local?.taskId === taskId ? local : this.active.get(taskId);
    return scope ? { calls: scope.calls, startedAt: scope.startedAt, deadlineAt: scope.deadlineAt, elapsedMs: Math.max(0, this.now() - scope.startedAt) } : this.completed.get(taskId);
  }

  /** Export only committed/direct read work, never a tentative semantic scope. */
  publishedUsage(taskId: string): ModelRunUsage | undefined {
    const scope = this.active.get(taskId);
    return scope ? { calls: scope.calls, startedAt: scope.startedAt, deadlineAt: scope.deadlineAt, elapsedMs: Math.max(0, this.now() - scope.startedAt) } : this.completed.get(taskId);
  }

  /** Root task identity for transient source-cache isolation; never model supplied. */
  currentTaskId(): string | undefined {
    const scope = this.scopes.getStore();
    return scope && !scope.finished ? scope.taskId : undefined;
  }

  /** Read-only view of the active task's shared budget, including failed calls. */
  remainingCalls(taskId: string): number | undefined {
    const local = this.scopes.getStore();
    const scope = local?.taskId === taskId ? local : this.active.get(taskId);
    return scope && !scope.finished ? Math.max(0, this.maxCalls - scope.calls) : undefined;
  }

  async complete(request: ModelRequest, options: ModelCallOptions = {}): Promise<ModelResponse> {
    const scope = this.scopes.getStore();
    options.signal?.throwIfAborted();
    if (!scope) return this.delegate.complete(request, options);
    const signal = options.signal ? AbortSignal.any([scope.controller.signal, options.signal]) : scope.controller.signal;
    const deadlineAt = Math.min(scope.deadlineAt, this.now() + request.timeoutMs);
    const attempt = () => {
      signal.throwIfAborted();
      const remainingMs = deadlineAt - this.now();
      if (scope.finished || remainingMs <= 0) throw Object.assign(new Error("Read-run deadline reached before model call"), { code: "RUN_DEADLINE_EXCEEDED" });
      if (scope.calls >= this.maxCalls) throw Object.assign(new Error("Read-run model-call ceiling reached"), { code: "MODEL_CALL_BUDGET_EXHAUSTED" });
      scope.calls += 1;
      return this.delegate.complete({ ...request, timeoutMs: remainingMs }, { signal });
    };
    const canRetry = () => !signal.aborted && !scope.finished && scope.calls < this.maxCalls;
    try {
      return await attempt();
    } catch (error) {
      if (!options.retryReadNetwork || !(error instanceof ModelGatewayError) || error.code !== "NETWORK" || !error.retryable
        || deadlineAt - this.now() <= READ_NETWORK_BACKOFF_MS || !canRetry()) throw error;
      await delay(READ_NETWORK_BACKOFF_MS, undefined, { signal });
      if (deadlineAt <= this.now() || !canRetry() || options.canRetry?.() === false) throw error;
      return attempt();
    }
  }

  private finish(scope: ModelRunScope): void {
    if (scope.finished) return;
    scope.finished = true;
    clearTimeout(scope.timer);
    if (this.active.get(scope.taskId) === scope) {
      this.active.delete(scope.taskId);
      this.completed.set(scope.taskId, { calls: scope.calls, startedAt: scope.startedAt, deadlineAt: scope.deadlineAt, elapsedMs: Math.max(0, this.now() - scope.startedAt) });
    }
  }
}
