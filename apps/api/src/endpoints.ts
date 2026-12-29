import { randomBytes } from "node:crypto";
import type { Pool } from "@angelia/db";

export interface Endpoint {
  id: string;
  url: string;
  /** Empty means every type. */
  eventTypes: string[];
  enabled: boolean;
  createdAt: string;
}

export type EndpointInput = Pick<Endpoint, "url" | "eventTypes" | "enabled">;

const COLUMNS = `id, url, event_types as "eventTypes", enabled, created_at as "createdAt"`;

/** What is wrong with the address, or undefined. Where it leads is checked when connecting, because DNS can change. */
export function urlProblem(value: string, allowHttp: boolean): string | undefined {
  const url = URL.parse(value);
  if (!url) return "url must be a full address, such as https://example.com/hooks";
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return "url must start with https://";
  if (url.username || url.password) return "url must not contain a user name or password";
  return undefined;
}

// shortcut: returns every endpoint at once, add paging when a tenant can have hundreds.
export async function listEndpoints(db: Pool, tenantId: string): Promise<Endpoint[]> {
  const { rows } = await db.query<Endpoint>(
    `select ${COLUMNS} from endpoints where tenant_id = $1 and deleted_at is null order by id desc`,
    [tenantId],
  );
  return rows;
}

export async function getEndpoint(db: Pool, tenantId: string, id: string): Promise<Endpoint | undefined> {
  const { rows } = await db.query<Endpoint>(
    `select ${COLUMNS} from endpoints where tenant_id = $1 and id = $2 and deleted_at is null`,
    [tenantId, id],
  );
  return rows[0];
}

export async function getSecret(db: Pool, tenantId: string, id: string): Promise<string | undefined> {
  const { rows } = await db.query<{ secret: string }>(
    "select secret from endpoints where tenant_id = $1 and id = $2 and deleted_at is null",
    [tenantId, id],
  );
  return rows[0]?.secret;
}

export async function createEndpoint(db: Pool, tenantId: string, input: EndpointInput): Promise<Endpoint> {
  const { rows } = await db.query<Endpoint>(
    `insert into endpoints (tenant_id, url, event_types, enabled, secret)
     values ($1, $2, $3, $4, $5) returning ${COLUMNS}`,
    [tenantId, input.url, input.eventTypes, input.enabled, `whsec_${randomBytes(32).toString("base64url")}`],
  );
  return rows[0] as Endpoint;
}

export async function updateEndpoint(
  db: Pool,
  tenantId: string,
  id: string,
  change: Partial<EndpointInput>,
): Promise<Endpoint | undefined> {
  const { rows } = await db.query<Endpoint>(
    `update endpoints set
       url = coalesce($3, url),
       event_types = coalesce($4, event_types),
       enabled = coalesce($5, enabled)
     where tenant_id = $1 and id = $2 and deleted_at is null returning ${COLUMNS}`,
    [tenantId, id, change.url, change.eventTypes, change.enabled],
  );
  return rows[0];
}

export async function deleteEndpoint(db: Pool, tenantId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `update endpoints set deleted_at = now(), secret = null
     where tenant_id = $1 and id = $2 and deleted_at is null`,
    [tenantId, id],
  );
  return rowCount === 1;
}
