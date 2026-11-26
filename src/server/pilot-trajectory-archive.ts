import { createHmac, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { link, mkdtemp, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { SqlDatabase, SqlExecutor } from "../infrastructure/postgres/sql-database.js";

const outcomes = new Set(["EXECUTED","REJECTED","WAITING_USER","TERMINAL","MODEL_FAILURE","EXECUTION_FAILURE",
  "TIMEOUT","STEP_LIMIT","REJECTION_LIMIT","NO_PROGRESS","CANCELLED"]);
type Row = {id: string; task_id: string; step_number: number; day: string; step_outcome: string; state_version_before: number; state_version_after: number | null};

export async function archivePilotTrajectories(database: SqlDatabase, input: {cutoff: Date; output: string; prune: boolean}) {
  const output = resolve(input.output);
  const temporary = await mkdtemp(join(dirname(output),".praxis-archive-"));
  const compressed = join(temporary,"archive.jsonl.gz");
  const salt = randomBytes(32);
  try {
    return await database.transaction(async tx=>{
      // Freeze the exact row set. The exported projection deliberately excludes
      // free text, model/browser payloads, source URLs and raw causal identifiers.
      await tx.query(`CREATE TEMP TABLE pilot_archive_steps ON COMMIT DROP AS
        SELECT id FROM restaurant_agent_trajectory_steps WHERE occurred_at < $1`,[input.cutoff.toISOString()]);
      await tx.query("CREATE UNIQUE INDEX ON pilot_archive_steps (id)");
      let exported = 0;
      async function* lines(executor: SqlExecutor) {
        let last = "";
        for (;;) {
          const {rows} = await executor.query<Row>(
            `SELECT s.id,s.task_id,s.step_number,to_char(s.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD') AS day,
             s.step_outcome,s.state_version_before,s.state_version_after
             FROM pilot_archive_steps a JOIN restaurant_agent_trajectory_steps s ON s.id=a.id
             WHERE a.id > $1 ORDER BY a.id LIMIT 1000`,[last]);
          if (!rows.length) return;
          for (const row of rows) {
            const plan = createHmac("sha256",salt).update(row.task_id).digest("hex");
            yield JSON.stringify({plan,step:row.step_number,day:row.day,
              outcome:outcomes.has(row.step_outcome) ? row.step_outcome : "UNKNOWN",
              before:row.state_version_before,after:row.state_version_after})+"\n";
            exported++;
          }
          last = rows.at(-1)!.id;
        }
      }
      await pipeline(Readable.from(lines(tx)),createGzip(),createWriteStream(compressed,{mode:0o600,flush:true}));
      // Publish a completed file without replacing an existing export, before any deletion.
      await link(compressed,output);
      const pruned = input.prune ? (await tx.query(
        `DELETE FROM restaurant_agent_trajectory_steps s USING pilot_archive_steps a
         WHERE s.id=a.id AND s.occurred_at < $1`,[input.cutoff.toISOString()])).affectedRows : 0;
      return {exported,pruned};
    });
  } finally {
    await rm(temporary,{recursive:true,force:true});
  }
}
