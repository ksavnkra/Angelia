-- For a delivery that is retrying, enqueue_at is the time of its next attempt.
create index on deliveries (endpoint_id, enqueue_at) where state in ('pending', 'delivering', 'retrying');

-- The circuit breaker. Failures in a row, and once there are too many, when to try a single delivery again.
alter table endpoints add column failures integer not null default 0;
alter table endpoints add column open_until timestamptz;
