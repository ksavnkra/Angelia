import { connect, migrate } from "@angelia/db";
import type { Pool } from "@angelia/db";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { buildApp } from "../src/app.ts";
import { inputProblem } from "../src/endpoints.ts";

let db: Pool;
let app: FastifyInstance;
let key: string;
const tenants: string[] = [];

async function newTenant(): Promise<string> {
  const response = await app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "Test" } });
  expect(response.statusCode).toBe(201);
  tenants.push(response.json().tenant.id);
  return response.json().apiKey;
}

function call(method: InjectOptions["method"], url: string, payload?: object, as = key) {
  return app.inject({ method, url, payload, headers: { authorization: `Bearer ${as}` } });
}

beforeAll(async () => {
  db = connect(process.env.DATABASE_URL);
  await Promise.all([migrate(db), migrate(db)]);
  app = buildApp(db, { allowHttp: false });
});
beforeEach(async () => {
  key = await newTenant();
});
afterAll(async () => {
  await db.query("delete from tenants where id = any($1)", [tenants]);
  await app.close();
  await db.end();
});

test("the key opens the tenant and is not stored", async () => {
  const response = await call("GET", "/v1/tenant");
  expect(response.json()).toMatchObject({ name: "Test" });
  const { rows } = await db.query("select * from api_keys where tenant_id = $1", [response.json().id]);
  expect(rows).toHaveLength(1);
  expect(JSON.stringify(rows)).not.toContain(key);
  expect(rows[0].key_hash).toHaveLength(32);
});

test("nothing opens without a known key", async () => {
  for (const authorization of [undefined, "Bearer ", "Bearer ang_wrong", `Basic ${key}`]) {
    for (const url of ["/v1/tenant", "/v1/endpoints", `/v1/endpoints/${crypto.randomUUID()}/secret`]) {
      const response = await app.inject({ url, headers: authorization ? { authorization } : {} });
      expect(response.statusCode).toBe(401);
    }
  }
});

test("an endpoint can be created, read, changed and deleted", async () => {
  const created = await call("POST", "/v1/endpoints", { url: "https://example.com/hooks" });
  expect(created.statusCode).toBe(201);
  const endpoint = created.json();
  expect(endpoint).toMatchObject({ url: "https://example.com/hooks", eventTypes: [], enabled: true });
  expect(endpoint).not.toHaveProperty("secret");
  const path = `/v1/endpoints/${endpoint.id}`;

  expect((await call("GET", path)).json()).toEqual(endpoint);
  expect((await call("GET", `${path}/secret`)).json().secret).toMatch(/^whsec_[\w-]{43}$/);

  const changed = await call("PATCH", path, { eventTypes: ["invoice.paid"], enabled: false });
  expect(changed.json()).toEqual({ ...endpoint, eventTypes: ["invoice.paid"], enabled: false });
  expect((await call("PATCH", path, { eventTypes: [] })).json()).toMatchObject({ eventTypes: [], enabled: false });
  expect((await call("GET", "/v1/endpoints")).json()).toHaveLength(1);

  expect((await call("DELETE", path)).statusCode).toBe(204);
  expect((await call("GET", "/v1/endpoints")).json()).toEqual([]);
  for (const method of ["GET", "PATCH", "DELETE"] as const) {
    expect((await call(method, path, method === "PATCH" ? {} : undefined)).statusCode).toBe(404);
  }
  expect((await call("GET", `${path}/secret`)).statusCode).toBe(404);
  const { rows } = await db.query("select secret, deleted_at from endpoints where id = $1", [endpoint.id]);
  expect(rows[0].secret).toBeNull();
  expect(rows[0].deleted_at).not.toBeNull();
});

test("an endpoint that keeps failing says so, and starts afresh when it is changed", async () => {
  const { id, failing } = (await call("POST", "/v1/endpoints", { url: "https://example.com/hooks" })).json();
  expect(failing).toBe(false);
  await db.query("update endpoints set failures = 12, open_until = now() where id = $1", [id]);
  expect((await call("GET", "/v1/endpoints")).json()).toMatchObject([{ id, failing: true }]);
  expect((await call("PATCH", `/v1/endpoints/${id}`, { url: "https://example.com/new" })).json()).toMatchObject({ failing: false });
  expect((await db.query("select failures from endpoints where id = $1", [id])).rows).toEqual([{ failures: 0 }]);
});

test("a tenant cannot reach the endpoint of another", async () => {
  const { id } = (await call("POST", "/v1/endpoints", { url: "https://example.com/hooks" })).json();
  const other = await newTenant();
  const path = `/v1/endpoints/${id}`;
  expect((await call("GET", "/v1/endpoints", undefined, other)).json()).toEqual([]);
  expect((await call("GET", path, undefined, other)).statusCode).toBe(404);
  expect((await call("GET", `${path}/secret`, undefined, other)).statusCode).toBe(404);
  expect((await call("PATCH", path, { enabled: false }, other)).statusCode).toBe(404);
  expect((await call("DELETE", path, undefined, other)).statusCode).toBe(404);
  expect((await call("GET", path)).json()).toMatchObject({ enabled: true });
});

test("bad input is refused with a reason", async () => {
  const bad = [
    {},
    { url: "example.com" },
    { url: "http://example.com" },
    { url: "https://example.com", eventTypes: ["Invoice Paid"] },
    { url: "https://example.com", eventTypes: ["a", "a"] },
    { url: `https://example.com/${"a".repeat(2048)}` },
  ];
  for (const payload of bad) {
    const response = await call("POST", "/v1/endpoints", payload);
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toBeTruthy();
  }
  expect((await call("GET", "/v1/endpoints/not-an-id")).statusCode).toBe(400);
  expect((await app.inject({ method: "POST", url: "/v1/tenants", payload: { name: "  " } })).statusCode).toBe(400);
});

test("a problem with the input is named", () => {
  expect(inputProblem({ url: "http://localhost:4000/ok" }, true)).toBeUndefined();
  expect(inputProblem({ url: "http://localhost:4000/ok" }, false)).toMatch(/https/);
  expect(inputProblem({ url: "ftp://example.com" }, true)).toMatch(/https/);
  expect(inputProblem({ url: "https://user:pass@example.com" }, true)).toMatch(/password/);
  expect(inputProblem({ eventTypes: ["order.paid", "Order Paid"] }, true)).toMatch(/"Order Paid"/);
  expect(inputProblem({ enabled: false }, false)).toBeUndefined();
});
