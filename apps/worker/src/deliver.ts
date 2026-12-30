import type { Pool } from "@angelia/db";
import { backoff, MAX_ATTEMPTS } from "./backoff.ts";
import { PER_ENDPOINT } from "./relay.ts";
import { send, succeeded } from "./send.ts";
import type { Outcome } from "./send.ts";

/** Failures in a row that open the breaker of an endpoint: as many as can be under way to it at once. */
const BREAKS_AT = PER_ENDPOINT;

interface Attempt {
  attemptId: string;
  number: number;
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
       returning id, number
     )
     select attempt.id as "attemptId", number, url, secret, events.id as "eventId", type, created_at as "createdAt",
       payload::text as payload
     from attempt, taken join events on events.id = event_id`,
    [id],
  );
  return rows[0];
}

/** Completes the record, settles what becomes of the delivery, and counts for or against the endpoint. */
async function finish(db: Pool, id: string, { attemptId, number, secret }: Attempt, outcome: Outcome, duration: number) {
  const { status, body, error } = { status: null, body: null, error: null, ...outcome };
  const ok = succeeded(outcome);
  const state = ok ? "succeeded" : number < MAX_ATTEMPTS && secret ? "retrying" : "dead";
  await db.query(
    `with attempt as (
       update delivery_attempts set response_status = $3, response_body = $4, error = $5, duration_ms = $6
       where id = $2
     ), endpoint as (
       update endpoints set
         failures = case when $7 then 0 else failures + 1 end,
         open_until = case when not $7 and failures + 1 >= $10 then now() + interval '1 minute' end
       from deliveries
       -- One that works and has worked before stays as it is, which saves a write for every delivery.
       where deliveries.id = $1 and endpoints.id = endpoint_id and secret is not null and (failures > 0 or not $7)
     )
     update deliveries set state = $8, enqueue_at = now() + $9 * interval '1 second'
     -- A worker that was held up can report after another took over. Its failure must not undo that one's success.
     where id = $1 and (state = 'delivering' or $7)`,
    [id, attemptId, status, body, error, Math.round(duration), ok, state, backoff(number), BREAKS_AT],
  );
}

/** Sends one delivery and records how it went. The job in the queue holds nothing but its ID. */
export async function deliver(db: Pool, id: string): Promise<void> {
  const attempt = await take(db, id);
  if (!attempt) return;
  const { url, secret, eventId, type, createdAt, payload } = attempt;
  const head = JSON.stringify({ id: eventId, type, createdAt });
  const started = performance.now();
  const outcome = secret
    ? await send(url, secret, `${head.slice(0, -1)},"payload":${payload}}`)
    : { error: "Not sent, because the endpoint was deleted" };
  await finish(db, id, attempt, outcome, performance.now() - started);
}

/**
 * Ends every delivery that is still waiting after three days, and returns how many. Attempts run out sooner than that,
 * but one behind an open breaker or a paused endpoint may never get to make them.
 */
export async function giveUp(db: Pool): Promise<number> {
  const { rowCount } = await db.query(
    `with late as (
       update deliveries set state = 'dead'
       where id = any(array(
         select id from deliveries
         where state in ('pending', 'retrying') and created_at < now() - interval '3 days' for update skip locked
       )) returning id
     )
     insert into delivery_attempts (delivery_id, number, duration_ms, error)
     select id, (select count(*) + 1 from delivery_attempts where delivery_id = late.id), 0,
       'Not sent, because three days had passed'
     from late`,
  );
  return rowCount as number;
}
