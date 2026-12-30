import type { Pool } from "@angelia/db";
import { Queue } from "bullmq";
import type { Redis } from "ioredis";

const BATCH = 500;
export const PER_ENDPOINT = 10;

export const openQueue = (connection: Redis) =>
  new Queue("deliveries", {
    connection,
    // Postgres keeps the record. A finished job left in Redis would stop the same delivery from being queued again.
    defaultJobOptions: { removeOnComplete: true, removeOnFail: true },
  });

/**
 * Moves one batch of due deliveries from Postgres to the queue, and returns how many.
 *
 * No more than PER_ENDPOINT of one endpoint are in the queue or being sent at a time. So a slow one holds up only itself.
 * After too many failures in a row its breaker opens (see finish), and then it is one each minute until one succeeds.
 *
 * Each is offered again a minute later if nothing came of it, which brings back what Redis lost, and what a worker
 * had taken when it crashed. If Redis still has it, nothing happens, because the job carries the delivery's ID.
 */
export async function relay(db: Pool, queue: Queue): Promise<number> {
  const { rows } = await db.query<{ id: string }>(
    // An array, because Postgres may run a plain "in (select … limit)" more than once and claim too many.
    // shortcut: looks at every endpoint on each round, 10 ms for 1,000 and 90 for 10,000. Keep a list of those with work by then.
    `update deliveries set state = 'pending', enqueue_at = now() + interval '1 minute'
     where id = any(array(
       select due.id from endpoints, lateral (
         select id, enqueue_at from deliveries
         where endpoint_id = endpoints.id and state in ('pending', 'delivering', 'retrying') and enqueue_at <= now()
         order by enqueue_at
         limit greatest(0, case when open_until is null then $2 when open_until <= now() then 1 else 0 end - (
           select count(*) from deliveries
           where endpoint_id = endpoints.id and state in ('pending', 'delivering') and enqueue_at > now()
         ))
         for update skip locked
       ) due
       where enabled or secret is null
       order by due.enqueue_at limit $1
     )) returning id`,
    [BATCH, PER_ENDPOINT],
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
