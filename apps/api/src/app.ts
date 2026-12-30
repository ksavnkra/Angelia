import { randomUUID } from "node:crypto";
import type { Pool } from "@angelia/db";
import Fastify, { LogController } from "fastify";
import type { FastifyInstance, FastifyReply } from "fastify";
import {
  createEndpoint,
  deleteEndpoint,
  getEndpoint,
  getSecret,
  inputProblem,
  listEndpoints,
  rotateSecret,
  updateEndpoint,
} from "./endpoints.ts";
import type { EndpointInput } from "./endpoints.ts";
import { createEvent, getEvent, listEvents, replay } from "./events.ts";
import type { DeliveryState } from "./events.ts";
import { limiter } from "./limit.ts";
import { createTenant, findTenant } from "./tenants.ts";
import type { Tenant } from "./tenants.ts";

declare module "fastify" {
  interface FastifyRequest {
    tenant: Tenant;
    /** The body as it was sent. Only on the route that takes events. */
    rawBody: string;
    /** What the line in the log says besides the usual. */
    facts: Record<string, unknown>;
  }
}

export interface AppOptions {
  /** Development only: endpoints may use plain http. */
  allowHttp: boolean;
  /** What one tenant may post or replay in a minute. */
  eventsPerMinute?: number;
  /** What one address may create in an hour. */
  workspacesPerHour?: number;
  /** Where the page is, if not at the same address as this. */
  webOrigin?: string;
  /** From which level on to write a log, and where to if not stdout. There is none without this. */
  log?: { level: string; stream?: { write: (line: string) => void } };
}

const endpointFields = {
  url: { type: "string", maxLength: 2048 },
  eventTypes: {
    type: "array",
    maxItems: 50,
    uniqueItems: true,
    items: { type: "string", maxLength: 100 },
  },
  enabled: { type: "boolean" },
};
const byId = { type: "object", properties: { id: { type: "string", format: "uuid" } } };
const notFound = { error: "No such endpoint" };
/** What Postgres answers to text with a zero character in it. */
const NO_ZEROS = "22021";

function tooMany(reply: FastifyReply, wait: number) {
  return reply.code(429).header("retry-after", wait).send({ error: `Too many requests. Try again in ${wait} seconds` });
}

export function buildApp(
  db: Pool,
  { allowHttp, eventsPerMinute = Infinity, workspacesPerHour = Infinity, webOrigin, log }: AppOptions,
): FastifyInstance {
  const app = Fastify({
    bodyLimit: 64 * 1024,
    logger: log ? { ...log, base: { name: "api" } } : false,
    genReqId: () => randomUUID(),
    // One line when the answer is out says more than the usual two, see below.
    logController: new LogController({ disableRequestLogging: true }),
    // Caddy says who asked. Nobody else can reach this port in production.
    trustProxy: ["loopback", "uniquelocal"],
  });
  const eventLimit = limiter(eventsPerMinute, 60);
  const workspaceLimit = limiter(workspacesPerHour, 3600);

  app.decorateRequest("facts");
  app.addHook("onRequest", async (request, reply) => {
    request.facts = {};
    if (!webOrigin) return;
    reply.headers({ "access-control-allow-origin": webOrigin, "access-control-expose-headers": "retry-after" });
    if (request.method !== "OPTIONS") return;
    return reply
      .code(204)
      .headers({
        "access-control-allow-methods": "GET, POST, PATCH, DELETE",
        "access-control-allow-headers": "authorization, content-type, idempotency-key",
        "access-control-max-age": "7200",
      })
      .send();
  });
  app.addHook("onResponse", async (request, reply) => {
    const { method, url, ip, facts } = request;
    // Without the query, because a search can hold part of a payload. Bodies and headers are not logged at all.
    const path = url.split("?")[0];
    request.log.info({ method, path, status: reply.statusCode, ms: Math.round(reply.elapsedTime), ip, ...facts }, "request");
  });

  app.get("/v1/health", async () => {
    await db.query("select 1");
    return { ok: true };
  });

  app.setErrorHandler<Error & { statusCode?: number; code?: string }>((error, request, reply) => {
    if (error.code === NO_ZEROS) return reply.code(400).send({ error: "Text must not contain the character \\u0000" });
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "Something went wrong on the server" : error.message });
  });

  app.post<{ Body: { name: string } }>(
    "/v1/tenants",
    {
      schema: {
        body: {
          type: "object",
          required: ["name"],
          properties: { name: { type: "string", maxLength: 80, pattern: "\\S" } },
        },
      },
    },
    async (request, reply) => {
      const wait = workspaceLimit(request.ip);
      if (wait) return tooMany(reply, wait);
      const created = await createTenant(db, request.body.name.trim());
      request.facts.tenant = created.tenant.id;
      return reply.code(201).send(created);
    },
  );

  app.register(async (api) => {
    api.decorateRequest("tenant");
    api.addHook("onRequest", async (request, reply) => {
      const key = /^Bearer (\S+)$/i.exec(request.headers.authorization ?? "")?.[1];
      const tenant = key && (await findTenant(db, key));
      if (!tenant) {
        return reply.code(401).header("www-authenticate", "Bearer").send({ error: "Missing or unknown API key" });
      }
      request.tenant = tenant;
      request.facts.tenant = tenant.id;
    });

    api.get("/v1/tenant", async (request) => request.tenant);

    api.get("/v1/endpoints", async (request) => listEndpoints(db, request.tenant.id));

    api.post<{ Body: Pick<EndpointInput, "url"> & Partial<EndpointInput> }>(
      "/v1/endpoints",
      { schema: { body: { type: "object", required: ["url"], properties: endpointFields } } },
      async (request, reply) => {
        const { url, eventTypes = [], enabled = true } = request.body;
        const error = inputProblem({ url, eventTypes }, allowHttp);
        if (error) return reply.code(400).send({ error });
        const endpoint = await createEndpoint(db, request.tenant.id, { url, eventTypes, enabled });
        request.facts.endpoint = endpoint.id;
        return reply.code(201).send(endpoint);
      },
    );

    api.get<{ Params: { id: string } }>("/v1/endpoints/:id", { schema: { params: byId } }, async (request, reply) => {
      const endpoint = await getEndpoint(db, request.tenant.id, request.params.id);
      return endpoint ?? reply.code(404).send(notFound);
    });

    api.patch<{ Params: { id: string }; Body: Partial<EndpointInput> }>(
      "/v1/endpoints/:id",
      { schema: { params: byId, body: { type: "object", properties: endpointFields } } },
      async (request, reply) => {
        const error = inputProblem(request.body, allowHttp);
        if (error) return reply.code(400).send({ error });
        const endpoint = await updateEndpoint(db, request.tenant.id, request.params.id, request.body);
        return endpoint ?? reply.code(404).send(notFound);
      },
    );

    api.delete<{ Params: { id: string } }>("/v1/endpoints/:id", { schema: { params: byId } }, async (request, reply) => {
      const deleted = await deleteEndpoint(db, request.tenant.id, request.params.id);
      return deleted ? reply.code(204).send() : reply.code(404).send(notFound);
    });

    api.get<{ Params: { id: string } }>(
      "/v1/endpoints/:id/secret",
      { schema: { params: byId } },
      async (request, reply) => {
        const secret = await getSecret(db, request.tenant.id, request.params.id);
        return secret ? reply.header("cache-control", "no-store").send(secret) : reply.code(404).send(notFound);
      },
    );

    api.post<{ Params: { id: string } }>(
      "/v1/endpoints/:id/secret/rotate",
      { schema: { params: byId } },
      async (request, reply) => {
        const secret = await rotateSecret(db, request.tenant.id, request.params.id);
        return secret ? reply.header("cache-control", "no-store").send(secret) : reply.code(404).send(notFound);
      },
    );

    api.get<{ Querystring: { search?: string; state?: DeliveryState[]; before?: string } }>(
      "/v1/events",
      {
        schema: {
          querystring: {
            type: "object",
            properties: {
              search: { type: "string", maxLength: 200 },
              state: { type: "array", items: { enum: ["pending", "delivering", "succeeded", "retrying", "dead"] } },
              before: { type: "string", format: "uuid" },
            },
          },
        },
      },
      async ({ tenant, query: { search, state, before } }) => listEvents(db, tenant.id, { search, states: state, before }),
    );

    api.get<{ Params: { id: string } }>("/v1/events/:id", { schema: { params: byId } }, async (request, reply) => {
      const event = await getEvent(db, request.tenant.id, request.params.id);
      return event ?? reply.code(404).send({ error: "No such event" });
    });

    api.post<{ Params: { id: string } }>(
      "/v1/deliveries/:id/replay",
      { schema: { params: byId } },
      async (request, reply) => {
        const wait = eventLimit(request.tenant.id);
        if (wait) return tooMany(reply, wait);
        const replayed = await replay(db, request.tenant.id, request.params.id);
        request.facts.event = replayed?.eventId;
        return replayed ? reply.code(202).send(replayed) : reply.code(404).send({ error: "No such delivery" });
      },
    );

    api.register(async (ingest) => {
      ingest.decorateRequest("rawBody", "");
      const parse = ingest.getDefaultJsonParser("ignore", "ignore");
      ingest.addContentTypeParser<string>("application/json", { parseAs: "string" }, (request, body, done) => {
        request.rawBody = body;
        parse(request, body, done);
      });

      ingest.post<{ Body: { type: string; payload: object }; Headers: { "idempotency-key"?: string } }>(
        "/v1/events",
        {
          schema: {
            headers: {
              type: "object",
              properties: { "idempotency-key": { type: "string", minLength: 1, maxLength: 255 } },
            },
            body: {
              type: "object",
              required: ["type", "payload"],
              properties: { type: { type: "string", maxLength: 100 }, payload: { type: "object" } },
            },
          },
        },
        async (request, reply) => {
          const wait = eventLimit(request.tenant.id);
          if (wait) return tooMany(reply, wait);
          const { type } = request.body;
          const error = inputProblem({ eventTypes: [type] }, allowHttp);
          if (error) return reply.code(400).send({ error });
          const { event, replayed } = await createEvent(db, request.tenant.id, {
            type,
            body: request.rawBody,
            idempotencyKey: request.headers["idempotency-key"],
          });
          Object.assign(request.facts, { event: event.id, deliveries: event.deliveries, repeated: replayed || undefined });
          if (replayed) reply.header("idempotent-replayed", "true");
          return reply.code(202).send(event);
        },
      );
    });
  });

  return app;
}
