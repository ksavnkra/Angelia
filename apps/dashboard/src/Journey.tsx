import { relative } from "./api.ts";
import type { Delivery, EventDetail } from "./api.ts";
import { Bird, birdFor } from "./Bird.tsx";
import { MARK_LOOK } from "./looks.ts";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";

const exact = (time: string) => new Date(time).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" });

/** What happens next, in words. */
function now({ state, nextAttemptAt, endpoint, attempts }: Delivery): string {
  const tries = attempts.length === 1 ? "One attempt" : `${attempts.length} attempts`;
  if (state === "succeeded") return `Delivered. ${tries} on record`;
  if (state === "dead") return `Failed. ${tries} on record`;
  if (state === "delivering") return "Being sent now";
  if (!endpoint.enabled) return "Waits until the endpoint is no longer paused";
  if (endpoint.failing) return "Waits its turn, because the endpoint keeps failing and gets one a minute";
  if (nextAttemptAt && new Date(nextAttemptAt).getTime() > Date.now()) return `Next attempt ${relative(nextAttemptAt)}`;
  return "About to be sent";
}

const MARKS = { pending: "pending", delivering: "running", retrying: "running", succeeded: "done", dead: "failed" } as const;

/** One event: what was posted, and every attempt to bring it to each endpoint. */
export function Journey({ event, onReplay }: { event: EventDetail; onReplay: (delivery: string) => Promise<void> }) {
  return (
    <article className="journey">
      <header>
        <h2>{event.type}</h2>
        <p>
          Posted on <time dateTime={event.createdAt}>{exact(event.createdAt)}</time>
        </p>
        <code>{event.id}</code>
      </header>
      <pre className="journey__payload" tabIndex={0} aria-label="Payload">
        {event.payload}
      </pre>
      {event.deliveries.length === 0 && <p>No endpoint was receiving this type when it was posted, so it went nowhere.</p>}
      {event.deliveries.map((delivery) => (
        <Trip key={delivery.id} delivery={delivery} onReplay={() => onReplay(delivery.id)} />
      ))}
    </article>
  );
}

function Trip({ delivery, onReplay }: { delivery: Delivery; onReplay: () => void }) {
  const { state, endpoint, attempts } = delivery;
  return (
    <section className="trip" data-state={state}>
      <Bird name={birdFor(endpoint.id)} />
      <div className="trip__to">
        <h3>{endpoint.url}</h3>
        <p>
          <span aria-hidden="true">
            <StatusMark {...MARK_LOOK} status={MARKS[state]} />
          </span>
          {now(delivery)}
        </p>
      </div>
      {endpoint.deleted ? (
        <span className="trip__gone">Endpoint deleted</span>
      ) : (
        (state === "dead" || state === "succeeded" || state === "retrying") && (
          <button type="button" className={state === "dead" ? "button" : "button button--quiet"} onClick={onReplay}>
            {state === "retrying" ? "Send now" : "Send again"}
          </button>
        )
      )}
      {attempts.length > 0 && (
        <ol>
          {attempts.map(({ number, startedAt, durationMs, status, body, error }) => {
            const ok = status !== null && status >= 200 && status < 300;
            return (
              <li key={number} data-ok={durationMs === null ? undefined : ok}>
                <strong>
                  {error ?? (status ? `Answered ${status}` : state === "delivering" && number === attempts.length ? "Waiting for the answer" : "Cut short, because the worker stopped")}
                </strong>
                <time dateTime={startedAt}>{exact(startedAt)}</time>
                {status !== null && <span>after {durationMs} ms</span>}
                {body && <pre>{body}</pre>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
