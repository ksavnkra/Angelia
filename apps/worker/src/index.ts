import { setTimeout as sleep } from "node:timers/promises";
import { connect, migrate } from "@angelia/db";
import { Redis } from "ioredis";
import { openQueue, relay } from "./relay.ts";

const { DATABASE_URL, REDIS_URL } = process.env;
if (!REDIS_URL) throw new Error("REDIS_URL must be set. Copy .env.example to .env.");

const db = connect(DATABASE_URL);
await migrate(db);

// Without the offline queue a command fails at once while Redis is away, and the relay tries again.
const redis = new Redis(REDIS_URL, { enableOfflineQueue: false });
const queue = openQueue(redis);
queue.on("error", (error) => console.error("queue", error.message));

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopping = true;
  });
}

// Nothing takes jobs from the queue yet: sending comes with milestone 3.
console.log("relay ready");
while (!stopping) {
  try {
    if ((await relay(db, queue)) === 0) await sleep(200);
  } catch (error) {
    console.error("relay", (error as Error).message);
    await sleep(1000);
  }
}
await queue.close();
redis.disconnect();
await db.end();
