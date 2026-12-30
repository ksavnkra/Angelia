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

**The dashboard keeps the API key in `localStorage`.** It is a client of the public API like any other, and needs no sessions. The cost: a script injected into the page could read the key, so a content security policy allows only scripts from the page itself. A cookie that scripts cannot read would need a login, and there are no users yet.

**Another tenant's endpoint answers 404, not 403.** Every query carries the tenant's ID, so there is no separate check to forget, and the answer does not reveal that the ID exists.

## Endpoints

**An address is checked for its form when saved, and not for where it leads.** A name can point somewhere harmless today and to `169.254.169.254` tomorrow. The check that counts is on the IP address being connected to, see [Addresses that are not public](#addresses-that-are-not-public). The cost: a mistake such as `https://localhost` is saved, and shows only in the first attempt.

**Anyone can create a workspace.** Something has to hand out the first key, and this keeps trying it simple. The cost: strangers can use it to send requests, so there are [limits](#limits).

## Taking events

**The event and its deliveries are written by one SQL statement.** The alternative, saving the event and then adding a job to Redis, has a gap: a crash between the two loses the delivery, and no order of the two steps closes it. This is the transactional outbox. The `deliveries` table is the outbox itself, because a delivery that is pending already says "still to be sent". The cost: something has to carry the rows to the queue.

**That something is a relay which asks Postgres every 200 ms.** `LISTEN/NOTIFY` would be quicker, but notifications are lost while nobody listens, so the polling would be needed anyway, and every commit that notifies takes a lock shared by the whole database. The cost: about 100 ms on average before a delivery is queued, and five small queries a second when nothing happens. A partial index holds only the pending rows.

**Several relays can run at once.** `for update skip locked` lets each take rows the others have not. Rows are claimed and committed before Redis is called, so no transaction stays open while waiting for the network.

**A pending delivery is offered to the queue again every minute.** The relay does not try to find out whether Redis lost something. It offers the job again, and since the job has the delivery's ID, BullMQ ignores it if it is still there. This covers a crash between claiming and queueing, an emptied Redis, and a Redis that lost only its last second. The cost: a job can run twice, so the worker asks Postgres before it sends.

**The API does not know about Redis.** So it accepts events while Redis is down. The price is that a request cannot say whether its event was queued, only that it is saved.

**The endpoints are chosen when the event is posted.** An endpoint added later, or paused at that moment, does not get the event. The alternative, choosing them when sending, would make "who should have got this?" impossible to answer afterwards. The cost: a paused endpoint misses the events posted meanwhile. What was accepted for it before the pause waits, and goes out when it receives again.

## Sending

**Postgres decides who sends, not the queue.** A worker takes a delivery by turning it from `pending` to `delivering`, which only one can do. A second job for the same delivery finds nothing to take. BullMQ has locks of its own, but they are gone when Redis is.

**A delivery is taken for one minute.** A worker that crashes leaves it at `delivering`, and after that minute the relay offers it again. A send ends after 15 seconds at the latest, so a healthy worker is never overtaken. The cost: the event may have arrived just before the crash, and then arrives twice. That cannot be avoided, because the answer and the record of it are on two machines. This is why delivery is at least once and says so.

**The attempt is recorded before the request goes out, and completed after it.** If the worker dies in between, the record shows an attempt without an end, which explains a duplicate at the receiver. The cost: two writes for each attempt.

**At most 10 deliveries to one endpoint are under way, and the relay sees to it.** The queue is first come, first served. If everything went in, a slow endpoint with a long line would take every place in the worker. So the line stays in Postgres, and only what can be sent now goes to Redis. BullMQ can limit groups of jobs, but only in its paid edition. The cost: the relay looks at every endpoint on each round, which I measured at about 10 ms for 1,000 and 90 ms for 10,000. With several workers starting a round at the same instant, an endpoint can briefly get more than 10.

**The body carries the ID, type and time, and not only the payload.** The signature covers the body. In a header, the ID could be changed by someone who sends a recorded request again, and the receiver would take it for a new event. The body is put together as text, so the payload keeps every digit and space.

**The signature covers the time as well.** Without it, a recorded request would be valid for ever. The header has the form that Stripe uses, `t=…,v1=…`, with room for a second `v1`, which changing a secret needs.

**Node's own `https` sends, not `fetch`.** It does not follow redirects, it tells when the connection stands, so connecting has a limit of its own (5 seconds), and it lets me check the IP address before connecting. With `fetch` the last two need another package. The cost: more lines, about the timeouts above all.

**Every attempt opens a new connection.** A kept one can be closed by the receiver at the moment it is used again, and that looks like a failure which is nobody's fault. The cost: a TLS handshake for each delivery.

**The status decides, and at most 4 KB of the answer are kept.** Once a 2xx has arrived, the receiver has the event, even if the rest of its answer never comes. Reading stops at the limit, so an endless answer costs nothing.

## Trying again

**Ten attempts, and waits that triple.** The limits are 10 seconds, 30 seconds, 90 seconds and so on, up to 18 hours. A short hiccup is over by the second or third attempt, and the later ones reach across a night. All nine waits come to 27 hours at most, and to half of that on average.

**The wait is random, anywhere between zero and the limit.** If a receiver breaks under load, a thousand deliveries fail in the same second. With fixed waits they would all come back in the same second too. This "full jitter" spreads them over the whole time. The cost: a wait can be close to nothing, so an attempt is sometimes wasted.

**The time of the next attempt is in Postgres, not in a delayed job.** BullMQ can delay jobs, but they would be lost with Redis. The relay already looks for deliveries that are due, so a retry is one more state in its query. The cost: a second index, because the count of what is under way must not wade through everything that is waiting.

**A breaker for every endpoint opens after ten failures in a row.** Without it, an endpoint that hangs keeps ten places in the worker busy for 15 seconds each, all day, and a server that is trying to get up is kicked again. Once open, one delivery a minute is let through. If it succeeds, the breaker closes. The count and the time are two columns of the endpoint, so all workers share them. The cost: after a repair it can take a minute until everything flows. Changing the endpoint closes the breaker at once. What was already in the queue when it opened still goes out.

**Behind an open breaker, deliveries wait and lose no attempt.** The usual breaker fails calls at once. Here that would use up the attempts of events that were never sent, and an outage of a day would throw them away. Waiting keeps them, and they go out as soon as the endpoint is back.

**After three days a delivery is given up.** With one attempt a minute, ten thousand waiting events would take a week to get their first. So there is a second limit, by age. It also ends what waits at a paused endpoint. Every accepted event therefore ends as `succeeded` or `dead`, and a dead one has its reason on record. The cost: whoever pauses an endpoint for longer than that has to replay what was waiting, one by one.

**A `Retry-After` header is ignored, and so is the difference between 400 and 500.** Some senders give up at once on a 4xx. But a wrong 404 during a deployment is common, and trying again is cheap.

## Addresses that are not public

**The worker decides after the name lookup, on the address it is about to connect to.** Endpoints are chosen by strangers, and the worker stands inside the network. Without a check, `https://postgres:5432` or the cloud's metadata service at `169.254.169.254` would be reachable, and the answer would even be shown in the dashboard. Checking the name first and connecting by name afterwards leaves a gap in which the name can change (DNS rebinding). So the check sits in the `lookup` function of the connection itself: what it returns is what gets connected to. Addresses written as numbers skip the lookup and are checked before it.

**One bad address refuses the whole name.** Taking only the public ones out of a mixed answer would work too, but nobody has a good reason for such a name.

**For IPv4 there is a list of what is closed, for IPv6 of what is open.** The closed ranges of IPv4 are known and few. In IPv6 everything public lies in `2000::/3`, so anything else is refused, which covers `::1`, private ranges and IPv4 addresses written as IPv6 without naming them. The cost: a new public range would have to be added, and `168.63.129.16`, which Azure uses inside its network, is on the list only because I know of it.

**It counts as a failed attempt, and the endpoint is not blocked.** The name can be repaired, and the retries give time for it. The message says that the host is not public, but not which address it has, since that would describe the inside of the network.

**Development has a switch.** `ALLOW_LOCAL_ENDPOINTS=true` turns the check off, because the local receiver is exactly such an address. The production file does not pass the variable on, so it cannot be left on by mistake.

## Changing a secret

**The old secret signs for one more day, next to the new one.** With a hard change, everything between the change here and the change at the receiver would be refused. With two signatures, the receiver can change over at any moment of that day. The cost: a second column pair, and a header that grows for a day.

**Changing again within the day drops the older of the two.** There are never more than two. The dashboard hides the button during that day, so that nobody drops the one in use by accident. A leaked secret is not made harmless by Angelia, by the way: it stops being dangerous when the receiver no longer accepts it.

## Limits

**Counts are kept in the memory of the API, in fixed windows.** A sliding window is more even: with fixed ones, somebody can post twice the limit around the turn of a minute. For protecting the service that does not matter, and it is one map and ten lines. Keeping the counts in Redis would make accepting events depend on Redis. The cost: several API processes would each count for themselves.

**What is limited is what makes work for others: posting, replaying and creating workspaces.** Reading is not limited. An event goes to every endpoint, so without a limit on those one request could set off thousands. That is why a workspace has at most 20.

## Finding and replaying

**A replay is the same delivery with a new budget, not a copy of the event.** The event keeps its ID, so a receiver that has seen it can skip it. The earlier attempts stay in the timeline, and the new ones are numbered on from there. Two columns remember where the count and the three days start again. The cost: "attempt 11" can be the first of a second round.

**The search reads through the events of a workspace.** It looks for the text anywhere in type and payload, from the newest on, and stops when the page is full. In 200,000 events that took me 1 ms for something common and 390 ms for something that is nowhere. An index on parts of words (`pg_trgm`) would fix the slow case and make every accepted event more expensive. It can come when somebody has millions.

**Pages continue from the last ID, not from a number of rows.** With `offset`, events that arrive while somebody reads would push others to the next page, and Postgres would count through all rows before. The IDs grow with time, so the last one is the bookmark.

**The dashboard asks again every three seconds.** Only while the tab is visible. A push over WebSocket or server-sent events would be quicker, but needs the worker to tell the API what happened.

## Logs

**One line for each request and one for each attempt, with the same IDs.** Fastify writes two lines per request, with little in either. Here the handler adds what it knows, such as the event's ID, and one line goes out at the end. Searching for that ID gives the whole story across both programs.

**The logger is ten lines of my own, in the format of pino.** Fastify brings pino along, and the worker needs nothing but "one object per line". The cost: no redaction and no child loggers, so what goes into a line has to be chosen by hand. A test writes a secret, a key, a payload, a search and a path, and checks that none is in the output.

**It goes to stdout, and Docker keeps it.** Files, rotation and shipping are then the business of whoever runs it. Here Docker keeps five files of 10 MB for each program. The record of attempts that users see is not this log. It is in Postgres, where it can be searched and lives as long as the event.

## Deployment

**One machine, one Compose file, Caddy in front.** The API and the worker share an image. They could run on several machines, because everything they share is in Postgres. The cost: when the machine is down, so is Angelia, and events cannot be accepted.

**The page is on Vercel, and the machine sleeps.** It costs money for every hour it is on. Opening the page wakes it. For a real webhook service that would be wrong, since a sleeping API cannot accept events. For showing one it is right.

## Idempotency

**A unique constraint on tenant and key decides, not a lookup.** Checking first and inserting second lets two requests at the same moment both find nothing. With `on conflict do nothing`, the second waits for the first to finish and then reads its event.

**The same key with a different event is refused with 422.** Returning the first event would hide a bug in the client, which would believe its second event was accepted. Type and payload are compared as text, so a client that writes the same object with its keys in another order is refused too.

**The key is optional, and never expires.** It is optional because the brief says "accept". Without one, a repeated request makes a second event. Stripe forgets keys after a day or more. Here the key is a column of the event, so it lives as long as the event does, and the rule "never two events" has no end date. The cost: the index grows with the table.

**Postgres cuts the payload out of the request body.** JavaScript reads `12345678901234567890` as `12345678901234567000` and `1.0` as `1`. So the API checks the parsed body, but hands the original text to Postgres, where `->` on `json` returns the part as it was written. The cost: the body is parsed twice, and a payload with `\u0000` in it is refused, because Postgres cannot take it apart.

**The answer is 202, not 201.** The event is saved, but the work the client asked for, the delivery, is still to come.

## Tests

**Time passes by moving the rows, not by a fake clock in JavaScript.** All comparisons with the time happen in Postgres, so that workers with clocks that differ agree. A test that wants an hour to pass moves the times in the tables back by an hour. That way the whole schedule of 27 hours is tested against the real queries.

**The failure run uses real processes and `kill -9`.** The tests call functions, so they cannot show what happens when a process disappears in the middle of one. `pnpm failures` starts its own database, Redis, API and workers, breaks them, and compares the IDs that were accepted with those that arrived. Waits for a retry are shortened by moving their time. The minute after which a crashed worker's delivery is offered again really passes.

**The tests make a database of their own, `angelia_test`, and use Redis database 1.** Otherwise a running `pnpm dev` would take their deliveries. It is dropped and built again on every run, which also tests the migrations from nothing. The files run one after the other, because a relay takes every delivery it finds. That costs little while the whole run takes about four seconds.

## The pages

**The pages are about pigeons, because pigeon post had the same problem.** During the siege of 1870, the same dispatch was sent into Paris by several birds, and again with later ones, until Paris signalled that it had arrived. That is at-least-once delivery with retries, and it explains why a receiver has to skip duplicates better than a definition does. The colours come from the birds in the plates. The cost: the page needs a paragraph of history before the comparison works. The account follows the [article on pigeon post](https://en.wikipedia.org/wiki/Pigeon_post), and the older story at the end is from [Aelian, Various History 9.2](https://penelope.uchicago.edu/aelian/varhist9.xhtml).

**Every endpoint gets a bird, chosen by its ID.** In a list of similar addresses a picture is found faster than a line of text. It is worked out from the ID and not stored, so it needs no column. The cost: there are only five birds, so two endpoints can share one. A paused endpoint's bird turns grey, always next to the word, so nobody depends on the colour.

**The start page plays a delivery instead of describing one.** One of three receivers fails, and is tried again. It runs in the browser and says so. A real one would need a workspace and a receiver first. It starts out finished, plays once by itself, and does neither for a visitor who asked for less motion: they start it with the button, and see the states change without the flying letters.

**Nothing waits for scrolling to appear.** An earlier quickstart revealed each step when a marker reached it, and the last one came after the reader had passed. All three requests are now simply there.

**Components are used where they do a job.** From React Bits come the send button, the mark that shows a delivery's state, the language switch, the sticker, the key that hides itself again, the pause switch, and the delete button that has to be held, which replaces a dialog. Annnimate's accordion holds the questions, and Lenis makes the wheel and the page links glide. The cost: three libraries for movement, `gsap`, `motion` and `lenis`. Lenis stays off for a visitor who asked for less motion, and leaves touch to the browser. The birds used to be a strip that was dragged sideways with smooothy. All five fit on the page, so the strip and the library are gone.

**An engraving of the besieged city lies behind both screens.** The first version of this design was mostly flat pink and felt empty. The view of Paris from Harper's Weekly, 1871, fills it with the story the page tells. It is printed in the page's own colours in the file itself, and faded out wherever text stands without a card of its own. The cost: 400 KB on the start page, and new files if the colours ever change.

**A workspace is made in three steps: name, key, first endpoint.** The key gets a step of its own because it is shown only once, and closing the page at that point asks for confirmation. The endpoint can be skipped. The answers appear on an envelope as they are typed: it is the paper of the one from 1870, with its print removed. The cost: two more clicks than a single form. The page fits the window at every step, because the form takes the height it needs and the envelope shrinks into the rest.

**No router.** There are three pages, and a link between them loads the other. The chosen event is in the part of the address after `#`, so the back button and a copied link work.
