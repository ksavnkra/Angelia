-- While a delivery is being sent, enqueue_at says when to take the worker for dead and offer it again.
drop index deliveries_enqueue_at_idx;
-- The relay looks at each endpoint by itself, so that a long line at one does not stand before the others.
create index on deliveries (endpoint_id, enqueue_at) where state in ('pending', 'delivering');
