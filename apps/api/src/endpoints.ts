import { randomBytes } from "node:crypto";
import type { Pool } from "@angelia/db";
import { refuse } from "./refuse.ts";

export interface Endpoint {
  id: string;
  url: string;
  /** Empty means every type. */
  eventTypes: string[];
  enabled: boolean;
  /** Too many failures in a row. Until one succeeds, it is tried once a minute. */
  failing: boolean;
  createdAt: string;
}

export type EndpointInput = Pick<Endpoint, "url" | "eventTypes" | "enabled">;

/** What its requests are signed with. */
export interface Secret {
  secret: string;
  /** Until then, the one before signs as well. */
  oldUntil: string | null;
}

/** Every event goes to all of them, so without a limit one request could set off thousands. */
const MOST = 20;
const newSecret = () => `whsec_${randomBytes(32).toString("base64url")}`;
const COLUMNS = `id, url, event_types as "eventTypes", enabled, open_until is not null as failing, created_at as "createdAt"`;

/** What is wrong with the input, or undefined. Where the address leads is checked when connecting, because DNS can change. */
export function inputProblem({ url: value, eventTypes = [] }: Partial<EndpointInput>, allowHttp: boolean): string | undefined {
  const type = eventTypes.find((name) => !/^[a-z0-9_]+(\.[a-z0-9_]+)*$/.test(name));
  if (type !== undefined) return `"${type}" is not an event type. Use lower case letters, digits, _ and dots, as in order.paid`;
  if (value === undefined) return undefined;
  const url = URL.parse(value);
  if (!url) return "The address must be complete, as in https://example.com/hooks";
  if (url.protocol !== "https:" && !(allowHttp && url.protocol === "http:")) return "The address must start with https://";
  if (url.username || url.password) return "The address must not contain a user name or password";
  return undefined;
}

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

export async function getSecret(db: Pool, tenantId: string, id: string): Promise<Secret | undefined> {
  const { rows } = await db.query<Secret>(
    `select secret, case when old_secret_until > now() then old_secret_until end as "oldUntil"
     from endpoints where tenant_id = $1 and id = $2 and deleted_at is null`,
    [tenantId, id],
  );
  return rows[0];
}

/** Makes a new secret. The one before signs as well for a day, and whatever was before that is gone. */
export async function rotateSecret(db: Pool, tenantId: string, id: string): Promise<Secret | undefined> {
  const { rows } = await db.query<Secret>(
    `update endpoints set secret = $3, old_secret = secret, old_secret_until = now() + interval '1 day'
     where tenant_id = $1 and id = $2 and deleted_at is null returning secret, old_secret_until as "oldUntil"`,
    [tenantId, id, newSecret()],
  );
  return rows[0];
}

export async function createEndpoint(db: Pool, tenantId: string, input: EndpointInput): Promise<Endpoint> {
  const { rows } = await db.query<Endpoint>(
    `insert into endpoints (tenant_id, url, event_types, enabled, secret)
     select $1, $2, $3, $4, $5 where (select count(*) from endpoints where tenant_id = $1 and deleted_at is null) < $6
     returning ${COLUMNS}`,
    [tenantId, input.url, input.eventTypes, input.enabled, newSecret(), MOST],
  );
  if (!rows[0]) throw refuse(409, `A workspace can have ${MOST} endpoints. Delete one first`);
  return rows[0];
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
       enabled = coalesce($5, enabled),
       -- Whoever changes it has probably repaired it, so it starts afresh.
       failures = 0,
       open_until = null
     where tenant_id = $1 and id = $2 and deleted_at is null returning ${COLUMNS}`,
    [tenantId, id, change.url, change.eventTypes, change.enabled],
  );
  return rows[0];
}

export async function deleteEndpoint(db: Pool, tenantId: string, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `update endpoints set deleted_at = now(), secret = null, old_secret = null, open_until = null
     where tenant_id = $1 and id = $2 and deleted_at is null`,
    [tenantId, id],
  );
  return rowCount === 1;
}
