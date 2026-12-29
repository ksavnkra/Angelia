import { connect } from "@angelia/db";
import { Worker } from "bullmq";
import { Redis } from "ioredis";

const { DATABASE_URL, REDIS_URL } = process.env;
if (!REDIS_URL) throw new Error("REDIS_URL must be set. Copy .env.example to .env.");

const db = connect(DATABASE_URL);
await db.query("select 1");

// Nothing is put in this queue yet: events come with milestone 2, and sending them with milestone 3.
const worker = new Worker(
  "deliveries",
  async () => {
    throw new Error("Sending is not built yet");
  },
  // BullMQ waits for jobs with a call that may take longer than any retry limit.
  { connection: new Redis(REDIS_URL, { maxRetriesPerRequest: null }) },
);
worker.on("error", (error) => console.error("worker", error.message));
await worker.waitUntilReady();
console.log("worker ready");

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await worker.close();
    await db.end();
  });
}
