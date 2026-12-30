import type { Pool } from "@angelia/db";
import { logger } from "@angelia/log";
import { backoff, MAX_ATTEMPTS } from "./backoff.ts";
import { PER_ENDPOINT } from "./relay.ts";
import { send, succeeded } from "./send.ts";
import type { Outcome, SendOptions } from "./send.ts";

const log = logger("worker");

/** Failures in a row that open the breaker of an endpoint: as many as can be under way to it at once. */
const BREAKS_AT = PER_ENDPOINT;

interface Attempt {
  attemptId: string;
  /** Which attempt this is, counted from the last replay. */
  number: number;
  endpointId: string;
  url: string;
  /** None when the endpoint was deleted after the event came in, and two while they are being changed. */
  secrets: string[];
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
       returning event_id, endpoint_id, url, attempts_before,
         array_remove(array[secret, case when old_secret_until > now() then old_secret end], null) as secrets
     ), attempt as (
       insert into delivery_attempts (delivery_id, number)
       select $1, (select count(*) + 1 from delivery_attempts where delivery_id = $1) from taken
       returning id, number
     )
     select attempt.id as "attemptId", number - attempts_before as number, endpoint_id as "endpointId", url, secrets,
       events.id as "eventId", type, created_at as "createdAt", payload::text as payload
     from attempt, taken join events on events.id = event_id`,
    [id],
  );
  return rows[0];
}

/** Completes the record, settles what becomes of the delivery, and counts for or against the endpoint. */
async function finish(db: Pool, id: string, attempt: Attempt, outcome: Outcome, duration: number) {
  const { attemptId, number, secrets, eventId: event, endpointId: endpoint, url } = attempt;
  const { status, body, error } = { status: null, body: null, error: null, ...outcome };
  const ok = succeeded(outcome);
  const state = ok ? "succeeded" : number < MAX_ATTEMPTS && secrets.length > 0 ? "retrying" : "dead";
  const ms = Math.round(duration);
  const { rows } = await db.query<{ before: boolean; after: boolean }>(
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
       returning old.open_until is not null as before, new.open_until is not null as after
     ), delivery as (
       update deliveries set state = $8, enqueue_at = now() + $9 * interval '1 second'
       -- A worker that was held up can report after another took over. Its failure must not undo that one's success.
       where id = $1 and (state = 'delivering' or $7)
     )
     select before, after from endpoint`,
    [id, attemptId, status, body, error, ms, ok, state, backoff(number), BREAKS_AT],
  );
  // Only the host, because some services put a key into the path. The answer can hold anything, so it stays in the database.
  const facts = { delivery: id, event, endpoint, host: new URL(url).host, number, state, status, error, ms };
  if (ok) log.info("attempt", facts);
  else log.warn("attempt", facts);
  const { before, after } = rows[0] ?? {};
  if (after && !before) log.warn("breaker opened", { endpoint });
  if (before && !after) log.info("breaker closed", { endpoint });
}

/** Sends one delivery and records how it went. The job in the queue holds nothing but its ID. */
export async function deliver(db: Pool, id: string, options?: SendOptions): Promise<void> {
  const attempt = await take(db, id);
  if (!attempt) return;
  const { url, secrets, eventId, type, createdAt, payload } = attempt;
  const head = JSON.stringify({ id: eventId, type, createdAt });
  const started = performance.now();
  const outcome = secrets.length
    ? await send(url, secrets, `${head.slice(0, -1)},"payload":${payload}}`, options)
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
         where state in ('pending', 'retrying') and coalesce(replayed_at, created_at) < now() - interval '3 days'
         for update skip locked
       )) returning id
     )
     insert into delivery_attempts (delivery_id, number, duration_ms, error)
     select id, (select count(*) + 1 from delivery_attempts where delivery_id = late.id), 0,
       'Not sent, because three days had passed'
     from late`,
  );
  return rowCount as number;
}
