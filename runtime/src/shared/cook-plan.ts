// A cook's plan (#4052): the few steps it writes in its messages as a `PLAN:` block, one line per step: `- [x]` done,
// `- [>]` in progress, `- [ ]` next. The kitchen keeps the last block of a cook's stream in one comment of its own on the
// ticket (`PLAN_HEAD`, then the same lines, cook-plan.ts); the app reads that comment and draws the steps on the card.
// No `node:` import: the app uses it too.
export type PlanStep = { text: string; state: "done" | "doing" | "next" };
export const PLAN_HEAD = "The kitchen: its cook's plan";
const MAX_STEPS = 8;
const MAX_TEXT = 100;
const STATES: Record<string, PlanStep["state"]> = { x: "done", X: "done", ">": "doing", " ": "next" };
const MARKS: Record<PlanStep["state"], string> = { done: "x", doing: ">", next: " " };
const STEP = /^\s*[-*]\s+\[([ xX>])\]\s+(\S.*?)\s*$/;

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).trimEnd()}…` : text);

// The steps of the last block of `text` that opens with the line `head`, at most eight; null without one that has a step.
export function planIn(text: string, head = "PLAN:"): PlanStep[] | null {
  const lines = text.split(/\r?\n/);
  for (let at = lines.length - 1; at >= 0; at--) {
    if (lines[at]?.trim() !== head) continue;
    const steps: PlanStep[] = [];
    for (const line of lines.slice(at + 1)) {
      const step = STEP.exec(line);
      if (step === null && line.trim() === "" && steps.length === 0) continue;
      if (step === null) break;
      steps.push({ text: cut(step[2] as string), state: STATES[step[1] as string] as PlanStep["state"] });
    }
    if (steps.length > 0) return steps.slice(0, MAX_STEPS);
  }
  return null;
}

// The kitchen's comment that holds the plan: `planIn(body, PLAN_HEAD)` reads it back.
export const planComment = (steps: readonly PlanStep[]): string => [PLAN_HEAD, "", ...steps.map(({ text, state }) => `- [${MARKS[state]}] ${text}`)].join("\n");
