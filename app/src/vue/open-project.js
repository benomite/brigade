// @ts-check

/** @typedef {import("../bar.ts").Shown["projets"][number]} Project */

// L'ouverture d'un projet : son espace s'affiche tout de suite, ses terminaux sont reçus ensuite.
/**
 * @param {{
 *   pont: import("./bridge.d.ts").Bridge,
 *   enter: (project: Project) => void,
 *   current: () => Project | undefined,
 *   nextRequest: () => number,
 *   mark: () => void,
 *   draw: () => void,
 *   show: () => void,
 *   settings: { open: (project: Project) => void },
 *   servedOnes: { lire: () => unknown },
 *   receive: (terminal: import("../terminals.ts").Terminal) => void,
 *   rightOf: (project: string) => number | undefined,
 *   focus: (id: number | undefined) => void,
 * }} env
 */
export function holdTheOpeningOfProject({ pont: brigade, enter, current, nextRequest, mark, draw, show, settings, servedOnes, receive, rightOf, focus }) {
  /** @param {Project} project */
  return async function open(project) {
    enter(project);
    mark();
    // Dès maintenant : la carte et la bannière du projet quitté ne restent pas sur celui-ci
    // pendant que son espace s'ouvre.
    draw();
    settings.open(project);
    void servedOnes.lire();
    brigade.regarder(project.nom, nextRequest());
    // Un projet qui ne s'ouvre pas n'a pas de second : sa colonne dit pourquoi.
    if (project.refus !== undefined) return show();
    // Le pont du téléphone n'ouvre aucun terminal : il ne rend rien (ticket 1165).
    const terminals = (await brigade.espace(project.nom)) ?? [];
    terminals.forEach(receive);
    // Le chef a pu cliquer ailleurs pendant que l'espace s'ouvrait. Sinon, le terminal montré à
    // droite prend le clavier : le second, ou le shell où le chef l'avait laissé.
    if (current() !== project) return;
    focus(rightOf(project.nom) ?? terminals.find(({ genre: kind }) => kind === "second")?.id);
    show();
  };
}
