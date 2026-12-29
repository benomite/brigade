// @ts-check
import { markRepository } from "./mark-of-drop.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

const SLIDES = "application/x-brigade-projet";

/**
 * @param {{
 *   bar: HTMLElement,
 *   pont: import("../bridge.d.ts").Bridge,
 *   projects: () => readonly Project[],
 *   open: (project: Project) => unknown,
 *   setOpinion: (said: import("../../removal.ts").Opinion) => void,
 * }} env
 */
export function holdTheTidyOfTheBar({ bar, pont: brigade, projects, open, setOpinion }) {
  /** @type {{ nom: string, rang: number | undefined } | undefined} */
  let slides;
  /** @param {DragEvent} event */
  const slidesHere = (event) => slides !== undefined && event.dataTransfer?.types.includes(SLIDES) === true;
  function finishSlides() {
    slides = undefined;
    markRepository(bar, undefined, "avant");
    for (const entry of bar.children) entry.classList.toggle("glissee", false);
  }
  /** @param {string} name @param {number} rank */
  async function tidy(name, rank) {
    const refusal = await brigade.ranger(name, rank);
    if (refusal !== undefined) setOpinion({ titre: `“${name}” was not moved in the bar`, lignes: [refusal] });
  }
  bar.addEventListener("dragover", (event) => {
    if (!slidesHere(event) || event.dataTransfer === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  });
  bar.addEventListener("drop", (event) => {
    if (slides === undefined || !slidesHere(event)) return;
    event.preventDefault();
    const { nom: name, rang: rank } = slides;
    finishSlides();
    if (rank !== undefined) void tidy(name, rank);
  });
  bar.addEventListener("dragleave", (event) => {
    if (slides === undefined || bar.contains(/** @type {Node | null} */ (event.relatedTarget))) return;
    slides.rang = undefined;
    markRepository(bar, undefined, "avant");
  });
  /** @param {HTMLElement} entry @param {Project} project */
  return function renderTidyable(entry, project) {
    entry.draggable = true;
    entry.addEventListener("dragstart", (event) => {
      slides = { nom: project.nom, rang: undefined };
      event.dataTransfer?.setData(SLIDES, project.nom);
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      entry.classList.toggle("glissee", true);
    });
    entry.addEventListener("dragover", (event) => {
      if (slides === undefined || !slidesHere(event)) return;
      const of = projects().findIndex(({ nom: name }) => name === slides?.nom);
      const to = projects().indexOf(project);
      slides.rang = of === to ? undefined : to;
      markRepository(bar, slides.rang === undefined ? undefined : entry, of > to ? "avant" : "apres");
    });
    entry.addEventListener("drop", (event) => {
      if (!slidesHere(event) || slides?.nom !== project.nom || slides.rang !== undefined) return;
      event.preventDefault();
      event.stopPropagation();
      finishSlides();
      void open(project);
    });
    entry.addEventListener("dragend", finishSlides);
  };
}
