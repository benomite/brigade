export type PlanStep = { text: string; state: "done" | "doing" | "next" };
export const PLAN_HEAD = "The kitchen: its cook's plan";
const MAX_STEPS = 8, MAX_TEXT = 100;
const STATES: Record<string, PlanStep["state"]> = { x: "done", X: "done", ">": "doing", " ": "next" };
const MARKS: Record<PlanStep["state"], string> = { done: "x", doing: ">", next: " " };
const STEP = /^\s*[-*]\s+\[([ xX>])\]\s+(\S.*?)\s*$/;

const cut = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1).trimEnd()}…` : text);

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

export const planComment = (steps: readonly PlanStep[]): string => [PLAN_HEAD, "", ...steps.map(({ text, state }) => `- [${MARKS[state]}] ${text}`)].join("\n");
