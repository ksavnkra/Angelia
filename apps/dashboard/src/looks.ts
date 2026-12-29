// The React Bits components take their colours as props. These are the page's own.
export const KEY_LOOK = {
  width: 560,
  radius: 14,
  background: "var(--color-ink)",
  color: "var(--color-surface)",
  accent: "var(--color-leaf)",
};
export const SWITCH_LOOK = {
  width: 52,
  height: 28,
  trackColor: "var(--color-muted)",
  trackOnColor: "var(--color-ok)",
  thumbColor: "var(--color-surface)",
  thumbOnColor: "var(--color-surface)",
};
export const DELETE_LOOK = {
  size: "sm",
  radius: 999,
  glow: false,
  holdTime: 1200,
  backgroundColor: "var(--color-ground)",
  textColor: "var(--color-dead)",
  fillColor: "var(--color-dead)",
  fillTextColor: "var(--color-surface)",
} as const;
export const MARK_LOOK = {
  size: 22,
  strokeWidth: 2.4,
  color: "var(--color-ink)",
  doneColor: "var(--color-ok)",
  errorColor: "var(--color-dead)",
};
export const SEND_LOOK = {
  width: 190,
  height: 48,
  radius: 24,
  background: "var(--color-leaf)",
  color: "var(--color-ink)",
  successColor: "var(--color-ink)",
  errorColor: "var(--color-dead)",
};
export const SEGMENT_LOOK = {
  size: "lg",
  radius: 22,
  trackColor: "var(--color-surface)",
  textColor: "var(--color-ink)",
  thumbColor: "var(--color-ink)",
  activeTextColor: "var(--color-surface)",
} as const;
