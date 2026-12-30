import { createHmac } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { checkHost, publicLookup } from "./address.ts";

/** In milliseconds. The total covers everything, from the name lookup to the answer. */
const LIMITS = { connect: 5_000, total: 15_000 };

export interface SendOptions {
  /** Development only: also sends to addresses that are not on the public internet. */
  allowLocal?: boolean;
  limits?: typeof LIMITS;
}
const KEPT_BYTES = 4096;

/** Either an answer, or the reason why there is none. */
export type Outcome = { status: number; body: string } | { error: string };

export const succeeded = (outcome: Outcome) => "status" in outcome && outcome.status >= 200 && outcome.status < 300;

/** "t" is the time in seconds. Each "v1" is the signature of one secret. While they are being changed there are two. */
export function signature(secrets: string[], body: string, time = Math.floor(Date.now() / 1000)): string {
  const sign = (secret: string) => createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
  return [`t=${time}`, ...secrets.map((secret) => `v1=${sign(secret)}`)].join();
}

/** Posts the body once. Never rejects, because a failure is an outcome like any other. */
export function send(
  url: string,
  secrets: string[],
  body: string,
  { allowLocal = false, limits = LIMITS }: SendOptions = {},
): Promise<Outcome> {
  return new Promise((resolve) => {
    const { protocol, hostname } = new URL(url);
    const secure = protocol === "https:";
    try {
      if (!allowLocal) checkHost(hostname);
    } catch (error) {
      return resolve({ error: (error as Error).message });
    }
    // node:http and not fetch: it follows no redirects, and tells when the connection stands.
    const request = (secure ? https : http).request(url, {
      method: "POST",
      // A connection of its own. A kept one can be closed by the other side just as it is used again.
      agent: false,
      lookup: allowLocal ? undefined : publicLookup,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
        "user-agent": "Angelia",
        "angelia-signature": signature(secrets, body),
      },
    });
    const giveUp = (after: number, what: string) =>
      setTimeout(() => request.destroy(new Error(`${what} within ${after / 1000} seconds`)), after);
    const connecting = giveUp(limits.connect, "No connection");
    const waiting = giveUp(limits.total, "No answer");
    const end = (outcome: Outcome) => {
      clearTimeout(connecting);
      clearTimeout(waiting);
      resolve(outcome);
    };

    request.on("socket", (socket) => socket.once(secure ? "secureConnect" : "connect", () => clearTimeout(connecting)));
    let answered = false;
    request.on("error", (error) => {
      if (!answered) end({ error: error.message });
    });
    request.on("response", (response) => {
      answered = true;
      const chunks: Buffer[] = [];
      let size = 0;
      response.on("data", (chunk: Buffer) => {
        chunks.push(chunk);
        size += chunk.length;
        if (size >= KEPT_BYTES) response.destroy();
      });
      response.on("error", () => {});
      // The status decides. If the rest breaks off or takes too long, what has come is kept.
      response.on("close", () => {
        const kept = Buffer.concat(chunks).subarray(0, KEPT_BYTES);
        // "stream" leaves out a character that was cut in half. Postgres cannot store a zero byte.
        const text = new TextDecoder().decode(kept, { stream: true }).replaceAll("\0", "\uFFFD");
        end({ status: response.statusCode as number, body: text });
      });
    });
    request.end(body);
  });
}
