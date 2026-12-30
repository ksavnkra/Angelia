import type { Pool } from "@angelia/db";

/** Lets time pass. The clock that counts is that of Postgres, so the times it compares with move back instead. */
export async function pass(db: Pool, seconds: number): Promise<void> {
  await db.query(
    `update deliveries set enqueue_at = enqueue_at - $1 * interval '1 second', created_at = created_at - $1 * interval '1 second',
       replayed_at = replayed_at - $1 * interval '1 second'`,
    [seconds],
  );
  await db.query("update endpoints set open_until = open_until - $1 * interval '1 second'", [seconds]);
}
