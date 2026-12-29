import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { buildApp } from "../src/app.ts";

let db: Pool;
let app: FastifyInstance;
let key: string;

async function newTenant(): Promise<string> {
  return (await app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Test" } })).json().apiKey;
}

async function endpoint(input: object): Promise<string> {
  const response = await app.inject({
    method: "POST",
    url: "/v1/endpoints",
    payload: { url: "https://example.com/hooks", ...input },
    headers: { authorization: `Bearer ${key}` },
  });
  expect(response.statusCode).toBe(201);
  return response.json().id;
}

/** Takes text as well, to control how the JSON is written. */
function post(body: object | string, idempotencyKey?: string, as = key) {
  const headers: Record<string, string> = { authorization: `Bearer ${as}`, "content-type": "application/json" };
  if (idempotencyKey !== undefined) headers["idempotency-key"] = idempotencyKey;
  return app.inject({
    method: "POST",
    url: "/v1/events",
    payload: typeof body === "string" ? body : JSON.stringify(body),
    headers,
  });
}

async function eventsOf(as = key): Promise<number> {
  const { id } = (await app.inject({ url: "/v1/tenant", headers: { authorization: `Bearer ${as}` } })).json();
  const { rows } = await db.query("select count(*)::int as count from events where tenant_id = $1", [id]);
  return rows[0].count;
}

const order = { type: "order.paid", payload: { order: 1 } };

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
  app = buildApp(db, { allowHttp: false });
});
beforeEach(async () => {
  key = await newTenant();
});
afterAll(async () => {
  await app.close();
  await db.end();
});

test("an event goes to the endpoints that asked for it", async () => {
  const all = await endpoint({});
  const paid = await endpoint({ eventTypes: ["order.sent", "order.paid"] });
  await endpoint({ eventTypes: ["order.sent"] });
  await endpoint({ enabled: false });
  const gone = await endpoint({});
  await app.inject({ method: "DELETE", url: `/v1/endpoints/${gone}`, headers: { authorization: `Bearer ${key}` } });
  const mine = key;
  key = await newTenant();
  await endpoint({});

  const response = await post(order, undefined, mine);
  expect(response.statusCode).toBe(202);
  expect(response.json()).toEqual({
    id: expect.any(String),
    type: "order.paid",
    createdAt: expect.any(String),
    deliveries: 2,
  });
  const { rows } = await db.query("select endpoint_id, state from deliveries where event_id = $1 order by endpoint_id", [
    response.json().id,
  ]);
  expect(rows).toEqual([all, paid].map((id) => ({ endpoint_id: id, state: "pending" })));
});

test("an event nobody asked for is still saved", async () => {
  expect((await post(order)).json()).toMatchObject({ deliveries: 0 });
  expect(await eventsOf()).toBe(1);
});

test("the payload is stored exactly as it was sent", async () => {
  const payload = `{ "z": 1.0,  "a": 12345678901234567890, "e": "\\u00e9", "__proto__": {"b": [ ]} }`;
  const response = await post(`{"payload":${payload} , "type":"order.paid"}`);
  expect(response.statusCode).toBe(202);
  const { rows } = await db.query("select payload::text from events where id = $1", [response.json().id]);
  expect(rows[0].payload).toBe(payload);
});

test("repeating a request returns the first event", async () => {
  await endpoint({});
  const first = await post(order, "order-1");
  // Added later, so it was not part of the first request and does not join the repeat.
  await endpoint({});
  const again = await post(order, "order-1");
  expect(again.statusCode).toBe(202);
  expect(again.json()).toEqual(first.json());
  expect(first.headers).not.toHaveProperty("idempotent-replayed");
  expect(again.headers["idempotent-replayed"]).toBe("true");
  expect(await eventsOf()).toBe(1);
});

test("twenty identical requests at once make one event", async () => {
  await endpoint({});
  const responses = await Promise.all(Array.from({ length: 20 }, () => post(order, "order-1")));
  expect(new Set(responses.map((response) => response.statusCode))).toEqual(new Set([202]));
  expect(new Set(responses.map((response) => response.json().id)).size).toBe(1);
  expect(responses.filter((response) => !response.headers["idempotent-replayed"])).toHaveLength(1);
  expect(await eventsOf()).toBe(1);
});

test("a key cannot be used for a different event", async () => {
  await post(order, "order-1");
  for (const other of [{ ...order, type: "order.sent" }, { ...order, payload: { order: 2 } }]) {
    const response = await post(other, "order-1");
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatch(/already used/);
  }
  expect(await eventsOf()).toBe(1);
});

test("keys belong to a tenant, and events without one are never merged", async () => {
  const other = await newTenant();
  const mine = await post(order, "order-1");
  const theirs = await post(order, "order-1", other);
  expect(theirs.statusCode).toBe(202);
  expect(theirs.json().id).not.toBe(mine.json().id);
  await post(order);
  await post(order);
  expect(await eventsOf()).toBe(3);
  expect(await eventsOf(other)).toBe(1);
});

test("a bad event is refused with a reason and not saved", async () => {
  const bad = [
    "",
    "{",
    "[]",
    {},
    { type: "order.paid" },
    { type: "Order Paid", payload: {} },
    { type: "order.paid", payload: "text" },
    { type: "order.paid", payload: null },
    { type: "order.paid", payload: { text: "\u0000" } },
    `{"type":"order.paid","payload":{"deep":${"[".repeat(32_000)}${"]".repeat(32_000)}}}`,
  ];
  for (const body of bad) {
    const response = await post(body);
    expect(response.statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
    expect(response.json().error).toBeTruthy();
  }
  expect((await post(order, "")).statusCode).toBe(400);
  expect((await post(order, "k".repeat(256))).statusCode).toBe(400);
  expect((await post({ ...order, payload: { text: "a".repeat(64 * 1024) } })).statusCode).toBe(413);
  expect((await post(order, undefined, "ang_wrong")).statusCode).toBe(401);
  expect(await eventsOf()).toBe(0);
});
