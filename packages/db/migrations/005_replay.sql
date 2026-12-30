-- The list of events, newest first and page by page.
create index on events (tenant_id, id);

-- A replay starts the count of attempts and the three days afresh. The earlier attempts stay on record.
alter table deliveries add column replayed_at timestamptz;
alter table deliveries add column attempts_before integer not null default 0;
