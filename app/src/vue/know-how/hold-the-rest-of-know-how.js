// @ts-check
import { KNOW_HOW } from "../project/menu/menu.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/** @param {{ current: () => Project | undefined, active: () => unknown, tabOf: (project: Project) => string, setRail: (project: Project) => void }} env */
export function holdTheRestOfKnowHow({ current, active, tabOf, setRail }) {
  let gesture = false;
  return {
    isGesture: () => gesture,
    /**
     * @param {Project} project
     * @param {boolean} [keep]
     */
    rest(project, keep = false) {
      if (current()?.nom !== project.nom || active() !== undefined || tabOf(project) !== KNOW_HOW) return;
      gesture = !keep;
      try {
        setRail(project);
      } finally {
        gesture = false;
      }
    },
  };
}
