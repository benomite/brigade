// @ts-check

import { buttonAction } from "../components/action-button/action-button.js";
import { created } from "../components/element/element.js";
import { sentence } from "../components/sentence/sentence.js";
import { lineError } from "../components/line-error/line-error.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */
/** @typedef {import("../../projects/request.ts").AccessBlocked} Access */
/** @typedef {import("../../projects/request.ts").FailureOfWorktree} Failure */
/** @typedef {import("../../projects/request.ts").Refusal} Refusal */
/** @typedef {import("../../projects/request.ts").FailureOfClone} Clone */

/**
 * @param {string | null} nextTrial
 * @param {number} now
 */
function nextTrialSays(nextTrial, now) {
  if (nextTrial === null) return "It is not retried by itself.";
  const instant = Date.parse(nextTrial);
  if (Number.isNaN(instant)) return "It is retried by itself.";
  const remains = instant - now;
  if (remains <= 0) return "Its retry is due now.";
  const hour = new Date(instant).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `Next retry at ${hour}, in ${Math.ceil(remains / 60_000)} min.`;
}

const DETAIL_OF_GIT = /\s*\(git: ([^)]*)\)\.?$/;

export const COPY = "copy the command";
export const COPIED = "copied";

/** @param {Access} access */
export const commandOf = (access) => /`([^`]+)`/.exec(access.geste)?.[1] ?? access.geste;

/**
 * @param {Fabrique} doc
 * @param {Access} access
 * @param {(command: string) => void} copy
 */
function accessSays(doc, access, copy) {
  const detail = DETAIL_OF_GIT.exec(access.raison)?.[1];
  const reason = access.raison.replace(DETAIL_OF_GIT, "").replace(/\.?$/, ".");
  const said = sentence(doc, "p", `${reason} ${access.geste}`);
  if (detail !== undefined) said.title = `git: ${detail}`;
  const gesture = buttonAction(doc, COPY, () => {
    copy(commandOf(access));
    const button = gesture.children[0];
    if (button !== undefined) button.textContent = COPIED;
  }, { recommande: true });
  const pose = created(doc, "div");
  pose.append(said, gesture);
  return pose;
}

/**
 * @param {Fabrique} doc
 * @param {Refusal} refusal
 */
function refusalSays(doc, refusal) {
  const pose = created(doc, "div");
  const action = created(doc, "p", refusal.action);
  action.className = "refus-action";
  pose.append(lineError(doc, refusal.message, refusal.code), action);
  return pose;
}

export const DETAILS = "details";
export const OPEN_ON_GITHUB = "open it on GitHub";

/** @param {number} seconds */
const retrySays = (seconds) => (seconds < 120 ? `${Math.max(1, Math.round(seconds))} s` : `${Math.round(seconds / 60)} min`);

/**
 * @param {Fabrique} doc
 * @param {Clone} clone
 * @param {(url: string) => void} open
 */
function cloneSays(doc, clone, open) {
  const pose = created(doc, "div");
  const gesture = sentence(doc, "p", clone.ou === "" ? clone.geste : `${clone.geste} ${clone.ou}`);
  gesture.className = "refus-action";
  pose.append(sentence(doc, "p", clone.raison), gesture);
  clone.liens.forEach((url, rank) => pose.append(buttonAction(doc, clone.liens.length === 1 ? OPEN_ON_GITHUB : `open ${url.replace(/^https:\/\/github\.com\//, "")}`, () => open(url), { recommande: rank === 0 })));
  pose.append(created(doc, "p", `Next retry within ${retrySays(clone.reessaieToutesLes)}: this turns green by itself once it is fixed.`));
  if (clone.detail !== "") {
    const details = created(doc, "details");
    const resume = created(doc, "summary", DETAILS);
    details.append(resume, created(doc, "pre", clone.detail));
    pose.append(details);
  }
  return pose;
}

/**
 * @param {Fabrique} doc
 * @param {{ acces?: Access | null, clone?: Clone | null, refus?: Refusal | null, worktree?: Failure | null, maintenant: number, copier: (command: string) => void, ouvrir?: (url: string) => void }} retenu
 */
export function setRepositoryHeld(doc, { acces: access, clone, refus: refusal, worktree, maintenant: now, copier: copy, ouvrir: open = () => {} }) {
  const blocked = access ?? worktree?.acces ?? null;
  const withoutCopy = blocked === null && clone !== null && clone !== undefined ? clone : null;
  const refuses = blocked === null && withoutCopy === null && refusal !== null && refusal !== undefined ? refusal : null;
  if (blocked === null && withoutCopy === null && refuses === null && (worktree === null || worktree === undefined)) return null;
  const pose = created(doc, "div");
  pose.className = "depot-retenu";
  pose.role = "alert";
  if (blocked !== null) {
    pose.append(accessSays(doc, blocked, copy));
    if (worktree !== null && worktree !== undefined) pose.append(created(doc, "p", nextTrialSays(worktree.prochainEssai, now)));
  } else if (withoutCopy !== null) {
    pose.append(cloneSays(doc, withoutCopy, open));
  } else if (refuses !== null) {
    pose.append(refusalSays(doc, refuses));
  } else if (worktree !== null && worktree !== undefined) {
    const reason = created(doc, "p", `The worktree of #${worktree.ticket} could not be prepared: ${worktree.raison}`);
    reason.title = worktree.raison;
    pose.append(reason, created(doc, "p", nextTrialSays(worktree.prochainEssai, now)));
  }
  return pose;
}

/**
 * @param {Fabrique} doc
 * @param {HTMLElement} container
 * @param {{ acces?: Access | null, clone?: Clone | null, refus?: Refusal | null, worktree?: Failure | null } | undefined} seenOne
 * @param {(url: string) => unknown} authorize
 */
export function setTheRepositoryHeldOfProject(doc, container, seenOne, authorize) {
  const retained = setRepositoryHeld(doc, { acces: seenOne?.acces ?? null, clone: seenOne?.clone ?? null, refus: seenOne?.refus ?? null, worktree: seenOne?.worktree ?? null, maintenant: Date.now(), copier: (command) => void navigator.clipboard.writeText(command), ouvrir: (url) => void authorize(url) });
  container.hidden = retained === null;
  container.replaceChildren(...(retained === null ? [] : [retained]));
}
