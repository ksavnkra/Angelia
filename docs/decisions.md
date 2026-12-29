# Decisions

What was chosen, why, and what it costs.

## Data

**All six tables exist from the start, in numbered SQL files.** `packages/db` runs the files a database has not seen, in one transaction and under an advisory lock, so two processes starting together do not collide. It is one short function, against a migration library. The cost: there is no way back down. A mistake is fixed by the next file.

**IDs are UUIDv7, made by Postgres 18.** They grow with time, so new rows land at the end of the index and sorting by ID is sorting by age. The cost: an ID reveals when its row was created.

**An event's payload is `json`, not `jsonb`.** `jsonb` reorders keys and drops spaces. The signature covers the exact text, so the text has to survive. The cost: no index on the inside of a payload.

**Deleting an endpoint marks its row and erases the secret.** Its deliveries point at it, and a delivery service that forgets what it delivered is not worth much. The cost: every query must leave out deleted rows. A partial index covers only the living ones.

## Keys and secrets

**API keys are stored as a SHA-256 hash.** Slow hashes such as bcrypt protect passwords, because people choose guessable ones. A key is 256 random bits, so there is nothing to guess, and a fast hash can be looked up through an index on every request. The cost: a lost key cannot be recovered.

**Signing secrets are stored readable.** An HMAC needs the secret itself, so a hash would not do. They stay out of the endpoint objects and have a route of their own, which is answered with `no-store`. The cost: whoever reads the database can sign as Angelia. Encrypting them with a key from the environment would help against a stolen backup, though not against a taken-over server.

**The dashboard keeps the API key in `localStorage`.** It is a client of the public API like any other, and needs no sessions. The cost: a script injected into the page could read the key. A cookie that scripts cannot read would need a login, and there are no users yet.

**Another tenant's endpoint answers 404, not 403.** Every query carries the tenant's ID, so there is no separate check to forget, and the answer does not reveal that the ID exists.

## Endpoints

**An address is checked for its form when saved, and not for where it leads.** A name can point somewhere harmless today and to `169.254.169.254` tomorrow. The check that counts is on the IP address being connected to, and comes with milestone 6. Until sending is built, nothing connects at all.

**Anyone can create a workspace.** Something has to hand out the first key, and this keeps trying it simple. The cost: it needs a rate limit before the service is public.

## The pages

**The five states of a delivery are five stamps.** Greece's first stamps, of 1861, show Hermes, Angelia's father. The page takes its colours from their inks and papers. On the endpoints screen, the stamp shows whether an endpoint is receiving or paused, always next to the word, so nobody depends on telling the colours apart.

**Components are used where they do a job.** smooothy moves the strip of stamps. Annnimate's process rail walks through the three requests, and its accordion holds the questions. From React Bits come the key that hides itself again, the switch, and the delete button that has to be held, which replaces a dialog. The cost: two animation libraries, `gsap` for the start page and `motion` for the endpoints screen. Each page loads only its own.

**No router.** There are two pages, and a link between them loads the other.
