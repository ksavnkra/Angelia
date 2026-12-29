import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bird } from "./Bird.tsx";
import type { BirdName } from "./Bird.tsx";
import { MARK_LOOK, SEND_LOOK } from "./looks.ts";
import FoldSend from "./vendor/react-bits/FoldSend.tsx";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";

type State = "Pending" | "Delivering" | "Retrying" | "Succeeded";

const MARKS = { Pending: "pending", Delivering: "running", Retrying: "failed", Succeeded: "done" } as const;

const RECEIVERS: { bird: BirdName; url: string }[] = [
  { bird: "hill", url: "shop.example/orders" },
  { bird: "maroon", url: "mail.example/receipts" },
  { bird: "yellow", url: "stock.example/hooks" },
];

interface Delivery {
  state: State;
  /** The status code of each attempt. */
  attempts: number[];
}

/** What happens after sending: when, to which receiver, and the answer if one came. */
const SCRIPT: [after: number, receiver: number, state: State, answer?: number][] = [
  [500, 0, "Delivering"],
  [600, 1, "Delivering"],
  [700, 2, "Delivering"],
  [1500, 0, "Succeeded", 200],
  [1900, 1, "Retrying", 503],
  [2300, 2, "Succeeded", 200],
  [4000, 1, "Delivering"],
  [5000, 1, "Succeeded", 200],
];

const FINISHED: Delivery[] = [
  { state: "Succeeded", attempts: [200] },
  { state: "Succeeded", attempts: [503, 200] },
  { state: "Succeeded", attempts: [200] },
];

/** One event on its way to three receivers, one of which fails at first. Plays in the browser and sends nothing. */
export function Demo({ children }: { children: ReactNode }) {
  const [deliveries, setDeliveries] = useState(FINISHED);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  function play() {
    // A second click starts over.
    timers.current.forEach(clearTimeout);
    setDeliveries(RECEIVERS.map(() => ({ state: "Pending", attempts: [] })));
    timers.current = SCRIPT.map(([after, receiver, state, answer]) =>
      window.setTimeout(() => {
        setDeliveries((all) =>
          all.map((one, i) =>
            i === receiver ? { state, attempts: answer ? [...one.attempts, answer] : one.attempts } : one,
          ),
        );
      }, after),
    );
  }

  return (
    <div className="demo">
      {children}
      <div className="demo__event">
        <pre>
          <code>{`{
  "type": "order.paid",
  "payload": { "order": 1042 }
}`}</code>
        </pre>
        <FoldSend {...SEND_LOOK} label="Send this event" successLabel="Accepted" onSend={play} />
        <p>A demo. It plays in your browser and sends nothing.</p>
      </div>
      <ul className="demo__receivers">
        {RECEIVERS.map(({ bird, url }, i) => {
          const { state, attempts } = deliveries[i] as Delivery;
          return (
            <li key={url} data-state={state}>
              <Bird name={bird} className="demo__bird" />
              <div>
                <strong>{url}</strong>
                <span className="demo__state">
                  <span aria-hidden="true">
                    <StatusMark {...MARK_LOOK} status={MARKS[state]} />
                  </span>
                  {state}
                </span>
                <ol aria-label="Attempts">
                  {attempts.map((status, n) => (
                    <li key={n}>
                      Attempt {n + 1} <b data-ok={status === 200}>{status}</b>
                    </li>
                  ))}
                </ol>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
