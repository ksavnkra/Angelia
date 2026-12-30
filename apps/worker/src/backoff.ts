export const MAX_ATTEMPTS = 10;

/**
 * Seconds until the next attempt, after this many. The limit starts at 10 and triples each time: the nine waits come
 * to 27 hours at most. The wait is anywhere below the limit ("full jitter"), so that deliveries which failed together
 * do not come back together.
 */
export const backoff = (attempts: number) => Math.random() * 10 * 3 ** (attempts - 1);
