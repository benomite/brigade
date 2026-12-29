export const REFUSAL_CODES = [
  "sandbox-unusable", "configuration-invalid", "clone-missing", "already-served", "door-not-open", "proxy-port-set",
  "clone-failed", "fetch-blocked", "push-blocked", "decisions-not-written", "hand-written-line", "handed-over-elsewhere", "kitchen-not-joinable",
  "not-served", "station-not-allowed",
  "unexpected",
] as const;

export type RefusalCode = (typeof REFUSAL_CODES)[number];
