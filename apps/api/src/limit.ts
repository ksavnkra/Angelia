/**
 * Counts what each key does in windows of fixed length. Returns the seconds until the next window for a key that did
 * too much, and otherwise 0. All counts are dropped together, so the map cannot grow for ever.
 *
 * shortcut: every process counts for itself, move the counts to Redis before running more than one API.
 */
export function limiter(most: number, seconds: number): (key: string) => number {
  let counts = new Map<string, number>();
  let end = 0;
  return (key) => {
    const now = Date.now();
    if (now >= end) {
      counts = new Map();
      end = now + seconds * 1000;
    }
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count > most ? Math.ceil((end - now) / 1000) : 0;
  };
}
