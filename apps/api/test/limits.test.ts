import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { InjectOptions } from "fastify";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { buildApp } from "../src/app.ts";
import { limiter } from "../src/limit.ts";

let db: Pool;
let app: ReturnType<typeof buildApp> | undefined;

/** An app with these settings, a workspace in it, and a way to call it. */
async function start(options: Partial<Parameters<typeof buildApp>[1]> = {}) {
  const made = (app = buildApp(db, { allowHttp: false, ...options }));
  const key = (await made.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Test" } })).json().apiKey;
  const call = (method: InjectOptions["method"], url: string, payload?: object) =>
    made.inject({ method, url, payload, headers: { authorization: `Bearer ${key}` } });
  return { app: made, key, call };
}

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await migrate(db);
});
afterEach(async () => {
  await app?.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => db.end());

test("each key is counted by itself, until the window is over", () => {
  vi.useFakeTimers();
  const limit = limiter(2, 60);
  expect([limit("a"), limit("a"), limit("a"), limit("b")]).toEqual([0, 0, 60, 0]);
  vi.advanceTimersByTime(45_500);
  expect(limit("a")).toBe(15);
  vi.advanceTimersByTime(14_500);
  expect(limit("a")).toBe(0);
});

test("a tenant that posts too much is told when to come back", async () => {
  const { app, call } = await start({ eventsPerMinute: 2 });
  const post = () => call("POST", "/v1/events", { type: "a", payload: {} });
  expect([(await post()).statusCode, (await post()).statusCode]).toEqual([202, 202]);
  const refused = await post();
  expect(refused.statusCode).toBe(429);
  expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
  expect((await call("POST", `/v1/deliveries/${crypto.randomUUID()}/replay`)).statusCode).toBe(429);
  // It can still look, and nobody else is affected.
  expect((await call("GET", "/v1/events")).json().events).toHaveLength(2);
  const other = (await app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Other" } })).json().apiKey;
  const theirs = await app.inject({ method: "POST", url: "/v1/events", payload: { type: "a", payload: {} }, headers: { authorization: `Bearer ${other}` } });
  expect(theirs.statusCode).toBe(202);
});

test("one address can create only so many workspaces", async () => {
  const { app } = await start({ workspacesPerHour: 2 });
  const create = (from: string) =>
    app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Test" }, headers: { "x-forwarded-for": from } }).then(({ statusCode }) => statusCode);
  expect([await create("9.9.9.9"), await create("9.9.9.9"), await create("9.9.9.9"), await create("8.8.4.4")]).toEqual([201, 201, 429, 201]);
});

test("a workspace can have 50 endpoints", async () => {
  const { call } = await start();
  const add = () => call("POST", "/v1/endpoints", { url: "https://example.com/hooks" });
  for (let i = 0; i < 50; i++) expect((await add()).statusCode).toBe(201);
  expect((await add()).statusCode).toBe(409);
  const [{ id }] = (await call("GET", "/v1/endpoints")).json();
  await call("DELETE", `/v1/endpoints/${id}`);
  expect((await add()).statusCode).toBe(201);
});

test("a new secret comes with a day in which the old one signs too", async () => {
  const { call } = await start();
  const { id } = (await call("POST", "/v1/endpoints", { url: "https://example.com/hooks" })).json();
  const path = `/v1/endpoints/${id}/secret`;
  const first = (await call("GET", path)).json();
  expect(first).toEqual({ secret: expect.stringMatching(/^whsec_/), oldUntil: null });

  const rotated = await call("POST", `${path}/rotate`);
  expect(rotated.headers["cache-control"]).toBe("no-store");
  const second = rotated.json();
  expect(second.secret).not.toBe(first.secret);
  expect(Date.parse(second.oldUntil) - Date.now()).toBeGreaterThan(86_000_000);
  expect((await call("GET", path)).json()).toEqual(second);
  const secrets = async () => (await db.query("select secret, old_secret from endpoints where id = $1", [id])).rows[0];
  expect(await secrets()).toEqual({ secret: second.secret, old_secret: first.secret });

  await db.query("update endpoints set old_secret_until = now() where id = $1", [id]);
  expect((await call("GET", path)).json()).toEqual({ secret: second.secret, oldUntil: null });
  await call("POST", `${path}/rotate`);
  expect((await secrets()).old_secret).toBe(second.secret);

  await call("DELETE", `/v1/endpoints/${id}`);
  expect(await secrets()).toEqual({ secret: null, old_secret: null });
  expect((await call("POST", `${path}/rotate`)).statusCode).toBe(404);
});

test("a page at another address may use the API, if it is the one in the settings", async () => {
  const { app, call } = await start({ webOrigin: "https://angelia.example" });
  const asked = await app.inject({ method: "OPTIONS", url: "/v1/events/some/where" });
  expect(asked.statusCode).toBe(204);
  expect(asked.headers["access-control-allow-origin"]).toBe("https://angelia.example");
  expect(asked.headers["access-control-allow-headers"]).toContain("authorization");
  expect((await call("GET", "/v1/tenant")).headers["access-control-allow-origin"]).toBe("https://angelia.example");
  await app.close();
  expect((await (await start()).call("GET", "/v1/tenant")).headers).not.toHaveProperty("access-control-allow-origin");
});

test("the log has one line for each request, and nothing secret in it", async () => {
  const lines: string[] = [];
  const { app, key, call } = await start({ log: { level: "info", stream: { write: (line) => void lines.push(line) } } });
  const { id: endpoint } = (await call("POST", "/v1/endpoints", { url: "https://example.com/PATH" })).json();
  const secret = (await call("GET", `/v1/endpoints/${endpoint}/secret`)).json().secret;
  const { id: event } = (await call("POST", "/v1/events", { type: "order.paid", payload: { card: "PAYLOAD" } })).json();
  await call("GET", "/v1/events?search=PAYLOAD");
  await app.inject({ url: "/v1/tenant", headers: { authorization: "Bearer ang_WRONG" } });

  const seen = lines.map((line) => JSON.parse(line)).filter(({ msg }) => msg === "request");
  const tenant = expect.any(String);
  expect(seen).toMatchObject([
    { method: "POST", path: "/v1/tenants", status: 201, tenant },
    { method: "POST", path: "/v1/endpoints", status: 201, tenant, endpoint },
    { method: "GET", path: `/v1/endpoints/${endpoint}/secret`, status: 200, tenant },
    { method: "POST", path: "/v1/events", status: 202, tenant, event, deliveries: 1 },
    { method: "GET", path: "/v1/events", status: 200, tenant },
    { method: "GET", path: "/v1/tenant", status: 401 },
  ]);
  for (const hidden of [key, secret, "PAYLOAD", "PATH", "ang_WRONG"]) expect(lines.join("")).not.toContain(hidden);
});
