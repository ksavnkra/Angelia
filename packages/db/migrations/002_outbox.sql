-- When the relay next offers this delivery to the queue. A new one is due at once.
alter table deliveries add column enqueue_at timestamptz not null default now();
create index on deliveries (enqueue_at) where state = 'pending';
