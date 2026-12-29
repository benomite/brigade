// @ts-check
import { button } from "../components/button/button.js";
import { clickable, created, tab } from "../components/element/element.js";
import { CANCEL, THIS_COMPUTER } from "../lexicon/lexicon.js";

/** @typedef {import("../../terminals.ts").Terminal} Terminal */
/** @typedef {{ id: string, titre: string }} Page */

export const STATION_STOPPED = `${THIS_COMPUTER}'s station is not running`;
const SECOND_OPENING = "the second is opening…";

/**
 * @param {{ sansStation?: boolean }} project
 * @param {number} taken
 * @returns {{ dit: string, survol: string } | undefined}
 */
export function labelOfStation(project, taken) {
  if (project.sansStation === true) return { dit: `${THIS_COMPUTER} · stopped`, survol: STATION_STOPPED };
  return taken > 0 ? { dit: "cooking", survol: `${taken} ticket${taken === 1 ? "" : "s"} taken, read on GitHub` } : undefined;
}

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {{ menu: readonly Page[], headings: readonly { id: string, titre: string }[], conversation: Page | undefined, selectedPage: string | undefined, headingShown: string | undefined, choosePage: (id: string) => void, chooseHeading: (id: string) => void }} what
 */
export function tabsOfTheProject(doc, { menu, headings, conversation, selectedPage, headingShown, choosePage, chooseHeading }) {
  /** @param {Page} page */
  const ofPage = ({ id, titre: title }) => tab(doc, title, () => choosePage(id), selectedPage === id);
  return [
    ...menu.map(ofPage),
    ...headings.map(({ titre: title, id }) => tab(doc, title, () => chooseHeading(id), headingShown === id)),
    ...(conversation === undefined ? [] : [ofPage(conversation)]),
  ];
}

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {{ right: Terminal | undefined, second: Terminal | undefined, shells: readonly Terminal[], openable: boolean, showARight: (id: number | undefined) => void, openShell: () => void }} what
 */
export function tabsOfTheTerminals(doc, { right, second, shells, openable, showARight, openShell }) {
  /**
   * @param {string} title
   * @param {number | undefined} id
   */
  const terminal = (title, id) => tab(doc, title, () => showARight(id), id === undefined ? right === undefined || right.genre === "second" : id === right?.id);
  return [
    terminal(second?.titre ?? "Second", undefined),
    ...shells.map(({ titre: title, id }) => terminal(title, id)),
    ...(openable ? [clickable(doc, "+ shell", openShell)] : []),
  ];
}

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {{ machines: readonly { id: string, titre: string }[] }} choice
 * @param {{ openOn: (id: string) => void, cancel: () => void }} gestures
 */
export function machinesToOpenOn(doc, { machines }, { openOn, cancel }) {
  return [created(doc, "span", "open a shell on"), ...machines.map(({ id, titre: title }) => button(doc, title, () => openOn(id), { sorte: "secondaire" })), button(doc, CANCEL, cancel, { sorte: "discret" })];
}

/**
 * @param {import("../components/element/element.js").Fabrique} doc
 * @param {{ column: HTMLElement, noteElement: HTMLElement, project: { nom: string, refus?: string } | undefined, written: string, shows: Terminal | undefined, openable: boolean, resume: (id: number) => void }} what
 */
export function setTheNoteOfTheSecond(doc, { column, noteElement, project, written, shows, openable, resume }) {
  const note =
    project !== undefined && project.refus !== undefined
      ? `“${project.nom}” does not open: ${project.refus} — it has no second`
      : written !== ""
        ? written
        : (shows?.note ?? (openable ? SECOND_OPENING : ""));
  column.toggleAttribute("data-opening", note === SECOND_OPENING);
  if (shows?.aReprendre === true && note === shows.note) noteElement.replaceChildren(note, " ", button(doc, "resume", () => resume(shows.id), { sorte: "secondaire" }));
  else noteElement.textContent = note;
}
