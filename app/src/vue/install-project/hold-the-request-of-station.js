// @ts-check
import { HERE, choiceOfStation } from "../stations/choice.js";
import { THIS_COMPUTER } from "../lexicon/lexicon.js";
import { isListed } from "../projects-served/hold-the-projects-served-here.js";
import { addTheStation, holdTheRequestsOfStation, setTheRequestOfStation } from "./install-project.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/**
 * @param {Document} document
 * @param {{ section: HTMLElement, current: () => Project | undefined, readOnlyOf: (project: Project) => unknown, repositoryOf: (project: Project) => string, projectSeen: (project: Project) => { cuitSur?: unknown } | undefined, stationsViews: () => import("../../stations/stations.ts").SeenOfStations | undefined, workstationName: () => string, repositoriesServedHere: () => readonly string[] | undefined, serveTheRepository: (repository: string) => Promise<import("../projects-served/projects-served.js").ReadOfProjectsServed>, locale: () => string | null, enginesAllowedOf: (project: Project) => readonly string[] | null, askStation: (project: Project, station: string) => Promise<{ refus: string, detail?: string } | object>, }} env
 */
export function holdTheRequestOfStationHere(document, { section, current, readOnlyOf, repositoryOf, projectSeen, stationsViews, workstationName, repositoriesServedHere, serveTheRepository, locale, enginesAllowedOf, askStation }) {
  const requestsOfStation = holdTheRequestsOfStation({ rendre: (name) => void (current()?.nom === name && set()) });
  let addServerOpen = false;
  /**
   * @param {Project} project
   * @param {string} repository
   * @param {readonly string[]} servedHere
   */
  function servedByOneStation(project, repository, servedHere) {
    const said = projectSeen(project)?.cuitSur;
    return isListed(servedHere, repository) || (stationsViews()?.stations ?? []).some(({ projets: projects }) => projects.includes(project.nom)) || (said !== undefined && said !== null) || project.ici === true;
  }
  function set() {
    const project = current();
    const close = () => {
      section.hidden = true;
      section.replaceChildren();
    };
    if (project === undefined || readOnlyOf(project) !== undefined) return close();
    const name = project.nom;
    const repository = repositoryOf(project);
    const state = requestsOfStation.de(name);
    if (state === undefined || repository === "") return close();
    const servedHere = repositoriesServedHere();
    if (state.etape === "a-juger") {
      if (servedHere === undefined || stationsViews() === undefined) return close();
      return requestsOfStation.juger(name, servedByOneStation(project, repository, servedHere));
    }
    const choice = choiceOfStation({
      ici: servedHere !== undefined,
      hote: workstationName() === THIS_COMPUTER ? "" : workstationName(),
      projet: name,
      depot: repository,
      stations: stationsViews()?.stations ?? [],
      locale: locale(),
      moteurs: enginesAllowedOf(project),
    });
    section.replaceChildren(
      setTheRequestOfStation(
        document,
        { depot: repository, etat: state, choix: choice, ajoutDeServeur: addServerOpen },
        {
          choisir: async (oneOf) => {
            if (requestsOfStation.de(name)?.etape === "enCours") return;
            requestsOfStation.choisir(name, oneOf.cle);
            const rendered = await addTheStation(oneOf.nom, () => (oneOf.cle === HERE ? serveTheRepository(repository) : askStation(project, oneOf.cle)));
            requestsOfStation.choisi(name, rendered, { nom: oneOf.nom, ici: oneOf.cle === HERE, absente: oneOf.horsLigne });
          },
          ecarter: () => requestsOfStation.ecarter(name),
          basculerServeur: (opened) => void (addServerOpen = opened),
          copier: (command) => navigator.clipboard?.writeText(command),
          fermer: () => requestsOfStation.fermer(name),
        },
      ),
    );
    section.hidden = false;
  }
  return { requestsOfStation, set };
}
