import { createHash, randomBytes } from "node:crypto";
import type { Pool } from "@angelia/db";

export interface Tenant {
  id: string;
  name: string;
}

// The key is 256 random bits, so a plain hash is enough: there is nothing to guess, unlike with a password.
const hash = (key: string) => createHash("sha256").update(key).digest();

export async function createTenant(db: Pool, name: string): Promise<{ tenant: Tenant; apiKey: string }> {
  const apiKey = `ang_${randomBytes(32).toString("base64url")}`;
  const { rows } = await db.query<Tenant>(
    `with tenant as (insert into tenants (name) values ($1) returning id, name),
          key as (insert into api_keys (tenant_id, key_hash) select id, $2 from tenant)
     select id, name from tenant`,
    [name, hash(apiKey)],
  );
  return { tenant: rows[0] as Tenant, apiKey };
}

export async function findTenant(db: Pool, apiKey: string): Promise<Tenant | undefined> {
  const { rows } = await db.query<Tenant>(
    `select tenants.id, tenants.name from api_keys
     join tenants on tenants.id = api_keys.tenant_id
     where key_hash = $1`,
    [hash(apiKey)],
  );
  return rows[0];
}
