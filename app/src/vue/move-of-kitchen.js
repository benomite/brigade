// @ts-check
import { sentenceOfMoveStep } from "./move-step.js";

// Un déménagement en route, après la station où il cuit encore : vers où, et où il en est au survol.
/** @param {Document} document @param {import("../projects/projects.ts").MoveInProgress} inProgress */
export function inMovement(document, inProgress) {
  const step = sentenceOfMoveStep(inProgress.etape);
  const said = document.createElement("span");
  said.textContent = ` · moving to ${inProgress.vers}…`;
  said.className = "en-mouvement";
  said.title = [`moving ${step}`, inProgress.dit].filter((line) => line !== "").join("\n");
  return said;
}

// Le déménagement dont le choix est ouvert — pour quel projet —, s'il part, et vers quelle station (son gist).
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
