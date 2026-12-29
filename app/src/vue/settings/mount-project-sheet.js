// @ts-check

import { openProjectSheet } from "./project-sheet.js";

/** @typedef {import("../components/element/element.js").Fabrique} Fabrique */

/**
 * @param {Fabrique} doc
 * @param {any} container
 * @param {{ projet: string, pont: Partial<Pick<import("../bridge.d.ts").Bridge, "lireUnFichierDuProjet" | "ecrireUnFichierDuProjet">> }} options
 */
export async function mountTheProjectSheet(doc, container, { projet: project, pont: bridge }) {
  container.dataset.projet = project;
  container.hidden = true;
  container.replaceChildren();
  const { lireUnFichierDuProjet: read, ecrireUnFichierDuProjet: write } = bridge;
  if (read === undefined || write === undefined) return;
  const screen = await openProjectSheet(doc, { lire: (path) => read(project, path), ecrire: (path, text) => write(project, path, text) });
  if (container.dataset.projet !== project || screen === undefined) return;
  container.replaceChildren(screen);
  container.hidden = false;
}
