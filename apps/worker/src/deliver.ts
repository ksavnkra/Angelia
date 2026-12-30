import type { Pool } from "@angelia/db";
import { send, succeeded } from "./send.ts";
import type { Outcome } from "./send.ts";

interface Attempt {
  attemptId: string;
  url: string;
  /** Null when the endpoint was deleted after the event came in. */
  secret: string | null;
  eventId: string;
  type: string;
  createdAt: Date;
  /** As text, because it goes out the way it came in. */
  payload: string;
}

/**
 * Takes a delivery that is pending and starts the record of an attempt. Nothing if another worker was first.
 * The record is written before sending, so that an attempt cut short by a crash is on it too.
 */
async function take(db: Pool, id: string): Promise<Attempt | undefined> {
  const { rows } = await db.query<Attempt>(
    `with taken as (
       update deliveries set state = 'delivering', enqueue_at = now() + interval '1 minute'
       from endpoints
       where deliveries.id = $1 and state = 'pending' and endpoints.id = endpoint_id and (enabled or secret is null)
       returning event_id, url, secret
     ), attempt as (
       insert into delivery_attempts (delivery_id, number)
       select $1, (select count(*) + 1 from delivery_attempts where delivery_id = $1) from taken
       returning id
     )
     select attempt.id as "attemptId", url, secret, events.id as "eventId", type, created_at as "createdAt",
       payload::text as payload
     from attempt, taken join events on events.id = event_id`,
    [id],
  );
  return rows[0];
}

async function finish(db: Pool, id: string, attemptId: string, outcome: Outcome, duration: number): Promise<void> {
  const { status, body, error } = { status: null, body: null, error: null, ...outcome };
  await db.query(
    `with attempt as (
       update delivery_attempts set response_status = $3, response_body = $4, error = $5, duration_ms = $7
       where id = $2
     )
     -- A worker that was held up can report after another took over. Its failure must not undo that one's success.
     update deliveries set state = $6 where id = $1 and (state = 'delivering' or $6 = 'succeeded')`,
    // shortcut: one attempt is all there is, milestone 4 makes this 'retrying' until they run out.
    [id, attemptId, status, body, error, succeeded(outcome) ? "succeeded" : "dead", Math.round(duration)],
  );
}

/** Sends one delivery and records how it went. The job in the queue holds nothing but its ID. */
export async function deliver(db: Pool, id: string): Promise<void> {
  const attempt = await take(db, id);
  if (!attempt) return;
  const { attemptId, url, secret, eventId, type, createdAt, payload } = attempt;
  const head = JSON.stringify({ id: eventId, type, createdAt });
  const started = performance.now();
  const outcome = secret
    ? await send(url, secret, `${head.slice(0, -1)},"payload":${payload}}`)
    : { error: "Not sent, because the endpoint was deleted" };
  await finish(db, id, attemptId, outcome, performance.now() - started);
}
