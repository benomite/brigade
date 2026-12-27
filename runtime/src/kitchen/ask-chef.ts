import { LABELS } from "./decide.ts";
import type { Gestures } from "./gestures.ts";
import { OTHER_REQUEST } from "../shared/index.ts";
import { linksOf } from "../code-host/index.ts";
import { BRIGADE_REPO } from "../ticket-store/index.ts";

export async function askChef(act: Gestures, n: number, says: string, question: string) {
  await act.labels(n, [LABELS.parkedChef], [LABELS.parked]);
  await act.comment(n, `${says}Parked for the chef: ${question}`);
}

export async function parkForSupervisor(act: Pick<Gestures, "labels" | "comment">, n: number, why: string, from = [LABELS.inPass, LABELS.taken]) {
  await act.comment(n, `Parked for the supervisor: ${why}`);
  await act.labels(n, [LABELS.parked], from);
}

export type Block = { cause: string; who: string; gesture: string; defect?: number; fix?: number };
const CANNOT = "the kitchen cannot unblock it: ";
const isBlock = (body = "") => /^(?:The kitchen's \w+: )?Parked for the chef: [^\n]*the kitchen cannot unblock it: /.test(body);
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

export async function askChefBlocked(act: Gestures, n: number, says: string, block: Block, brigade = BRIGADE_REPO) {
  const fix = typeof block.fix === "number" ? `; its fix waits for its merge: ${linksOf("github", brigade).delivery(block.fix)}` : "";
  const defect = typeof block.defect === "number" ? `\nKitchen defect: ${linksOf("github", brigade).issue(block.defect)}${fix}` : "";
  await askChef(act, n, says, `${CANNOT}${flat(block.cause)}\nWho can act: ${flat(block.who)}\nWhat to do: ${flat(block.gesture)}${defect}\nAn answer in words cannot lift it: no cook takes it again before the cause is gone; then the supervisor puts it back on the rail.`);
}

export async function answeredBlock(act: Gestures, n: number): Promise<boolean> {
  const bodies = (await act.comments(n)).map((one) => one.body), at = bodies.findLastIndex((body) => OTHER_REQUEST.test(body));
  const answers = bodies.slice(at + 1).filter((body) => /^<!--\s*brigade:reponse\b/.test(body));
  if (at < 0 || !isBlock(bodies[at]) || answers.length === 0 || answers.some((body) => body.includes("\n\nFiles written on "))) return false;
  const said = bodies[at] as string;
  await askChef(act, n, "", `your answer cannot lift what blocks it, so no cook takes it again; ${said.slice(said.indexOf(CANNOT))}`);
  return true;
}

export const blockedLast = (last: string | undefined) => (isBlock(last) ? last : undefined);
