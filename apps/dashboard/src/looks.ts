// The React Bits controls take their colours as props. These are the page's own.
export const KEY_LOOK = {
  width: 560,
  radius: 6,
  background: "var(--color-ink)",
  color: "var(--color-paper)",
  accent: "var(--color-accent)",
};
export const SWITCH_LOOK = {
  width: 52,
  height: 28,
  trackColor: "var(--color-muted)",
  trackOnColor: "var(--color-delivering)",
  thumbColor: "var(--color-paper)",
  thumbOnColor: "var(--color-paper)",
};
export const DELETE_LOOK = {
  size: "sm",
  radius: 6,
  glow: false,
  holdTime: 1200,
  backgroundColor: "var(--color-paper-2)",
  textColor: "var(--color-dead)",
  fillColor: "var(--color-dead)",
  fillTextColor: "var(--color-paper)",
} as const;
