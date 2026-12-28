// @ts-check
import { block, folded } from "../bricks.js";
import { lineError } from "../components/line-error/line-error.js";

export const AT_PHONE = "GitHub was reached, and did not give this project's queue as the app expects. This phone tries again every 30 s.";

/**
 * @param {Document} document
 * @param {{ line: string, detail: string }} older
 */
export function olderKitchen(document, older) {
  const fold = document.createElement("details");
  fold.append(block(document, "summary", older.line), block(document, "p", older.detail));
  return fold;
}

/**
 * @param {Document} document
 * @param {{ line: string, detail: string }} refusal
 */
export function refusedKitchen(document, refusal) {
  return folded(document, { titre: refusal.line, resume: "" }, [block(document, "p", refusal.detail)]);
}

/**
 * @param {Document} document
 * @param {import("../../box.ts").Failure & { projet: string }} receivedOne
 * @param {string} morePilotable
 */
export function obtainedInOneLine(document, receivedOne, morePilotable) {
  const [line, suite] = receivedOne.atteinte ? ["the station answered, but not as the app expects", morePilotable] : ["the station did not answer", undefined];
  return [lineError(document, line, suite === undefined ? receivedOne.erreur : `${receivedOne.erreur}\n\n${suite}`)];
}
