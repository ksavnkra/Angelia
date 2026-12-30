const LEVELS = { info: 30, warn: 40, error: 50 };
type Level = keyof typeof LEVELS;

/**
 * Writes one JSON object per line, in the shape that Fastify's logger has, so that one tool reads the lines of every
 * program. LOG_LEVEL says from which level on, and anything unknown, such as "silent", means nothing at all.
 */
export function logger(name: string): Record<Level, (msg: string, fields?: object) => void> {
  const at = (level: Level) => (msg: string, fields?: object) => {
    const least = LEVELS[(process.env.LOG_LEVEL ?? "info") as Level] ?? Infinity;
    if (LEVELS[level] < least) return;
    process.stdout.write(`${JSON.stringify({ level: LEVELS[level], time: Date.now(), name, msg, ...fields })}\n`);
  };
  return { info: at("info"), warn: at("warn"), error: at("error") };
}
