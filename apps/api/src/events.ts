import type { Pool } from "@angelia/db";
import { refuse } from "./refuse.ts";

export interface Event {
  id: string;
  type: string;
  createdAt: string;
  /** How many endpoints it goes to. */
  deliveries: number;
}

export type DeliveryState = "pending" | "delivering" | "succeeded" | "retrying" | "dead";

/** An event in the list, with the state of its delivery to each endpoint. */
export interface EventSummary extends Omit<Event, "deliveries"> {
  states: DeliveryState[];
}

export interface Attempt {
  number: number;
  startedAt: string;
  /** Null while it is under way, and for good if the worker crashed. */
  durationMs: number | null;
  status: number | null;
  body: string | null;
  /** Why there was no answer. */
  error: string | null;
}

export interface Delivery {
  id: string;
  state: DeliveryState;
  /** Only while it is retrying. */
  nextAttemptAt: string | null;
  endpoint: { id: string; url: string; enabled: boolean; failing: boolean; deleted: boolean };
  attempts: Attempt[];
}

export interface EventDetail extends Omit<Event, "deliveries"> {
  /** As text, the way it was posted. */
  payload: string;
  deliveries: Delivery[];
}

export interface EventFilter {
  /** An ID, or part of a type or payload. */
  search?: string;
  /** Events with a delivery in one of these. */
  states?: DeliveryState[];
  /** The last ID of the page before. */
  before?: string;
}

export interface EventInput {
  type: string;
  /** The request body as it was sent. Its payload is cut out by Postgres, because parsing it here would round long numbers. */
  body: string;
  idempotencyKey?: string;
}

// What Postgres answers to JSON it cannot take apart: bad text, a \u0000, or nesting beyond its stack.
const UNREADABLE = ["22P02", "22P05", "54001"];

/** Saves the event and its deliveries, all of them or none. With a key that was used before, returns the first event. */
export async function createEvent(
  db: Pool,
  tenantId: string,
  { type, body, idempotencyKey }: EventInput,
): Promise<{ event: Event; replayed: boolean }> {
  // One statement is one transaction. If the same key is being saved right now, the insert waits for that to finish.
  const { rows } = await db
    .query<Event>(
      `with event as (
         insert into events (tenant_id, type, payload, idempotency_key)
         values ($1, $2, $3::json -> 'payload', $4)
         on conflict (tenant_id, idempotency_key) do nothing
         returning id, type, created_at
       ), delivery as (
         insert into deliveries (event_id, endpoint_id)
         select event.id, endpoints.id from event
         join endpoints on tenant_id = $1 and enabled and deleted_at is null
           and (event_types = '{}' or $2 = any(event_types))
         returning id
       )
       select id, type, created_at as "createdAt", (select count(*)::int from delivery) as deliveries from event`,
      [tenantId, type, body, idempotencyKey],
    )
    .catch((error: Error & { code?: string }) => {
      if (!UNREADABLE.includes(error.code ?? "")) throw error;
      throw refuse(400, "The payload cannot be stored. It must not contain \\u0000 or be nested thousands of levels deep");
    });
  if (rows[0]) return { event: rows[0], replayed: false };

  const { rows: earlier } = await db.query<Event>(
    `select id, type, created_at as "createdAt",
       (select count(*)::int from deliveries where event_id = events.id) as deliveries
     from events
     where tenant_id = $1 and idempotency_key = $4 and type = $2 and payload::text = ($3::json -> 'payload')::text`,
    [tenantId, type, body, idempotencyKey],
  );
  if (!earlier[0]) throw refuse(422, "This Idempotency-Key was already used for a different event");
  return { event: earlier[0], replayed: true };
}

const PAGE = 50;

// shortcut: a search reads the tenant's events from the newest on until the page is full, 400 ms for 200,000 that do not
// fit. Index the text once that is too slow.
export async function listEvents(
  db: Pool,
  tenantId: string,
  { search = "", states = [], before }: EventFilter,
): Promise<{ events: EventSummary[]; more: boolean }> {
  const { rows } = await db.query<EventSummary>(
    `select id, type, created_at as "createdAt",
       array(select state from deliveries where event_id = events.id order by id) as states
     from events
     where tenant_id = $1 and ($2::uuid is null or id < $2)
       and ($3 = '' or id::text = lower($3) or strpos(lower(type || ' ' || payload::text), lower($3)) > 0)
       and ($4::text[] = '{}' or exists (select from deliveries where event_id = events.id and state = any($4)))
     order by id desc limit $5`,
    [tenantId, before, search.trim(), states, PAGE + 1],
  );
  return { events: rows.slice(0, PAGE), more: rows.length > PAGE };
}

export async function getEvent(db: Pool, tenantId: string, id: string): Promise<EventDetail | undefined> {
  const { rows } = await db.query<EventDetail>(
    `select id, type, created_at as "createdAt", payload::text as payload,
       (select coalesce(json_agg(json_build_object(
          'id', deliveries.id, 'state', state, 'nextAttemptAt', case when state = 'retrying' then enqueue_at end,
          'endpoint', json_build_object('id', endpoints.id, 'url', url, 'enabled', enabled,
            'failing', open_until is not null, 'deleted', deleted_at is not null),
          'attempts', (select coalesce(json_agg(json_build_object(
             'number', number, 'startedAt', started_at, 'durationMs', duration_ms,
             'status', response_status, 'body', response_body, 'error', error
           ) order by number), '[]') from delivery_attempts where delivery_id = deliveries.id)
        ) order by deliveries.id), '[]')
        from deliveries join endpoints on endpoints.id = endpoint_id where event_id = events.id) as deliveries
     from events where tenant_id = $1 and id = $2`,
    [tenantId, id],
  );
  return rows[0];
}

/** Sends a delivery again, with ten new attempts. One that waits for its next attempt goes out now. */
export async function replay(db: Pool, tenantId: string, id: string): Promise<{ eventId: string } | undefined> {
  const { rows } = await db.query<{ eventId: string; deleted: boolean; done: boolean }>(
    `with found as (
       select deliveries.id, event_id, deleted_at is not null as deleted
       from deliveries join endpoints on endpoints.id = endpoint_id where tenant_id = $1 and deliveries.id = $2
     ), changed as (
       update deliveries set state = 'pending', enqueue_at = now(), replayed_at = now(),
         attempts_before = (select count(*) from delivery_attempts where delivery_id = deliveries.id)
       from found
       where deliveries.id = found.id and not deleted and state in ('succeeded', 'retrying', 'dead')
       returning deliveries.id
     )
     select event_id as "eventId", deleted, exists (select from changed) as done from found`,
    [tenantId, id],
  );
  if (!rows[0]) return undefined;
  const { eventId, deleted, done } = rows[0];
  if (deleted) throw refuse(409, "The endpoint was deleted, so there is nowhere to send it");
  if (!done) throw refuse(409, "It is already on its way");
  return { eventId };
}
