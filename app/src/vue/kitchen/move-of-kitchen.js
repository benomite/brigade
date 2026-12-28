// @ts-check
import { sentenceOfMoveStep } from "./move-step.js";

/**
 * @param {Document} document
 * @param {import("../../projects/projects.ts").MoveInProgress} inProgress
 */
export function inMovement(document, inProgress) {
  const step = sentenceOfMoveStep(inProgress.etape);
  const said = document.createElement("span");
  said.textContent = ` · moving to ${inProgress.vers}…`;
  said.className = "en-mouvement";
  said.title = [`moving ${step}`, inProgress.dit].filter((line) => line !== "").join("\n");
  return said;
}

/** @param {HTMLElement} choiceOfMove */
export function holdTheMove(choiceOfMove) {
  /** @type {{ projet: string, part: boolean, vers?: string } | undefined} */
  let now;
  return {
    get now() {
      return now;
    },
    /** @param {string} project */
    open(project) {
      now = { projet: project, part: false };
      return now;
    },
    close() {
      now = undefined;
      choiceOfMove.hidden = true;
      choiceOfMove.replaceChildren();
    },
  };
}
