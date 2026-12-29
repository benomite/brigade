// @ts-check

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {{
 *   pont: import("../bridge.d.ts").Bridge,
 *   enter: (project: Project) => void,
 *   current: () => Project | undefined,
 *   nextRequest: () => number,
 *   mark: () => void,
 *   draw: () => void,
 *   show: () => void,
 *   settings: { open: (project: Project) => void },
 *   servedOnes: { lire: () => unknown },
 *   receive: (terminal: import("../../terminals.ts").Terminal) => void,
 *   rightOf: (project: string) => number | undefined,
 *   focus: (id: number | undefined) => void,
 * }} env
 */
export function holdTheOpeningOfProject({ pont: brigade, enter, current, nextRequest, mark, draw, show, settings, servedOnes, receive, rightOf, focus }) {
  /** @param {Project} project */
  return async function open(project) {
    enter(project);
    mark();
    draw();
    settings.open(project);
    void servedOnes.lire();
    brigade.regarder(project.nom, nextRequest());
    if (project.refus !== undefined) return show();
    const terminals = (await brigade.espace(project.nom)) ?? [];
    terminals.forEach(receive);
    if (current() !== project) return;
    focus(rightOf(project.nom) ?? terminals.find(({ genre: kind }) => kind === "second")?.id);
    show();
  };
}
