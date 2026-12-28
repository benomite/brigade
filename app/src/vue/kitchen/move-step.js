// @ts-check
/** @param {import("../../projects/projects.ts").MoveInProgress["etape"]} step */
export function sentenceOfMoveStep(step) {
  return step === "demandee" ? "asked: it cooks here until the other is ready" : step === "acceptee" ? "accepted: its kitchen is closing here" : "handed over: it opens there in a moment";
}
