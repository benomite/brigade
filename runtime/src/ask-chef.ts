// The supervisor's way to ask the chef: a TODO card carrying the question (#5385), never a comment that says it was "reported".
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export async function askChef(act: Gestures, n: number, says: string, question: string) {
  await act.labels(n, [LABELS.parkedChef]);
  await act.comment(n, `${says}Parked for the chef: ${question}`);
}
