import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { Queue } from "bullmq";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { replay } from "../../api/src/events.ts";
import { MAX_ATTEMPTS } from "../src/backoff.ts";
import { deliver, giveUp } from "../src/deliver.ts";
import { PER_ENDPOINT, relay } from "../src/relay.ts";
import { pass } from "./clock.ts";

let db: Pool;
let url: string;
let status: number;
let received: number;

const receiver = createServer((request, response) => {
  received++;
  request.resume().on("end", () => response.writeHead(status).end());
});

/** Saves events for one endpoint. */
async function save(count: number): Promise<void> {
  await db.query(
    `with tenant as (insert into tenants (name) values ('Test') returning id),
          endpoint as (insert into endpoints (tenant_id, url, secret) select id, $1, 'whsec_test' from tenant returning id),
          event as (insert into events (tenant_id, type, payload) select id, 'a', '{}' from tenant, generate_series(1, $2) returning id)
     insert into deliveries (event_id, endpoint_id) select event.id, endpoint.id from event, endpoint`,
    [url, count],
  );
}

/** One round of the worker: sends everything the relay offers right now, and returns how many that were. */
async function round(): Promise<number> {
  const ids: string[] = [];
  const queue = { addBulk: async (jobs: { opts: { jobId: string } }[]) => ids.push(...jobs.map(({ opts }) => opts.jobId)) };
  await relay(db, queue as unknown as Queue);
  await Promise.all(ids.map((id) => deliver(db, id, { allowLocal: true })));
  return ids.length;
}

async function states(): Promise<Record<string, number>> {
  const { rows } = await db.query("select state, count(*)::int as count from deliveries group by state");
  return Object.fromEntries(rows.map(({ state, count }) => [state, count]));
}

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}/`;
});
beforeEach(async () => {
  await db.query("delete from tenants");
  status = 500;
  received = 0;
});
afterEach(() => void vi.restoreAllMocks());
afterAll(async () => {
  receiver.close();
  await db.end();
});

test("it waits three times as long after every failure, and is dead after the last", async () => {
  // The longest wait there can be. Any other share of it is as likely.
  vi.spyOn(Math, "random").mockReturnValue(1);
  await save(1);
  expect(await round()).toBe(1);
  let total = 0;
  for (const wait of [10, 30, 90, 270, 810, 2430, 7290, 21_870, 65_610]) {
    expect(await states()).toEqual({ retrying: 1 });
    await pass(db, wait - 5);
    expect(await round()).toBe(0);
    await pass(db, 5);
    expect(await round()).toBe(1);
    total += wait;
  }
  expect(total / 3600).toBeCloseTo(27.3, 1);
  expect(received).toBe(MAX_ATTEMPTS);
  expect(await states()).toEqual({ dead: 1 });
  await pass(db, 1_000_000);
  expect(await round()).toBe(0);
});

test("deliveries that failed together do not come back together", async () => {
  await save(PER_ENDPOINT - 1);
  await round();
  const { rows } = await db.query("select extract(epoch from enqueue_at - now())::float as wait from deliveries");
  expect(new Set(rows.map(({ wait }) => wait)).size).toBe(rows.length);
  for (const { wait } of rows) expect(wait).toBeLessThanOrEqual(10);
});

test("a success on a later attempt ends it", async () => {
  await save(1);
  await round();
  status = 200;
  await pass(db, 10);
  expect(await round()).toBe(1);
  expect(await states()).toEqual({ succeeded: 1 });
  const { rows } = await db.query("select number, response_status from delivery_attempts order by number");
  expect(rows).toEqual([{ number: 1, response_status: 500 }, { number: 2, response_status: 200 }]);
});

test("an endpoint that keeps failing is tried once a minute, until it works", async () => {
  await save(30);
  expect(await round()).toBe(PER_ENDPOINT);
  // The breaker is open. The others wait, and it costs them no attempt.
  expect(await round()).toBe(0);
  await pass(db, 59);
  expect(await round()).toBe(0);
  await pass(db, 1);
  expect(await round()).toBe(1);
  expect(await round()).toBe(0);
  const { rows } = await db.query("select count(*)::int as untried from deliveries where not exists (select from delivery_attempts where delivery_id = deliveries.id)");
  expect(rows[0].untried).toBeGreaterThanOrEqual(19);

  status = 200;
  await pass(db, 60);
  expect(await round()).toBe(1);
  // One success, and it gets the full number again.
  expect(await round()).toBe(PER_ENDPOINT);
  while ((await round()) > 0);
  await pass(db, 60);
  while ((await round()) > 0);
  expect(await states()).toEqual({ succeeded: 30 });
});

test("failures must come in a row to open the breaker, and only at that endpoint", async () => {
  await save(PER_ENDPOINT - 1);
  await round();
  status = 200;
  await pass(db, 10);
  await round();
  status = 500;
  await db.query("update deliveries set state = 'pending', enqueue_at = now()");
  await round();
  const open = "select count(*)::int as open from endpoints where open_until is not null";
  expect((await db.query(open)).rows).toEqual([{ open: 0 }]);

  await db.query("delete from tenants");
  await save(PER_ENDPOINT);
  await round();
  expect((await db.query(open)).rows).toEqual([{ open: 1 }]);
  await save(3);
  expect(await round()).toBe(3);
});

test("what still waits after three days is given up, and says so", async () => {
  await save(PER_ENDPOINT + 5);
  await round();
  await pass(db, 3 * 86_400 - 60);
  expect(await giveUp(db)).toBe(0);
  await pass(db, 60);
  expect(await giveUp(db)).toBe(PER_ENDPOINT + 5);
  expect(await giveUp(db)).toBe(0);
  expect(await states()).toEqual({ dead: PER_ENDPOINT + 5 });
  const { rows } = await db.query("select number, count(*)::int as count from delivery_attempts where error = 'Not sent, because three days had passed' group by number order by number");
  expect(rows).toEqual([{ number: 1, count: 5 }, { number: 2, count: PER_ENDPOINT }]);
});

test("a replay gets ten new attempts and three new days, and keeps the earlier ones on record", async () => {
  vi.spyOn(Math, "random").mockReturnValue(1);
  await save(1);
  const replayIt = async () => {
    const { rows } = await db.query("select deliveries.id, tenant_id from deliveries join endpoints on endpoints.id = endpoint_id");
    return replay(db, rows[0].tenant_id, rows[0].id);
  };
  const runOut = async () => {
    while ((await states()).dead === undefined) {
      await pass(db, 70_000);
      await round();
    }
  };
  await runOut();
  expect(received).toBe(MAX_ATTEMPTS);
  await pass(db, 4 * 86_400);

  expect(await replayIt()).toBeDefined();
  expect(await giveUp(db)).toBe(0);
  await round();
  expect(await states()).toEqual({ retrying: 1 });
  // The first wait again, not the eleventh.
  const { rows } = await db.query("select extract(epoch from enqueue_at - now())::float as wait from deliveries");
  expect(rows[0].wait).toBeLessThanOrEqual(10);
  await runOut();
  expect(received).toBe(2 * MAX_ATTEMPTS);

  status = 200;
  await replayIt();
  await pass(db, 60);
  await round();
  expect(await states()).toEqual({ succeeded: 1 });
  const { rows: numbers } = await db.query("select array_agg(number order by number) as all from delivery_attempts");
  expect(numbers[0].all).toEqual(Array.from({ length: 2 * MAX_ATTEMPTS + 1 }, (_, i) => i + 1));
});
