import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createServer as createTcpServer } from "node:net";
import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";
import * as worker from "../src/deliver.ts";
import { send } from "../src/send.ts";

const local = { allowLocal: true };
const deliver = (db: Pool, id: string) => worker.deliver(db, id, local);

let db: Pool;
let base: string;
let answer: (response: ServerResponse, request: IncomingMessage) => void;
let received: { path?: string; headers: IncomingMessage["headers"]; body: string }[];

const receiver = createServer(async (request, response) => {
  let body = "";
  for await (const chunk of request.setEncoding("utf8")) body += chunk;
  received.push({ path: request.url, headers: request.headers, body });
  answer(response, request);
});

/** One event for one endpoint. Returns the delivery's ID. */
async function save({ url = `${base}/hooks`, payload = "{}" } = {}): Promise<string> {
  const { rows } = await db.query(
    `with tenant as (insert into tenants (name) values ('Test') returning id),
          endpoint as (insert into endpoints (tenant_id, url, secret) select id, $1, 'whsec_test' from tenant returning id),
          event as (insert into events (tenant_id, type, payload) select id, 'order.paid', $2 from tenant returning id)
     insert into deliveries (event_id, endpoint_id) select event.id, endpoint.id from event, endpoint returning id`,
    [url, payload],
  );
  return rows[0].id;
}

const stateOf = async (id: string) => (await db.query("select state from deliveries where id = $1", [id])).rows[0].state;
const attemptsOf = async (id: string) =>
  (
    await db.query(
      `select number, response_status as status, response_body as body, error, duration_ms as duration
       from delivery_attempts where delivery_id = $1 order by number`,
      [id],
    )
  ).rows;

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
  await new Promise<void>((resolve) => receiver.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(receiver.address() as AddressInfo).port}`;
});
beforeEach(() => {
  received = [];
  answer = (response) => response.end("ok");
});
afterAll(async () => {
  receiver.closeAllConnections();
  receiver.close();
  await db.end();
});

test("an event arrives as it was posted, signed, and the attempt is on record", async () => {
  const payload = '{ "order": 12345678901234567890, "total": 1.0, "name": "Zoë" }';
  const id = await save({ payload });
  await deliver(db, id);

  expect(received).toHaveLength(1);
  const [{ headers, body, path }] = received as [(typeof received)[0]];
  expect(path).toBe("/hooks");
  expect(headers["content-type"]).toBe("application/json");
  const { rows } = await db.query("select events.id, events.created_at from events join deliveries on event_id = events.id where deliveries.id = $1", [id]);
  expect(body).toBe(`{"id":"${rows[0].id}","type":"order.paid","createdAt":"${rows[0].created_at.toISOString()}","payload":${payload}}`);

  const [, time, sent] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(headers["angelia-signature"] as string) ?? [];
  expect(Math.abs(Number(time) - Date.now() / 1000)).toBeLessThan(5);
  expect(sent).toBe(createHmac("sha256", "whsec_test").update(`${time}.${body}`).digest("hex"));

  expect(await stateOf(id)).toBe("succeeded");
  expect(await attemptsOf(id)).toEqual([{ number: 1, status: 200, body: "ok", error: null, duration: expect.any(Number) }]);
});

test("only 2xx counts, and a redirect is not followed", async () => {
  for (const [status, state] of [[204, "succeeded"], [302, "retrying"], [410, "retrying"], [500, "retrying"]] as const) {
    answer = (response) => response.writeHead(status, { location: `${base}/elsewhere` }).end();
    const id = await save();
    await deliver(db, id);
    expect(await stateOf(id)).toBe(state);
    expect(await attemptsOf(id)).toMatchObject([{ status, error: null }]);
  }
  expect(received.map(({ path }) => path)).toEqual(Array(4).fill("/hooks"));
});

test("no answer at all is a failure with a reason", async () => {
  const closed = await save({ url: "http://127.0.0.1:1/" });
  await deliver(db, closed);
  expect(await stateOf(closed)).toBe("retrying");
  expect(await attemptsOf(closed)).toMatchObject([{ status: null, error: "connect ECONNREFUSED 127.0.0.1:1" }]);

  answer = (response) => response.destroy();
  const cut = await save();
  await deliver(db, cut);
  expect(await attemptsOf(cut)).toMatchObject([{ status: null, error: "socket hang up" }]);
});

test("a receiver that hangs is given up", async () => {
  answer = () => {};
  expect(await send(base, ["s"], "{}", { ...local, limits: { connect: 1000, total: 100 } })).toEqual({ error: "No answer within 0.1 seconds" });

  // Takes the connection and never answers the TLS greeting.
  const silent = createTcpServer(() => {}).listen(0, "127.0.0.1");
  await new Promise((resolve) => silent.once("listening", resolve));
  const { port } = silent.address() as AddressInfo;
  // Capitals, because an address is kept as it was typed.
  expect(await send(`HTTPS://127.0.0.1:${port}`, ["s"], "{}", { ...local, limits: { connect: 100, total: 1000 } })).toEqual({
    error: "No connection within 0.1 seconds",
  });
  silent.close();
});

test("an answer that never ends counts by its status", async () => {
  answer = (response) => response.writeHead(200).write("so far");
  expect(await send(base, ["s"], "{}", { ...local, limits: { connect: 1000, total: 150 } })).toEqual({ status: 200, body: "so far" });
});

test("a long answer is cut, and one that Postgres cannot store is made to fit", async () => {
  answer = (response) => {
    response.write("\0é");
    // Never stops by itself.
    const more = () => {
      while (!response.destroyed && response.write("é".repeat(5000)));
      if (!response.destroyed) response.once("drain", more);
    };
    more();
  };
  const id = await save();
  await deliver(db, id);
  expect(await stateOf(id)).toBe("succeeded");
  const [{ body }] = await attemptsOf(id);
  // 4096 bytes: the zero, then whole letters of two bytes each.
  expect(body).toBe(`\uFFFD${"é".repeat(2047)}`);
});

test("a delivery is sent once, however many jobs there are for it", async () => {
  const id = await save();
  await Promise.all([deliver(db, id), deliver(db, id), deliver(db, id)]);
  await deliver(db, id);
  expect(received).toHaveLength(1);
  expect(await attemptsOf(id)).toHaveLength(1);
});

test("after a crash it is sent again, and the attempt cut short stays on record", async () => {
  const id = await save();
  await db.query("insert into delivery_attempts (delivery_id, number) values ($1, 1)", [id]);
  await deliver(db, id);
  expect(await attemptsOf(id)).toMatchObject([
    { number: 1, status: null, error: null, duration: null },
    { number: 2, status: 200 },
  ]);
});

test("the late failure of a worker that was held up does not undo a success", async () => {
  const id = await save();
  answer = (response) => {
    // Meanwhile another worker delivers it.
    void db.query("update deliveries set state = 'succeeded' where id = $1", [id]).then(() => response.writeHead(500).end());
  };
  await deliver(db, id);
  expect(await attemptsOf(id)).toMatchObject([{ status: 500 }]);
  expect(await stateOf(id)).toBe("succeeded");
});

test("nothing goes to an endpoint that was paused or deleted in the meantime", async () => {
  const paused = await save();
  await db.query("update endpoints set enabled = false from deliveries where endpoint_id = endpoints.id and deliveries.id = $1", [paused]);
  await deliver(db, paused);
  expect(await stateOf(paused)).toBe("pending");
  expect(await attemptsOf(paused)).toEqual([]);

  const deleted = await save();
  await db.query("update endpoints set secret = null, deleted_at = now(), enabled = false from deliveries where endpoint_id = endpoints.id and deliveries.id = $1", [deleted]);
  await deliver(db, deleted);
  expect(await stateOf(deleted)).toBe("dead");
  expect(await attemptsOf(deleted)).toMatchObject([{ status: null, error: "Not sent, because the endpoint was deleted" }]);
  expect(received).toEqual([]);
});

test("while secrets are being changed, both sign. After that only the new one", async () => {
  const id = await save();
  const change = (until: string) =>
    db.query(`update endpoints set old_secret = 'whsec_old', old_secret_until = now() + $2::interval from deliveries where endpoint_id = endpoints.id and deliveries.id = $1`, [id, until]);
  await change("1 minute");
  await deliver(db, id);
  await change("-1 minute");
  await db.query("update deliveries set state = 'pending' where id = $1", [id]);
  await deliver(db, id);

  const signed = received.map(({ headers, body }) => {
    const [time, ...sent] = (headers["angelia-signature"] as string).split(",");
    const by = (secret: string) => `v1=${createHmac("sha256", secret).update(`${time?.slice(2)}.${body}`).digest("hex")}`;
    return sent.map((one) => ["whsec_test", "whsec_old"].find((secret) => by(secret) === one));
  });
  expect(signed).toEqual([["whsec_test", "whsec_old"], ["whsec_test"]]);
});

test("nothing is sent into the own network, by address or by name", async () => {
  const port = new URL(base).port;
  for (const host of ["127.0.0.1", "localhost", "2130706433", "0x7f.1", "[::1]", "[::ffff:127.0.0.1]", "0.0.0.0"]) {
    const id = await save({ url: `http://${host}:${port}/hooks` });
    await worker.deliver(db, id);
    expect(await attemptsOf(id)).toMatchObject([{ status: null, error: expect.stringMatching(/^Not sent, because .+ is not on the public internet$/) }]);
    expect(await stateOf(id)).toBe("retrying");
  }
  expect(received).toEqual([]);
});

test("the log tells every attempt, without the secret, the path, the payload or the answer", async () => {
  vi.stubEnv("LOG_LEVEL", "info");
  const lines: string[] = [];
  const write = vi.spyOn(process.stdout, "write").mockImplementation((text) => lines.push(String(text)) > 0);
  answer = (response) => response.writeHead(500).end("ANSWER");
  const id = await save({ url: `${base}/PATH?key=QUERY`, payload: '{"card":"PAYLOAD"}' });
  await db.query("update endpoints set failures = 9 from deliveries where endpoint_id = endpoints.id and deliveries.id = $1", [id]);
  await deliver(db, id);
  answer = (response) => response.end("ANSWER");
  await db.query("update deliveries set state = 'pending' where id = $1", [id]);
  await deliver(db, id);
  write.mockRestore();
  vi.unstubAllEnvs();

  const facts = { delivery: id, host: new URL(base).host, event: expect.any(String), endpoint: expect.any(String), ms: expect.any(Number) };
  expect(lines.map((line) => JSON.parse(line))).toMatchObject([
    { level: 40, msg: "attempt", ...facts, number: 1, state: "retrying", status: 500 },
    { level: 40, msg: "breaker opened" },
    { level: 30, msg: "attempt", ...facts, number: 2, state: "succeeded", status: 200 },
    { level: 30, msg: "breaker closed" },
  ]);
  expect(lines.join("")).not.toMatch(/whsec|PATH|QUERY|PAYLOAD|ANSWER/);
});
