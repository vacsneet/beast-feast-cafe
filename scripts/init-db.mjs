import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

function loadEnvLocal() {
  if (process.env.DATABASE_URL) return;
  const envPath = path.join(rootDir, ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(pin, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

async function main() {
  loadEnvLocal();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("ERROR: DATABASE_URL is not set in environment or .env.local");
    process.exit(1);
  }

  const schemaPath = path.join(rootDir, "sql", "schema.sql");
  const schemaSql = fs.readFileSync(schemaPath, "utf8");

  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: true },
  });

  await client.connect();
  try {
    console.log("Connected to Neon PostgreSQL.");
    await client.query("BEGIN");
    await client.query(schemaSql);

    // Seed default users ONLY if not already present (preserves changed PINs on re-runs)
    const ownerPin = process.env.SEED_OWNER_PIN || "2026";
    const staffPin = process.env.SEED_STAFF_PIN || "1234";

    const ownerRes = await client.query(
      `INSERT INTO app_users (label, role, pin_hash, active)
       VALUES ($1, 'owner', $2, TRUE)
       ON CONFLICT (role) DO NOTHING
       RETURNING role`,
      ["Owner", hashPin(ownerPin)]
    );
    const staffRes = await client.query(
      `INSERT INTO app_users (label, role, pin_hash, active)
       VALUES ($1, 'staff', $2, TRUE)
       ON CONFLICT (role) DO NOTHING
       RETURNING role`,
      ["Cafe Associate", hashPin(staffPin)]
    );

    // Seed default ledger accounts
    await client.query(
      `INSERT INTO ledger_accounts (name) VALUES ('Personal Account'), ('Business Account')
       ON CONFLICT (name) DO NOTHING`
    );

    await client.query("COMMIT");

    console.log("Schema verified/created successfully.");
    if (ownerRes.rowCount) console.log("Seeded Owner user.");
    else console.log("Owner user already exists (PIN preserved).");
    if (staffRes.rowCount) console.log("Seeded Cafe Associate user.");
    else console.log("Cafe Associate user already exists (PIN preserved).");

    const tablesRes = await client.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    console.log("Public tables:", tablesRes.rows.map((r) => r.tablename).join(", "));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Failed to initialize database:", err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

main();
