// The supervisor's way to ask the chef: a TODO card carrying the question, never a comment that says it was "reported"; `parked` goes with it (#5579).
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export async function askChef(act: Gestures, n: number, says: string, question: string) {
  await act.labels(n, [LABELS.parkedChef], [LABELS.parked]);
  await act.comment(n, `${says}Parked for the chef: ${question}`);
}
