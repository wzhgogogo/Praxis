import { randomBytes } from "node:crypto";
import { stdin } from "node:process";
import { hashPilotToken, normalizedPilotEmail } from "../application/pilot-authentication.js";
import { NodePostgresDatabase } from "../infrastructure/postgres/node-postgres-database.js";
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
  const [command, confirmation, ...extra] = process.argv.slice(2);
  if (!command || !["allow-email","issue-invite","cleanup-sessions","delete-user"].includes(command) || extra.length
    || (command === "delete-user" ? confirmation !== "--confirm-delete" : confirmation !== undefined)) {
    throw new Error("Invalid admin command");
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const database = new NodePostgresDatabase({ connectionString, connectionTimeoutMillis:5_000 });
  const store = new PostgresPilotStore(database);
  try {
    if (command === "cleanup-sessions") {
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
