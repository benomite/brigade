// @ts-check
import { holdTheKnowledge } from "./know-how/know-how.js";

// Le savoir-faire de chaque projet (know-how/), tenu une fois par projet : lu sur GitHub par le process principal.
/**
 * @param {Document} document
 * @param {{ pont: import("./bridge.d.ts").Bridge, reposer: (project: { nom: string }, keep?: boolean) => void }} env
 */
export function holdTheKnowledgeOfProjects(document, { pont: brigade, reposer: rest }) {
  /** @type {Map<string, ReturnType<typeof holdTheKnowledge>>} */
  const held = new Map();
  /** @param {{ nom: string }} project */
  return function knowledgeOfProject(project) {
    const one = held.get(project.nom) ?? holdTheKnowledge(document, { lire: () => brigade.savoirDuProjet(project.nom), changer: (change) => brigade.changerLeSavoir(project.nom, change), ouvrir: (url) => void brigade.ouvrirLaProposition(url), reposer: (keep) => rest(project, keep) });
    held.set(project.nom, one);
    return one;
  };
}
