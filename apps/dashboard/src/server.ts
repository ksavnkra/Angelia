import { useEffect, useState } from "react";

// The page and the server can live at two addresses, so that the page is there while the server is turned off.
const { VITE_SERVER_URL = "", VITE_WAKE_URL = "" } = import.meta.env ?? {};

export const serverUrl = (path: string): string => VITE_SERVER_URL + path;
/** What $ANGELIA stands for in the examples. */
export const serverAddress = (): string => VITE_SERVER_URL || location.origin;

/** "resting": it has been on long enough for today. "busy": it is doing something else. */
export type Readiness = "ready" | "resting" | "busy" | "failed";

interface Waker {
  /** Asks for the server to be turned on, and says what will come of it. */
  wake: () => Promise<string>;
  isUp: () => Promise<boolean>;
  everyMs?: number;
  giveUpAfterMs?: number;
}

export async function waitForServer({ wake, isUp, everyMs = 2_000, giveUpAfterMs = 240_000 }: Waker): Promise<Readiness> {
  let answer = "";
  // If nobody answers, the server may still be on.
  wake().then((state) => (answer = state), () => {});
  const giveUpAt = Date.now() + giveUpAfterMs;
  while (Date.now() < giveUpAt) {
    if (await isUp()) return "ready";
    if (answer === "resting" || answer === "busy") return answer;
    await new Promise((resolve) => setTimeout(resolve, everyMs));
  }
  return "failed";
}

async function wake(): Promise<string> {
  const response = await fetch(VITE_WAKE_URL, { method: "POST" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()).state;
}

async function isUp(): Promise<boolean> {
  try {
    return (await fetch(serverUrl("/v1/health"), { signal: AbortSignal.timeout(4_000) })).ok;
  } catch {
    return false;
  }
}

let readiness: Readiness | undefined = VITE_WAKE_URL ? undefined : "ready";
let waiting: Promise<Readiness> | undefined;

/** Everyone who asks waits for the same answer. After a bad one, the next to ask tries again. */
export function serverReady(): Promise<Readiness> {
  if (readiness === "ready") return Promise.resolve(readiness);
  waiting ??= waitForServer({ wake, isUp }).then((result) => {
    readiness = result;
    waiting = undefined;
    return result;
  });
  return waiting;
}

export const NOT_READY: Record<Exclude<Readiness, "ready">, string> = {
  resting: "The server has been on long enough for today, because it runs on a small budget. It is back tomorrow.",
  busy: "The server is running another project right now. Try again in an hour.",
  failed: "The server did not start. Try again in a minute.",
};

/** What to tell about the server, or nothing if it is there. */
export function useServerNews(): string | undefined {
  const [state, setState] = useState(readiness);
  useEffect(() => void serverReady().then(setState), []);
  if (state === "ready") return undefined;
  return state ? NOT_READY[state] : "The server sleeps while nobody is here. It is starting now, which takes a minute or two.";
}
