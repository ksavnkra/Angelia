import type { Pool } from "@angelia/db";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import {
  createEndpoint,
  deleteEndpoint,
  getEndpoint,
  getSecret,
  inputProblem,
  listEndpoints,
  updateEndpoint,
} from "./endpoints.ts";
import type { EndpointInput } from "./endpoints.ts";
import { createEvent } from "./events.ts";
import { createTenant, findTenant } from "./tenants.ts";
import type { Tenant } from "./tenants.ts";

declare module "fastify" {
  interface FastifyRequest {
    tenant: Tenant;
    /** The body as it was sent. Only on the route that takes events. */
    rawBody: string;
  }
}

export interface AppOptions {
  /** Development only: endpoints may use plain http. */
  allowHttp: boolean;
  logger?: boolean;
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

export function buildApp(db: Pool, { allowHttp, logger = false }: AppOptions): FastifyInstance {
  const app = Fastify({ logger, bodyLimit: 64 * 1024 });

  app.setErrorHandler<Error & { statusCode?: number }>((error, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status >= 500) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 ? "Something went wrong on the server" : error.message });
  });

  // shortcut: anyone may create a tenant, limit the rate (milestone 6) before this is public.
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
    async (request, reply) => reply.code(201).send(await createTenant(db, request.body.name.trim())),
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
        return reply.code(201).send(await createEndpoint(db, request.tenant.id, { url, eventTypes, enabled }));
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
        return secret ? reply.header("cache-control", "no-store").send({ secret }) : reply.code(404).send(notFound);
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
          const { type } = request.body;
          const error = inputProblem({ eventTypes: [type] }, allowHttp);
          if (error) return reply.code(400).send({ error });
          const { event, replayed } = await createEvent(db, request.tenant.id, {
            type,
            body: request.rawBody,
            idempotencyKey: request.headers["idempotency-key"],
          });
          if (replayed) reply.header("idempotent-replayed", "true");
          return reply.code(202).send(event);
        },
      );
    });
  });

  return app;
}
