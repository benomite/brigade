// @ts-check
import { icon } from "../components/element/element.js";
import { brand as brandOfPill, shapeOf } from "../components/pill/pill.js";
import { ADD_ONE_PROJECT, THIS_COMPUTER } from "../lexicon/lexicon.js";
import { hourShort } from "../rail/age-of-rail.js";
import { logoOfBrigade } from "./logo-of-brigade.js";

/** @typedef {import("../../bar.ts").Shown} Configuration */
/** @typedef {Configuration["projets"][number]} Project */

/** @param {Configuration} configuration */
export const sayOfNotRead = (configuration) =>
  configuration.nonRelu === undefined
    ? ""
    : [
        `${configuration.chemin} changed, and could not be re-read:`,
        `  → ${configuration.nonRelu}`,
        "Your projects are the ones from before, and nothing is closed. The app re-reads it as soon as it changes.",
      ].join("\n");

/**
 * @param {Configuration} configuration
 * @param {string} example
 */
export const sayOfRefused = (configuration, example) =>
  [
    "The app could not read your projects file, and does not touch it.",
    "",
    configuration.chemin,
    `  → ${configuration.refus}`,
    "",
    "Its shape — nothing in it is to be copied as is, each value between < > is to be replaced:",
    "",
    example,
    "",
    "The app re-reads this file as soon as it changes: fix it, and it follows.",
  ].join("\n");

/**
 * @param {Document} document
 * @param {{ bar: HTMLElement, configuration: () => Configuration, heldOnes: Map<string, import("../../facts.ts").Drawable>, outsideLines: Map<string, string>, itselfLit: (project: Project) => boolean, renderTidyable: (entry: HTMLElement, project: Project) => void, open: (project: Project) => void, openAll: () => void, openAddition: () => void, setOpinion: (said: import("../../removal.ts").Opinion) => void }} env
 */
export function holdTheBar(document, { bar, configuration, heldOnes, outsideLines, itselfLit, renderTidyable, open, openAll, openAddition, setOpinion }) {
  /** @type {Map<string, HTMLElement>} */
  const pills = new Map();
  /** @param {string} name */
  function markPill(name) {
    const setOne = pills.get(name);
    if (setOne === undefined) return;
    const held = heldOnes.get(name);
    delete setOne.dataset.ton;
    delete setOne.dataset.forme;
    setOne.dataset.lu = held === undefined ? "en-cours" : "tableau" in held ? "oui" : "non";
    if (held !== undefined && "tableau" in held && held.tableau.ton !== undefined) {
      setOne.dataset.ton = held.tableau.ton;
      const shape = shapeOf(held.tableau.ton);
      if (shape !== undefined) setOne.dataset.forme = shape;
    }
    const outsideLine = outsideLines.get(name);
    const said =
      outsideLine !== undefined
        ? `offline since ${hourShort(outsideLine)}${held !== undefined && "tableau" in held ? ` — ${held.tableau.mot ?? held.tableau.etat} when last read` : ""}`
        : held === undefined
          ? "first read in progress…"
          : "tableau" in held
            ? (held.tableau.mot ?? held.tableau.etat)
            : `no facts read — ${held.titre}`;
    setOne.textContent = held !== undefined && !("tableau" in held) ? "!" : "";
    const entry = /** @type {HTMLElement} */ (setOne.parentElement);
    entry.title = `${name} — ${said}`;
    entry.ariaLabel = entry.title;
  }
  /** @param {Project} project */
  function entryOf(project) {
    const entry = icon(document, "", project.nom, () => void open(project));
    const label = document.createElement("span");
    label.className = "sigle-de-case";
    label.textContent = project.etiquette;
    entry.append(label);
    renderTidyable(entry, project);
    entry.classList.toggle("refuse", project.refus !== undefined);
    const tab = project.couleurs?.onglet;
    entry.classList.toggle("teinte", tab !== undefined);
    if (tab !== undefined) entry.style.setProperty("--teinte", tab);
    if (itselfLit(project)) {
      const setOne = brandOfPill(document, undefined, { coin: true });
      entry.append(setOne);
      pills.set(project.nom, setOne);
      markPill(project.nom);
    }
    return entry;
  }
  return {
    markPill,
    pill: (/** @type {string} */ word, /** @type {string | undefined} */ your) => Object.assign(brandOfPill(document, your), { title: word }),
    setTheEntries() {
      const { projets: projects, partages: shareds = [] } = configuration();
      pills.clear();
      bar.replaceChildren(
        ...projects.map(entryOf),
        ...shareds.map((shared) => {
          const entry = icon(document, "", shared.illisible === undefined ? `${shared.nom} · no folder on ${THIS_COMPUTER}` : `${shared.nom} · 404`, () =>
            setOpinion({ titre: shared.nom, lignes: [shared.illisible ?? `No folder on ${THIS_COMPUTER}: it is prepared when you open the project here.`] }),
          );
          entry.classList.toggle("refuse", true);
          entry.classList.toggle("partage", true);
          entry.classList.toggle("illisible", shared.illisible !== undefined);
          entry.textContent = shared.sigle;
          return entry;
        }),
      );
    },
    setTheEnds() {
      const entry = icon(document, "", "All projects", openAll);
      entry.id = "entree-tous";
      entry.append(logoOfBrigade());
      const foot = icon(document, "+", ADD_ONE_PROJECT, openAddition);
      foot.id = "entree-ajout";
      bar.prepend(entry);
      bar.append(foot);
      const { listePasAJour: outOfDate } = configuration();
      if (outOfDate !== undefined) {
        const late = document.createElement("span");
        late.id = "liste-pas-a-jour";
        late.textContent = outOfDate.lueLe === null ? "not up to date" : `not up to date\nlist of ${new Date(outOfDate.lueLe).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
        bar.append(late);
      }
    },
  };
}
