import { connect, migrate } from "@angelia/db";
import { logger } from "@angelia/log";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import { deliver, giveUp } from "./deliver.ts";
import { openQueue, relay } from "./relay.ts";

const { DATABASE_URL, REDIS_URL, ALLOW_LOCAL_ENDPOINTS } = process.env;
if (!REDIS_URL) throw new Error("REDIS_URL must be set. Copy .env.example to .env.");

const log = logger("worker");
const db = connect(DATABASE_URL);
await migrate(db);

// Without the offline queue a command fails at once while Redis is away, and the relay tries again.
const redis = new Redis(REDIS_URL, { enableOfflineQueue: false });
const queue = openQueue(redis);
queue.on("error", (error) => log.error("queue", { error: error.message }));

// Mostly waiting for answers, so one process can have many under way.
const worker = new Worker("deliveries", (job) => deliver(db, job.id as string, { allowLocal: ALLOW_LOCAL_ENDPOINTS === "true" }), {
  connection: { url: REDIS_URL, maxRetriesPerRequest: null },
  concurrency: 500,
});
worker.on("error", (error) => log.error("redis", { error: error.message }));
worker.on("failed", (job, error) => log.error("job failed", { delivery: job?.id, error: error.message }));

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

log.info("worker ready");
let lastLook = 0;
while (!stopping) {
  try {
    if (Date.now() - lastLook > 60_000) {
      const count = await giveUp(db);
      if (count) log.warn("given up after three days", { count });
      lastLook = Date.now();
    }
    if ((await relay(db, queue)) === 0) await rest(200);
  } catch (error) {
    log.error("relay", { error: (error as Error).message });
    await rest(1000);
  }
}
log.info("worker stopping");
// Waits for the deliveries under way.
await worker.close();
await queue.close();
redis.disconnect();
await db.end();
