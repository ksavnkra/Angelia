import { readdir, readFile } from "node:fs/promises";
import { logger } from "@angelia/log";
import { Pool } from "pg";

export type { Pool } from "pg";

export function connect(connectionString: string | undefined): Pool {
  if (!connectionString) throw new Error("DATABASE_URL must be set. Copy .env.example to .env.");
  const db = new Pool({ connectionString });
  // An idle client losing its connection is emitted here, and would otherwise end the process.
  db.on("error", (error) => logger("db").error("connection lost", { error: error.message }));
  return db;
}

const folder = new URL("../migrations/", import.meta.url);

/** Runs the files in migrations/ that this database has not seen, in order. All of them or none. */
export async function migrate(db: Pool): Promise<void> {
  const files = (await readdir(folder)).filter((name) => name.endsWith(".sql")).sort();
  const client = await db.connect();
  try {
    await client.query("begin");
    // Two processes starting together: the second waits here, then finds nothing left to do.
    await client.query("select pg_advisory_xact_lock(hashtext('angelia migrations'))");
    await client.query("create table if not exists migrations (name text primary key)");
    const { rows } = await client.query<{ name: string }>("select name from migrations");
    const done = new Set(rows.map((row) => row.name));
    for (const name of files.filter((file) => !done.has(file))) {
      await client.query(await readFile(new URL(name, folder), "utf8"));
      await client.query("insert into migrations values ($1)", [name]);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
