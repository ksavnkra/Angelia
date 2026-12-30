import { createHmac } from "node:crypto";
import http from "node:http";
import https from "node:https";

/** In milliseconds. The total covers everything, from the name lookup to the answer. */
const LIMITS = { connect: 5_000, total: 15_000 };
const KEPT_BYTES = 4096;

/** Either an answer, or the reason why there is none. */
export type Outcome = { status: number; body: string } | { error: string };

export const succeeded = (outcome: Outcome) => "status" in outcome && outcome.status >= 200 && outcome.status < 300;

/** "t" is the time in seconds. Each "v1" is a signature, so a second secret can add its own. */
export function signature(secret: string, body: string, time = Math.floor(Date.now() / 1000)): string {
  return `t=${time},v1=${createHmac("sha256", secret).update(`${time}.${body}`).digest("hex")}`;
}

/** Posts the body once. Never rejects, because a failure is an outcome like any other. */
export function send(url: string, secret: string, body: string, limits = LIMITS): Promise<Outcome> {
  return new Promise((resolve) => {
    const secure = new URL(url).protocol === "https:";
    // node:http and not fetch: it follows no redirects, and tells when the connection stands.
    const request = (secure ? https : http).request(url, {
      method: "POST",
      // A connection of its own. A kept one can be closed by the other side just as it is used again.
      agent: false,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
        "user-agent": "Angelia",
        "angelia-signature": signature(secret, body),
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
