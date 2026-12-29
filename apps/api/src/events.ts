import type { Pool } from "@angelia/db";

export interface Event {
  id: string;
  type: string;
  createdAt: string;
  /** How many endpoints it goes to. */
  deliveries: number;
}

export interface EventInput {
  type: string;
  /** The request body as it was sent. Its payload is cut out by Postgres, because parsing it here would round long numbers. */
  body: string;
  idempotencyKey?: string;
}

const refuse = (statusCode: number, message: string) => Object.assign(new Error(message), { statusCode });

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
