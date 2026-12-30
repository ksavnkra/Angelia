import { createHmac, timingSafeEqual } from "node:crypto";

export interface AngeliaEvent<Payload = unknown> {
  /** Stays the same when the event is sent again. Store it, and skip what you have seen. */
  id: string;
  type: string;
  createdAt: string;
  payload: Payload;
}

/** The request is not from Angelia, or it is an old one sent again. Answer 400 and do nothing else. */
export class VerificationError extends Error {
  override name = "VerificationError";
}

/**
 * Checks that a request comes from Angelia, and returns the event in it. Throws a VerificationError if not.
 *
 * @param rawBody the body as it arrived. Parsed and written again, it can differ.
 * @param header the value of Angelia-Signature
 * @param secrets the endpoint's signing secret, or both while you change it
 */
export function verify<Payload = unknown>(
  rawBody: string | Uint8Array,
  header: string | string[] | null | undefined,
  secrets: string | string[],
  { toleranceSeconds = 300 } = {},
): AngeliaEvent<Payload> {
  if (typeof header !== "string") throw new VerificationError("There is no Angelia-Signature");
  const time = /^t=(\d+)(?=,|$)/.exec(header)?.[1];
  if (!time) throw new VerificationError("The Angelia-Signature has no time in it");

  const sent = [...header.matchAll(/,v1=([0-9a-f]{64})(?=,|$)/g)].map(([, hex]) => Buffer.from(hex as string, "hex"));
  const fits = [secrets].flat().some((secret) => {
    // An empty one would let anybody sign.
    if (!secret) throw new TypeError("The signing secret is empty");
    const expected = createHmac("sha256", secret).update(`${time}.`).update(rawBody).digest();
    return sent.some((signature) => timingSafeEqual(signature, expected));
  });
  if (!fits) throw new VerificationError("The signature does not fit the body");
  // Whoever recorded a request can send it again, but not with a new time.
  if (Math.abs(Date.now() / 1000 - Number(time)) > toleranceSeconds) throw new VerificationError("The signature is too old");

  return JSON.parse(typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody));
}
