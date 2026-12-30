import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { buildApp } from "../src/app.ts";

let db: Pool;
let app: FastifyInstance;
let key: string;

const newTenant = async (): Promise<string> =>
  (await app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Test" } })).json().apiKey;

const call = (method: InjectOptions["method"], url: string, payload?: object, as = key) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${as}` } });

const post = async (type: string, payload: object = {}): Promise<string> =>
  (await call("POST", "/v1/events", { type, payload })).json().id;

const ids = async (query = "") =>
  (await call("GET", `/v1/events${query}`)).json().events.map(({ id }: { id: string }) => id);

/** Puts the deliveries of an event in a state, as the worker would. */
const settle = (event: string, state: string) =>
  db.query("update deliveries set state = $2 where event_id = $1 returning id", [event, state]).then(({ rows }) => rows[0].id);

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
  app = buildApp(db, { allowHttp: false });
});
beforeEach(async () => {
  key = await newTenant();
  await call("POST", "/v1/endpoints", { url: "https://example.com/hooks" });
});
afterAll(async () => {
  await app.close();
  await db.end();
});

test("events are listed newest first, page by page", async () => {
  const posted: string[] = [];
  for (let i = 0; i < 52; i++) posted.unshift(await post("order.paid"));
  const first = (await call("GET", "/v1/events")).json();
  expect(first.more).toBe(true);
  expect(first.events[0]).toEqual({ id: posted[0], type: "order.paid", createdAt: expect.any(String), states: ["pending"] });
  const last = first.events.at(-1).id;
  const second = (await call("GET", `/v1/events?before=${last}`)).json();
  expect(second.more).toBe(false);
  expect([...first.events, ...second.events].map(({ id }) => id)).toEqual(posted);
});

test("events are found by ID, by type and by what is in the payload", async () => {
  const paid = await post("order.paid", { customer: "Zoë 100%" });
  const sent = await post("order.sent");
  expect(await ids(`?search=${paid.toUpperCase()}`)).toEqual([paid]);
  expect(await ids("?search=Order.s")).toEqual([sent]);
  expect(await ids(`?search=${encodeURIComponent(" zoë 100% ")}`)).toEqual([paid]);
  // Not a pattern: these would match everything in a "like".
  expect(await ids("?search=_____")).toEqual([]);
  expect((await call("GET", "/v1/events?search=%00")).statusCode).toBe(400);
});

test("events are found by the state of their deliveries", async () => {
  const [dead, retrying, pending] = [await post("a"), await post("b"), await post("c")];
  await settle(dead, "dead");
  await settle(retrying, "retrying");
  expect(await ids("?state=dead")).toEqual([dead]);
  expect(await ids("?state=pending&state=retrying")).toEqual([pending, retrying]);
  expect((await call("GET", "/v1/events?state=lost")).statusCode).toBe(400);
});

test("an event shows its payload as it was posted, and every attempt", async () => {
  const payload = '{ "order": 12345678901234567890, "total": 1.0 }';
  const headers = { authorization: `Bearer ${key}`, "content-type": "application/json" };
  const body = `{"type":"order.paid","payload":${payload}}`;
  const { id } = (await app.inject({ method: "POST", url: "/v1/events", headers, payload: body })).json();
  const delivery = await settle(id, "retrying");
  await db.query(
    `insert into delivery_attempts (delivery_id, number, duration_ms, response_status, response_body, error)
     values ($1, 2, 7, null, null, 'socket hang up'), ($1, 1, 12, 503, 'busy', null)`,
    [delivery],
  );
  expect((await call("GET", `/v1/events/${id}`)).json()).toEqual({
    id,
    type: "order.paid",
    createdAt: expect.any(String),
    payload,
    deliveries: [
      {
        id: delivery,
        state: "retrying",
        nextAttemptAt: expect.any(String),
        endpoint: { id: expect.any(String), url: "https://example.com/hooks", enabled: true, failing: false, deleted: false },
        attempts: [
          { number: 1, startedAt: expect.any(String), durationMs: 12, status: 503, body: "busy", error: null },
          { number: 2, startedAt: expect.any(String), durationMs: 7, status: null, body: null, error: "socket hang up" },
        ],
      },
    ],
  });
});

test("a delivery that is dead can be sent again, one under way cannot", async () => {
  const event = await post("order.paid");
  const delivery = await settle(event, "dead");
  const path = `/v1/deliveries/${delivery}/replay`;
  const replayed = await call("POST", path);
  expect(replayed.statusCode).toBe(202);
  expect(replayed.json()).toEqual({ eventId: event });
  expect((await call("GET", `/v1/events/${event}`)).json().deliveries[0].state).toBe("pending");
  expect((await call("POST", path)).statusCode).toBe(409);

  await settle(event, "dead");
  const [{ id }] = (await call("GET", "/v1/endpoints")).json();
  await call("DELETE", `/v1/endpoints/${id}`);
  expect((await call("POST", path)).json()).toEqual({ error: "The endpoint was deleted, so there is nowhere to send it" });
  expect((await call("GET", `/v1/events/${event}`)).json().deliveries[0]).toMatchObject({ state: "dead", endpoint: { deleted: true } });
});

test("a tenant sees and replays only its own", async () => {
  const event = await post("order.paid", { secret: "mine" });
  const delivery = await settle(event, "dead");
  const other = await newTenant();
  expect((await call("GET", "/v1/events?search=mine", undefined, other)).json()).toEqual({ events: [], more: false });
  expect((await call("GET", `/v1/events/${event}`, undefined, other)).statusCode).toBe(404);
  expect((await call("POST", `/v1/deliveries/${delivery}/replay`, undefined, other)).statusCode).toBe(404);
  expect((await call("GET", `/v1/events/${event}`)).json().deliveries[0].state).toBe("dead");
});
