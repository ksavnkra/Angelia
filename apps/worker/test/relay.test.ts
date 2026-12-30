import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { Queue } from "bullmq";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { openQueue, PER_ENDPOINT, relay } from "../src/relay.ts";

let db: Pool;
let redis: Redis;
let queue: Queue;

/** Saves events the way the API does: with a delivery each to every one of the endpoints. */
async function saveDeliveries(count: number, endpoints = 1): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `with tenant as (insert into tenants (name) values ('Test') returning id),
          endpoint as (insert into endpoints (tenant_id, url, secret) select id, 'https://example.com', 's' from tenant, generate_series(1, $2) returning id),
          event as (insert into events (tenant_id, type, payload) select id, 'a', '{}' from tenant, generate_series(1, $1) returning id)
     insert into deliveries (event_id, endpoint_id) select event.id, endpoint.id from event, endpoint returning id`,
    [count, endpoints],
  );
  return rows.map((row) => row.id).sort();
}

async function relayAll(to = queue): Promise<number> {
  let total = 0;
  for (let moved; (moved = await relay(db, to)) > 0; ) total += moved;
  return total;
}

const queued = async () => (await queue.getWaiting()).map((job) => job.id).sort();
const aMinutePasses = () => db.query("update deliveries set enqueue_at = enqueue_at - interval '1 minute'");

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
  redis = new Redis(process.env.REDIS_URL as string);
  // These tests empty the database they are given, so it must not be the one used for development.
  expect(redis.options.db).toBe(1);
  queue = openQueue(redis);
  await queue.waitUntilReady();
});
beforeEach(async () => {
  await db.query("delete from tenants");
  await redis.flushdb();
});
afterAll(async () => {
  await queue.close();
  redis.disconnect();
  await db.end();
});

test("each delivery is queued once", async () => {
  const ids = await saveDeliveries(3);
  expect(await relayAll()).toBe(3);
  expect(await relayAll()).toBe(0);
  expect(await queued()).toEqual(ids);
});

test("relays running side by side do not take the same delivery", async () => {
  const ids = await saveDeliveries(5, 400);
  const totals = await Promise.all([relayAll(), relayAll(), relayAll()]);
  expect(totals.reduce((a, b) => a + b)).toBe(2000);
  expect(await queued()).toEqual(ids);
});

test("what Redis loses is queued again", async () => {
  const ids = await saveDeliveries(3);
  await relayAll();
  await redis.flushdb();
  expect(await queued()).toEqual([]);
  await aMinutePasses();
  await relayAll();
  expect(await queued()).toEqual(ids);
});

test("offering a delivery that is still queued changes nothing", async () => {
  const ids = await saveDeliveries(3);
  await relayAll();
  await aMinutePasses();
  expect(await relayAll()).toBe(3);
  expect(await queued()).toEqual(ids);
});

test("an endpoint has a limited number under way, and does not hold up another", async () => {
  await saveDeliveries(PER_ENDPOINT + 5);
  const others = await saveDeliveries(3);
  expect(await relayAll()).toBe(PER_ENDPOINT + 3);
  expect(await queued()).toEqual(expect.arrayContaining(others));
  // Being sent still counts, and being finished no longer does.
  await db.query("update deliveries set state = 'delivering' where enqueue_at > now()");
  expect(await relayAll()).toBe(0);
  await db.query("update deliveries set state = 'succeeded' where id in (select id from deliveries where state = 'delivering' limit 2)");
  const { rows } = await db.query("select count(*)::int as free from deliveries where state = 'succeeded' and not id = any($1)", [others]);
  expect(await relayAll()).toBe(rows[0].free);
});

test("what a crashed worker had taken is offered again after a minute", async () => {
  await saveDeliveries(1);
  await relayAll();
  await redis.flushdb();
  await db.query("update deliveries set state = 'delivering'");
  expect(await relayAll()).toBe(0);
  await aMinutePasses();
  expect(await relayAll()).toBe(1);
  expect((await db.query("select state from deliveries")).rows).toEqual([{ state: "pending" }]);
});

test("a paused endpoint gets nothing until it receives again", async () => {
  await saveDeliveries(2);
  await db.query("update endpoints set enabled = false");
  expect(await relayAll()).toBe(0);
  await db.query("update endpoints set enabled = true");
  expect(await relayAll()).toBe(2);
});

test("a finished delivery is not offered again", async () => {
  await saveDeliveries(1);
  await db.query("update deliveries set state = 'succeeded'");
  expect(await relayAll()).toBe(0);
});

test("while Redis is away deliveries wait, and go out when it is back", async () => {
  const ids = await saveDeliveries(3);
  const lost = new Redis(process.env.REDIS_URL as string, { enableOfflineQueue: false, retryStrategy: () => null });
  const away = openQueue(lost);
  away.on("error", () => {});
  await away.waitUntilReady();
  lost.disconnect();
  await expect(relay(db, away)).rejects.toThrow();
  await away.close().catch(() => {});

  expect(await queued()).toEqual([]);
  // Without waiting for the minute.
  await relayAll();
  expect(await queued()).toEqual(ids);
});
