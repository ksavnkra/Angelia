create table tenants (
  id uuid primary key default uuidv7(),
  name text not null,
  created_at timestamptz not null default now()
);

create table api_keys (
  id uuid primary key default uuidv7(),
  tenant_id uuid not null references tenants on delete cascade,
  -- SHA-256 of the key. The key itself is shown once and not kept.
  key_hash bytea not null unique,
  created_at timestamptz not null default now()
);

create table endpoints (
  id uuid primary key default uuidv7(),
  tenant_id uuid not null references tenants on delete cascade,
  url text not null,
  -- Empty means every type.
  event_types text[] not null default '{}',
  -- Signs what is sent here, so it has to be readable. Null once the endpoint is deleted.
  secret text,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  -- Deleting only marks the row, because the deliveries made to it stay in the log.
  deleted_at timestamptz,
  check (secret is not null or deleted_at is not null)
);
create index on endpoints (tenant_id) where deleted_at is null;

create table events (
  id uuid primary key default uuidv7(),
  tenant_id uuid not null references tenants on delete cascade,
  type text not null,
  -- json and not jsonb: it keeps the text as it was sent, and that text is what gets signed.
  payload json not null,
  idempotency_key text,
  created_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);

create table deliveries (
  id uuid primary key default uuidv7(),
  event_id uuid not null references events on delete cascade,
  endpoint_id uuid not null references endpoints on delete cascade,
  state text not null default 'pending'
    check (state in ('pending', 'delivering', 'succeeded', 'retrying', 'dead')),
  created_at timestamptz not null default now(),
  unique (event_id, endpoint_id)
);
create index on deliveries (endpoint_id);

create table delivery_attempts (
  id uuid primary key default uuidv7(),
  delivery_id uuid not null references deliveries on delete cascade,
  number integer not null check (number > 0),
  started_at timestamptz not null default now(),
  duration_ms integer,
  -- Null when no answer came, and then error says why.
  response_status integer,
  response_body text,
  error text,
  unique (delivery_id, number)
);
