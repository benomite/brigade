import { button } from "../../components/button/button.js";

export const WIDTH_MINIMAL = 280;
export const REMAINS_AT_RAIL = 640;
export const WIDTH_BY_DEFAULT = 360;
export const KEY_OF_PANELS = "brigade.panneau-du-second";
const NOT_AT_KEYBOARD = 16;

/** @typedef {{ largeur: number, replie: boolean }} Panel */
/** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} Storage */
/** @typedef {{ panneaux: Map<string, Panel>, lisible: boolean }} Held */

/**
 * @param {number} width
 * @param {number | undefined} available
 */
export function bound(width, available) {
  const high = available === undefined || !Number.isFinite(available) ? Infinity : available - REMAINS_AT_RAIL;
  return Math.round(Math.max(WIDTH_MINIMAL, Math.min(width, high)));
}

/**
 * @param {Storage | undefined} storage
 * @returns {Held}
 */
export function readThePanels(storage) {
  /** @type {Map<string, Panel>} */
  const panels = new Map();
  if (storage === undefined) return { panneaux: panels, lisible: true };
  let readOnes;
  try {
    const raw = storage.getItem(KEY_OF_PANELS);
    if (raw === null) return { panneaux: panels, lisible: true };
    readOnes = JSON.parse(raw);
  } catch {
    return { panneaux: panels, lisible: false };
  }
  if (readOnes === null || typeof readOnes !== "object" || Array.isArray(readOnes)) return { panneaux: panels, lisible: false };
  for (const [name, readOne] of Object.entries(readOnes)) {
    if (readOne === null || typeof readOne !== "object") continue;
    panels.set(name, {
      largeur: typeof readOne.largeur === "number" && Number.isFinite(readOne.largeur) ? Math.max(WIDTH_MINIMAL, Math.round(readOne.largeur)) : WIDTH_BY_DEFAULT,
      replie: readOne.replie === true,
    });
  }
  return { panneaux: panels, lisible: true };
}

/**
 * @param {Held} retainedOnes
 * @param {string} project
 * @returns {Panel}
 */
export const panelOf = (retainedOnes, project) => retainedOnes.panneaux.get(project) ?? { largeur: WIDTH_BY_DEFAULT, replie: false };

/**
 * @param {Storage | undefined} storage
 * @param {Held} retainedOnes
 * @param {string} project
 * @param {Panel} panel
 */
export function holdThePanel(storage, retainedOnes, project, panel) {
  retainedOnes.panneaux.set(project, { largeur: Math.round(panel.largeur), replie: panel.replie });
  if (storage === undefined || !retainedOnes.lisible) return false;
  try {
    storage.setItem(KEY_OF_PANELS, JSON.stringify(Object.fromEntries(retainedOnes.panneaux)));
    return true;
  } catch {
    return false;
  }
}

const SVG = "http://www.w3.org/2000/svg";

/** @param {{ document: Document, colonne: HTMLElement, tete: HTMLElement, stockage: Storage | undefined, disponible: () => number | undefined }} options */
export function mountThePanel({ document, colonne: column, tete: head, stockage: storage, disponible: available }) {
  const retainedOnes = readThePanels(storage);
  /** @type {string | undefined} */
  let project;
  let active = false;

  const edge = document.createElement("button");
  edge.type = "button";
  edge.id = "bord-du-second";
  edge.ariaLabel = "Resize the second's panel (drag; its width is kept)";
  edge.title = "Drag to resize — the width is kept";
  edge.append(document.createElement("span"));
  column.prepend(edge);

  const fold = button(document, "", undefined, { sorte: "discret" });
  fold.id = "replier-second";
  const chevron = document.createElementNS(SVG, "svg");
  chevron.setAttribute("viewBox", "0 0 16 16");
  chevron.setAttribute("aria-hidden", "true");
  const trait = document.createElementNS(SVG, "path");
  trait.setAttribute("d", "M6 3 L11 8 L6 13");
  chevron.append(trait);
  fold.append(chevron);
  head.append(fold);

  /** @param {number} width */
  const showWidth = (width) => column.style.setProperty("--largeur-du-second", `${bound(width, available())}px`);

  function set() {
    const panel = project === undefined ? undefined : panelOf(retainedOnes, project);
    const folded = active && panel?.replie === true;
    edge.hidden = !active || folded;
    fold.hidden = !active;
    column.toggleAttribute("data-replie", folded);
    fold.ariaExpanded = String(!folded);
    fold.ariaLabel = folded ? "Unfold the second's panel" : "Fold the second's panel";
    fold.title = fold.ariaLabel;
    if (panel !== undefined && active) showWidth(panel.largeur);
    else column.style.removeProperty("--largeur-du-second");
  }

  /** @param {Partial<Panel>} change */
  function change(change) {
    if (project === undefined) return;
    holdThePanel(storage, retainedOnes, project, { ...panelOf(retainedOnes, project), ...change });
    set();
  }

  fold.addEventListener("click", () => change({ replie: !(project !== undefined && panelOf(retainedOnes, project).replie) }));

  /** @type {{ x: number, largeur: number, pointeur: number } | undefined} */
  let pulls;
  /** @param {PointerEvent} event */
  const widthPulled = (event) => (pulls === undefined ? 0 : bound(pulls.largeur + pulls.x - event.clientX, available()));
  edge.addEventListener("pointerdown", (event) => {
    if (project === undefined) return;
    event.preventDefault();
    pulls = { x: event.clientX, largeur: bound(panelOf(retainedOnes, project).largeur, available()), pointeur: event.pointerId };
    edge.setPointerCapture?.(event.pointerId);
    column.toggleAttribute("data-tire", true);
  });
  edge.addEventListener("pointermove", (event) => {
    if (pulls === undefined) return;
    showWidth(widthPulled(event));
  });
  /** @param {PointerEvent} event */
  const release = (event) => {
    if (pulls === undefined) return;
    const width = widthPulled(event);
    edge.releasePointerCapture?.(pulls.pointeur);
    pulls = undefined;
    column.toggleAttribute("data-tire", false);
    change({ largeur: width });
  };
  edge.addEventListener("pointerup", release);
  edge.addEventListener("pointercancel", release);
  edge.addEventListener("keydown", (event) => {
    if (project === undefined || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
    event.preventDefault();
    const width = bound(panelOf(retainedOnes, project).largeur, available());
    change({ largeur: bound(width + (event.key === "ArrowLeft" ? NOT_AT_KEYBOARD : -NOT_AT_KEYBOARD), available()) });
  });

  return {
    /**
     * @param {string | undefined} name
     * @param {boolean} inProgress
     */
    poser(name, inProgress) {
      project = name;
      active = name !== undefined && inProgress;
      set();
    },
    reborner: () => set(),
    replie: () => column.hasAttribute("data-replie"),
  };
}
