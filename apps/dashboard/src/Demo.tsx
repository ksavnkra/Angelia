import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bird } from "./Bird.tsx";
import type { BirdName } from "./Bird.tsx";
import { MARK_LOOK, SEND_LOOK } from "./looks.ts";
import { Routes } from "./Routes.tsx";
import FoldSend from "./vendor/react-bits/FoldSend.tsx";
import StatusMark from "./vendor/react-bits/StatusMark.tsx";

type State = "Pending" | "Delivering" | "Retrying" | "Succeeded";

const MARKS = { Pending: "pending", Delivering: "running", Retrying: "failed", Succeeded: "done" } as const;

const RECEIVERS: { bird: BirdName; url: string }[] = [
  { bird: "hill", url: "shop.example/orders" },
  { bird: "maroon", url: "mail.example/receipts" },
  { bird: "yellow", url: "stock.example/hooks" },
];

/** What happens after sending: when, to which receiver, and the answer if one came. */
const SCRIPT: { after: number; receiver: number; state: State; answer?: number }[] = [
  { after: 500, receiver: 0, state: "Delivering" },
  { after: 600, receiver: 1, state: "Delivering" },
  { after: 700, receiver: 2, state: "Delivering" },
  { after: 1500, receiver: 0, state: "Succeeded", answer: 200 },
  { after: 1900, receiver: 1, state: "Retrying", answer: 503 },
  { after: 2300, receiver: 2, state: "Succeeded", answer: 200 },
  { after: 4000, receiver: 1, state: "Delivering" },
  { after: 5000, receiver: 1, state: "Succeeded", answer: 200 },
];

/** One event on its way to three receivers, one of which fails at first. Plays in the browser and sends nothing. */
export function Demo({ children }: { children: ReactNode }) {
  /** How much of the script has happened. */
  const [step, setStep] = useState(SCRIPT.length);
  const timers = useRef<number[]>([]);

  function play() {
    // A second click starts over.
    timers.current.forEach(clearTimeout);
    setStep(0);
    timers.current = SCRIPT.map(({ after }, i) => window.setTimeout(() => setStep(i + 1), after));
  }

  // Plays once by itself, for those who do not mind things that move.
  useEffect(() => {
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) timers.current = [window.setTimeout(play, 1200)];
    return () => timers.current.forEach(clearTimeout);
  }, []);

  const flights = RECEIVERS.map((_, i) => {
    const at = SCRIPT.slice(0, step).findLastIndex(({ receiver }) => receiver === i);
    const now = SCRIPT[at];
    const next = SCRIPT.slice(at + 1).find(({ receiver }) => receiver === i);
    // A letter that was turned away comes back faster than it went.
    const time = now?.state === "Retrying" ? 900 : now && next ? next.after - now.after : 0;
    return { state: now?.state ?? ("Pending" as const), attempt: at, time };
  });

  return (
    <div className="demo">
      <Routes flights={flights} />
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
          const state = flights[i]?.state ?? "Pending";
          return (
            <li key={url} data-state={state}>
              <Bird name={bird} className="demo__bird" />
              <div className="demo__receiver">
                <strong>{url}</strong>
                <span className="demo__state">
                  <span aria-hidden="true">
                    <StatusMark {...MARK_LOOK} status={MARKS[state]} />
                  </span>
                  {state}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <table className="demo__log">
        <thead>
          <tr>
            <th scope="col">After</th>
            <th scope="col">Receiver</th>
            <th scope="col">Attempt</th>
            <th scope="col">Answer</th>
            <th scope="col">What follows</th>
          </tr>
        </thead>
        <tbody>
          {SCRIPT.map(({ after, receiver, answer }, i) => {
            if (!answer) return null;
            const before = SCRIPT.slice(0, i).filter((one) => one.receiver === receiver && one.answer).length;
            return (
              // Rows still to come keep their place, so the page does not jump.
              <tr key={after} data-shown={i < step}>
                <td>{(after / 1000).toFixed(1)} s</td>
                <td>{RECEIVERS[receiver]?.url}</td>
                <td>{before + 1}</td>
                <td>
                  <b data-ok={answer === 200}>{answer}</b>
                </td>
                <td>{answer === 200 ? "Delivered" : "Tries again"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
