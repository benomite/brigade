// The supervisor's way to ask the chef: a TODO card carrying the question, never a comment that says it was "reported"; `parked` goes with it (#5579).
import { LABELS } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/gestures.ts";
import { OTHER_REQUEST } from "./shared/design/decisions.ts";
import { brigadeLinks } from "./code-host/links.ts";
import { BRIGADE_REPO } from "./ticket-store/github/kitchen-defect.ts";

export async function askChef(act: Gestures, n: number, says: string, question: string) {
  await act.labels(n, [LABELS.parkedChef], [LABELS.parked]);
  await act.comment(n, `${says}Parked for the chef: ${question}`);
}

// The kitchen's way to the supervisor: the reason first, then `parked` in place of `from` (`in-pass` and `taken`).
export async function parkForSupervisor(act: Pick<Gestures, "labels" | "comment">, n: number, why: string, from = [LABELS.inPass, LABELS.taken]) {
  await act.comment(n, `Parked for the supervisor: ${why}`);
  await act.labels(n, [LABELS.parked], from);
}

// A ticket the kitchen cannot unblock itself (a guard of the kitchen, a kitchen defect, a CI that gives no run) goes on the chef's card
// at once, by the supervisor's `blocked` gesture: what blocks it, who can act, the gesture, and the defect filed on Brigade with its fix (#6059).
export type Block = { cause: string; who: string; gesture: string; defect?: number; fix?: number };
const CANNOT = "the kitchen cannot unblock it: ";
const isBlock = (body = "") => /^(?:The kitchen's \w+: )?Parked for the chef: [^\n]*the kitchen cannot unblock it: /.test(body);
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

export async function askChefBlocked(act: Gestures, n: number, says: string, block: Block, brigade = BRIGADE_REPO) {
  const fix = typeof block.fix === "number" ? `; its fix waits for its merge: ${brigadeLinks(brigade).delivery(block.fix)}` : "";
  const defect = typeof block.defect === "number" ? `\nKitchen defect: ${brigadeLinks(brigade).issue(block.defect)}${fix}` : "";
  await askChef(act, n, says, `${CANNOT}${flat(block.cause)}\nWho can act: ${flat(block.who)}\nWhat to do: ${flat(block.gesture)}${defect}\nAn answer in words cannot lift it: no cook takes it again before the cause is gone; then the supervisor puts it back on the rail.`);
}

// A blocked ticket the chef answered in words (the app's `brigade:reponse`, with no file written) would only send a cook to the same
// wall: at its take, the kitchen says so on a new card instead, and no cook starts. An answer that brought files may have done the
// gesture, and the supervisor's `unpark` once the cause is gone leaves no answer after the block: both are taken. Only the last request
// to the chef counts, whatever it is: a new question after an `unpark` is answered like any other.
export async function answeredBlock(act: Gestures, n: number): Promise<boolean> {
  const bodies = (await act.comments(n)).map((one) => one.body), at = bodies.findLastIndex((body) => OTHER_REQUEST.test(body));
  const answers = bodies.slice(at + 1).filter((body) => /^<!--\s*brigade:reponse\b/.test(body));
  if (at < 0 || !isBlock(bodies[at]) || answers.length === 0 || answers.some((body) => body.includes("\n\nFiles written on "))) return false;
  const said = bodies[at] as string;
  await askChef(act, n, "", `your answer cannot lift what blocks it, so no cook takes it again; ${said.slice(said.indexOf(CANNOT))}`);
  return true;
}

// What the supervisor reads of a `parked:chef` ticket: only a block's last word, so it can put the ticket back on the rail once the cause is gone.
export const blockedLast = (last: string | undefined) => (isBlock(last) ? last : undefined);
