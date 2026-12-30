import { connect, migrate } from "@angelia/db";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { deliver, giveUp } from "./deliver.ts";
import { openQueue, relay } from "./relay.ts";

const { DATABASE_URL, REDIS_URL } = process.env;
if (!REDIS_URL) throw new Error("REDIS_URL must be set. Copy .env.example to .env.");

const db = connect(DATABASE_URL);
await migrate(db);

// Without the offline queue a command fails at once while Redis is away, and the relay tries again.
const redis = new Redis(REDIS_URL, { enableOfflineQueue: false });
const queue = openQueue(redis);
queue.on("error", (error) => console.error("queue", error.message));

// Mostly waiting for answers, so one process can have many under way.
const worker = new Worker("deliveries", (job) => deliver(db, job.id as string), {
  connection: { url: REDIS_URL, maxRetriesPerRequest: null },
  concurrency: 500,
});
worker.on("error", (error) => console.error("worker", error.message));
worker.on("failed", (job, error) => console.error("delivery", job?.id, error.message));

let wake = () => {};
const rest = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
    wake = resolve;
  });
// A finished delivery makes room for the next one to the same endpoint.
worker.on("completed", () => wake());

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    stopping = true;
  });
}

console.log("worker ready");
let lastLook = 0;
while (!stopping) {
  try {
    if (Date.now() - lastLook > 60_000) {
      await giveUp(db);
      lastLook = Date.now();
    }
    if ((await relay(db, queue)) === 0) await rest(200);
  } catch (error) {
    console.error("relay", (error as Error).message);
    await rest(1000);
  }
}
// Waits for the deliveries under way.
await worker.close();
await queue.close();
redis.disconnect();
await db.end();
