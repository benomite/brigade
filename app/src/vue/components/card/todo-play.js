// @ts-check

import { button } from "../button/button.js";
import { lineError } from "../line-error/line-error.js";
import { RETRY } from "../../lexicon/lexicon.js";

/** @typedef {{ createElement(balise: string): any }} Fabrique */
/** @typedef {{ commit: string, merged: string[], neverPlayed: boolean }} PlayCard */
/** @typedef {{ launching: boolean, launched: boolean, failure: string | null, draft: string, said?: { envoi: true } | { parti: string } | { refus: string } }} PlayState */

const TITLES_SHOWN = 4;

/** @param {PlayCard} card */
export function lineOfWhatChanged({ merged, neverPlayed }) {
  if (neverPlayed) return "You have not played this project yet.";
  if (merged.length === 0) return "The base branch moved since you played.";
  const shown = merged.slice(0, TITLES_SHOWN).join("; ");
  const more = merged.length > TITLES_SHOWN ? ` and ${merged.length - TITLES_SHOWN} more` : "";
  return `Since you played: ${merged.length} ${merged.length === 1 ? "ticket" : "tickets"} merged. ${shown}${more}.`;
}

/**
 * @param {Fabrique} doc
 * @param {PlayCard} card
 * @param {PlayState} state
 * @param {{ play: () => void, write: (text: string) => void, answer: (text: string) => void }} gestures
 */
export function setThePlayCard(doc, card, state, { play, write, answer }) {
  const element = doc.createElement("div");
  element.className = "avis-du-todo carte-de-jeu";
  element.dataset.carte = "jouer";
  const title = doc.createElement("p");
  title.className = "question";
  title.textContent = "The build is ready to play";
  const changed = doc.createElement("p");
  changed.textContent = lineOfWhatChanged(card);
  const launch = button(doc, state.failure === null ? "Play the build" : RETRY, () => play(), { sorte: "recommande" });
  launch.dataset.geste = "jouer";
  launch.disabled = state.launching;
  const launchLine = doc.createElement("div");
  launchLine.className = "lancement";
  launchLine.append(launch);
  if (state.failure === null) {
    const hint = doc.createElement("span");
    hint.className = "indice";
    hint.textContent = state.launching ? "Launching…" : state.launched ? "Launched. Play, then answer below." : "Opens in one click.";
    launchLine.append(hint);
  }
  element.append(title, changed, launchLine);
  if (state.failure !== null) element.append(lineError(doc, state.failure, "", { classe: "refus", balise: "p" }));
  const field = doc.createElement("textarea");
  field.rows = 2;
  field.placeholder = "What did you think?";
  field.ariaLabel = "your answer after playing the build";
  field.value = state.draft;
  field.dataset.champ = "reponse-de-jeu";
  element.append(field);
  if (state.failure === null) {
    const send = button(doc, "Send my answer", () => answer(field.value), { sorte: "secondaire" });
    send.dataset.geste = "repondre-jeu";
    send.disabled = state.draft.trim() === "" || (state.said !== undefined && "envoi" in state.said);
    field.addEventListener("input", () => {
      write(field.value);
      send.disabled = field.value.trim() === "";
    });
    element.append(send);
    if (state.said !== undefined && "refus" in state.said) element.append(lineError(doc, state.said.refus, "", { classe: "refus", balise: "span" }));
    else if (state.said !== undefined) {
      const line = doc.createElement("span");
      line.className = "dite";
      line.textContent = "envoi" in state.said ? "sending to the second…" : state.said.parti;
      element.append(line);
    }
  } else field.addEventListener("input", () => write(field.value));
  return element;
}
