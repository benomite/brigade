// @ts-check
import { sentenceOfTop } from "../stations-tab/state.js";

/**
 * @param {{ stationsViews: unknown, projectsSeen: unknown, topOfProject: (project: any, now: number) => { haut: any } }} read
 * @param {{ nom: string }} project
 */
export function sayOfNoRail({ stationsViews, projectsSeen, topOfProject }, project) {
  if (stationsViews === undefined || projectsSeen === undefined) return "the rail is not read: which station cooks this project has not been read yet";
  return sentenceOfTop(topOfProject(project, Date.now()).haut);
}
