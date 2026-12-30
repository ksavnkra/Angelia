-- After a rotation both secrets sign until this time, so that receivers can change over without missing anything.
alter table endpoints add column old_secret text;
alter table endpoints add column old_secret_until timestamptz;
-- An endpoint with a secret is still sent to, so a deleted one must have neither.
alter table endpoints add check (deleted_at is null or old_secret is null);
