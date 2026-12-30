import { useCallback, useEffect, useMemo, useState } from "react";
import { outcome, relative } from "./api.ts";
import type { DeliveryState, EventFilter, EventSummary } from "./api.ts";
import { Bird } from "./Bird.tsx";
import type { PageProps } from "./Dashboard.tsx";
import { Journey } from "./Journey.tsx";
import { MARK_LOOK, SEGMENT_LOOK } from "./looks.ts";
import RubberSegment from "./vendor/react-bits/RubberSegment.tsx";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";
import "./events.css";

const FILTERS: Record<string, DeliveryState[]> = {
  All: [],
  Delivered: ["succeeded"],
  Waiting: ["pending", "delivering", "retrying"],
  Failed: ["dead"],
};
const EVERY_MS = 3000;

/** The answer to a question, asked again every few seconds while somebody is looking. Late answers to an earlier question are dropped. */
function useAnswer<T>(ask: (() => Promise<T>) | undefined, onError: PageProps["onError"]) {
  const [answer, setAnswer] = useState<T>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!ask) return;
    let over = false;
    let failed = false;
    const run = () =>
      ask().then(
        (next) => {
          if (over) return;
          setAnswer(next);
          if (failed) onError(undefined);
          failed = false;
        },
        (reason) => {
          if (over) return;
          onError(reason);
          failed = true;
        },
      );
    run();
    const timer = setInterval(() => document.hidden || run(), EVERY_MS);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [ask, onError, again]);
  return [answer, () => setAgain((times) => times + 1)] as const;
}

export function Events({ api, onError }: PageProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("All");
  const [asked, setAsked] = useState<EventFilter>({});
  useEffect(() => {
    const timer = setTimeout(() => setAsked({ search, states: FILTERS[filter] }), 200);
    return () => clearTimeout(timer);
  }, [search, filter]);

  // Once older ones are opened the list stands still. New events would push some out of the first page and into a gap.
  const [older, setOlder] = useState<{ asked: EventFilter; events: EventSummary[]; more: boolean }>();
  const extra = older?.asked === asked ? older : undefined;
  const askPage = useCallback(() => api.events(asked), [api, asked]);
  const [page] = useAnswer(extra ? undefined : askPage, onError);
  const events = page && [...page.events, ...(extra?.events ?? [])];
  const more = extra ? extra.more : page?.more;
  const showOlder = () =>
    api.events({ ...asked, before: events?.at(-1)?.id }).then(
      (next) => setOlder({ asked, events: [...(extra?.events ?? []), ...next.events], more: next.more }),
      onError,
    );

  // The address holds the chosen event, so the back button and a copied link work.
  const [chosen, setChosen] = useState(location.hash.slice(1));
  useEffect(() => {
    const follow = () => setChosen(location.hash.slice(1));
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  const choose = (id: string) => {
    location.hash = id;
    scrollTo(0, 0);
  };
  // On a wide window there is room for an event before one is chosen. It stays when newer ones arrive.
  const [first, setFirst] = useState<string>();
  if (!first && page?.events[0]) setFirst(page.events[0].id);
  const shown = chosen || first;
  const [event, lookAgain] = useAnswer(
    useMemo(() => (shown ? () => api.event(shown) : undefined), [api, shown]),
    onError,
  );

  if (page?.events.length === 0 && !asked.search && !asked.states?.length && !chosen) return <NoEvents />;

  return (
    <>
      <div className="workspace__head">
        <h1>Events</h1>
      </div>
      <div className="events" data-chosen={chosen !== ""}>
        <section className="events__list" aria-label="All events">
          <input
            type="search"
            aria-label="Search events"
            placeholder="ID, type or something in the payload"
            value={search}
            onChange={({ target }) => setSearch(target.value)}
            maxLength={200}
          />
          <RubberSegment
            {...SEGMENT_LOOK}
            trackColor="var(--color-ground)"
            equalSlots
            items={Object.keys(FILTERS)}
            value={filter}
            onChange={setFilter}
            aria-label="Show"
          />
          {!events && <div className="events__loading" aria-busy="true" />}
          {events?.length === 0 && <p className="events__none">No event fits. Try another word, or show all.</p>}
          {/* It scrolls by itself, so Lenis must leave the wheel alone here. */}
          <ul data-lenis-prevent>
            {events?.map(({ id, type, createdAt, states }) => {
              const { mark, text } = outcome(states);
              return (
                <li key={id}>
                  <button type="button" aria-current={id === shown} onClick={() => choose(id)}>
                    <span aria-hidden="true">
                      <StatusMark {...MARK_LOOK} status={mark} />
                    </span>
                    <strong>{type}</strong>
                    <time dateTime={createdAt}>{relative(createdAt)}</time>
                    <span>{text}</span>
                  </button>
                </li>
              );
            })}
            {more && (
              <li>
                <button type="button" className="events__older" onClick={showOlder}>
                  Show older ones
                </button>
              </li>
            )}
          </ul>
        </section>
        <div className="events__one">
          <button type="button" className="button button--quiet events__back" onClick={() => choose("")}>
            All events
          </button>
          {event && event.id === shown && (
            <Journey key={event.id} event={event} onReplay={(id) => api.replay(id).then(lookAgain, onError)} />
          )}
        </div>
      </div>
    </>
  );
}

const NoEvents = () => (
  <>
    <div className="workspace__head">
      <h1>Events</h1>
    </div>
    <div className="empty">
      <Bird name="maroon" />
      <div>
        <h2>No events yet</h2>
        <p>Post one from your app, or from a terminal. It shows up here with every attempt to deliver it.</p>
        <a className="button" href="/#quickstart">
          See how to post one
        </a>
      </div>
    </div>
  </>
);
