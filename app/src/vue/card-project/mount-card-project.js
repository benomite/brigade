// @ts-check

import { openCardProject } from "./card-project.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {any} container
 * @param {{ projet: string, pont: Partial<Pick<import("../bridge.d.ts").Bridge, "lireUnFichierDuProjet" | "ecrireUnFichierDuProjet">> }} options
 */
export async function mountTheCardProject(doc, container, { projet: project, pont: bridge }) {
  container.dataset.projet = project;
  container.hidden = true;
  container.replaceChildren();
  const { lireUnFichierDuProjet: read, ecrireUnFichierDuProjet: write } = bridge;
  if (read === undefined || write === undefined) return;
  const screen = await openCardProject(doc, { lire: (path) => read(project, path), ecrire: (path, text) => write(project, path, text) });
  if (container.dataset.projet !== project || screen === undefined) return;
  container.replaceChildren(screen);
  container.hidden = false;
}
