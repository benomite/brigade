// The time of each step of the newcomer path, in a local file next to the projects file (one JSON line per step, each step once, with its seconds since the first opening),
// so that the bench walk reads the duration of every step from it (docs/newcomer-times.md).
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Followed, Prerequisites } from "./vue/bridge.d.ts";

export const STEPS = ["first-opening", "git-ready", "gh-ready", "claude-ready", "demo-offered", "demo-created", "kitchen-started", "ticket-taken", "pr-ready", "pr-merged", "add-project-opened"] as const;
export type StepOfPath = (typeof STEPS)[number];
export type RecordStep = (step: StepOfPath) => void;

export const isStepOfPath = (value: unknown): value is StepOfPath => STEPS.includes(value as StepOfPath);

export function readTheTimes(file: string): Array<{ step: StepOfPath; at: string; seconds: number }> {
  try {
    return readFileSync(file, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as { step: StepOfPath; at: string; seconds: number });
  } catch {
    return [];
  }
}

// A step is written the first time it happens, never again. A file that cannot be written never stops the app.
export function recorderOfTimes(file: string, now: () => number = Date.now): RecordStep {
  const before = readTheTimes(file);
  const seen = new Set(before.map(({ step }) => step));
  let first = before[0] === undefined ? undefined : Date.parse(before[0].at);
  return (step) => {
    if (seen.has(step)) return;
    seen.add(step);
    const at = now();
    first ??= at;
    try {
      mkdirSync(dirname(file), { recursive: true });
      appendFileSync(file, `${JSON.stringify({ step, at: new Date(at).toISOString(), seconds: Math.round((at - first) / 1000) })}\n`);
    } catch {
      // The record is for the bench, not for the newcomer.
    }
  };
}

export function recordPrerequisites(record: RecordStep, read: Prerequisites): void {
  for (const item of read.items) if (item.state === "ready" && (item.id === "git" || item.id === "gh" || item.id === "claude")) record(`${item.id}-ready`);
}

// A step seen late implies the ones before it: a poll that finds the pull request merged has the ticket taken and the pull request ready too.
export function recordFollowed(record: RecordStep, followed: Followed): void {
  if (followed.state !== "followed") return;
  const reached = ["queued", "cooking", "pr-open", "ready", "merged"].indexOf(followed.step);
  if (reached >= 1) record("ticket-taken");
  if (reached >= 3) record("pr-ready");
  if (reached >= 4) record("pr-merged");
}
