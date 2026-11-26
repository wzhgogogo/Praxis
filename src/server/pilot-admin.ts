import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { stdin } from "node:process";
import { hashPilotToken, normalizedPilotEmail } from "../application/pilot-authentication.js";
import { NodePostgresDatabase } from "../infrastructure/postgres/node-postgres-database.js";
import { archivePilotTrajectories } from "./pilot-trajectory-archive.js";
import { PostgresPilotStore } from "../infrastructure/postgres/postgres-pilot-store.js";

async function inputLine(): Promise<string> {
  let value = "";
  for await (const chunk of stdin.setEncoding("utf8")) {
    value += chunk;
    if (value.length > 512) throw new Error("Invalid admin input");
  }
  return value.trim();
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const archive = command === "archive-trajectories";
  if (!command || !["allow-email","issue-invite","cleanup-sessions","delete-user","archive-trajectories"].includes(command)
    || !archive && (command === "delete-user" ? args.length !== 1 || args[0] !== "--confirm-delete" : args.length !== 0)) {
    throw new Error("Invalid admin command");
  }
  const archiveOptions = archive ? parseArgs({args,options:{
    "older-than-days":{type:"string"},output:{type:"string"},prune:{type:"boolean",default:false},
  }}).values : undefined;
  const days = Number(archiveOptions?.["older-than-days"]);
  if (archiveOptions && (!Number.isInteger(days) || days < 1 || days > 36500 || !archiveOptions.output?.endsWith(".jsonl.gz")))
    throw new Error("Invalid archive options");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const database = new NodePostgresDatabase({ connectionString, connectionTimeoutMillis:5_000 });
  const store = new PostgresPilotStore(database);
  try {
    if (archiveOptions) {
      console.log(JSON.stringify(await archivePilotTrajectories(database,{
        cutoff:new Date(Date.now()-days*86_400_000),output:archiveOptions.output!,prune:archiveOptions.prune,
      })));
    } else if (command === "cleanup-sessions") {
      console.log(JSON.stringify({expiredSessionsDeleted:await store.cleanup(new Date())}));
    } else if (command === "delete-user") {
      const uid = await inputLine();
      if (!/^[a-f0-9-]{36}$/.test(uid)) throw new Error("Invalid uid");
      console.log(JSON.stringify({deleted:await store.deleteUser(uid)}));
    } else {
      const email = normalizedPilotEmail(await inputLine());
      if (command === "allow-email") {
        await database.query("INSERT INTO pilot_invited_emails VALUES ($1) ON CONFLICT DO NOTHING",[email]);
        console.log(JSON.stringify({invited:true}));
      } else {
        const code = randomBytes(24).toString("base64url");
        const expires = new Date(Date.now()+7*86400_000).toISOString();
        await database.query("INSERT INTO pilot_invite_codes (code_hash,email,expires_at) VALUES ($1,$2,$3)",
          [hashPilotToken(code),email,expires]);
        // Only the operator's interactive command returns the invitation material.
        console.log(JSON.stringify({code,expiresAt:expires}));
      }
    }
  } finally {
    await database.close();
  }
}

void main().catch(() => {
  console.error("Pilot administration failed. Check the command, standard input and database configuration.");
  process.exitCode=1;
});
