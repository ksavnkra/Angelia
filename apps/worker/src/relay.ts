import type { Pool } from "@angelia/db";
import { Queue } from "bullmq";
import type { Redis } from "ioredis";

const BATCH = 500;

export const openQueue = (connection: Redis) =>
  new Queue("deliveries", {
    connection,
    // Postgres keeps the record. A finished job left in Redis would stop the same delivery from being queued again.
    defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
  });

/**
 * Moves one batch of due deliveries from Postgres to the queue, and returns how many.
 *
 * Each is offered again a minute later if it is still pending, which brings back whatever Redis lost.
 * If Redis still has it, nothing happens, because the job carries the delivery's ID.
 */
export async function relay(db: Pool, queue: Queue): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    // An array, because Postgres may run a plain "in (select … limit)" more than once and claim too many.
    `update deliveries set enqueue_at = now() + interval '1 minute'
     where id = any(array(
       select id from deliveries where state = 'pending' and enqueue_at <= now()
       order by enqueue_at limit $1 for update skip locked
     )) returning id`,
    [BATCH],
  );
  if (rows.length === 0) return 0;
  try {
    await queue.addBulk(rows.map(({ id }) => ({ name: "deliver", data: {}, opts: { jobId: id } })));
  } catch (error) {
    // Not needed for safety, only so that they do not sit out the minute once Redis is back.
    await db.query("update deliveries set enqueue_at = now() where id = any($1)", [rows.map(({ id }) => id)]);
    throw error;
  }
  return rows.length;
}
