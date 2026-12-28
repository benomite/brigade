// @ts-check
import { hover } from "../components/hover/hover.js";
import { setRepositoryHeld } from "../installation-project/repository-held.js";
import { CANCEL, READ_OF } from "../lexicon/lexicon.js";
import { inMovement, holdTheMove } from "./move-of-kitchen.js";

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */
/** @typedef {import("../../projects/projects.ts").MoveInProgress} MoveInProgress */

/**
 * @typedef {object} EnvOfKitchen
 * @property {Document} document
 * @property {any} brigade
 * @property {HTMLElement} stationsOfProject
 * @property {() => Project | undefined} current
 * @property {(project: Project) => any} projectSeen
 * @property {() => import("../../stations/stations.ts").SeenOfStations | undefined} stationsViews
 * @property {() => import("../../projects/projects.ts").SeenOfProjects | undefined} projectsSeen
 * @property {() => { nom: string }} workstation
 * @property {(project: Project) => boolean | undefined} servedByThisComputer
 * @property {() => boolean} narrow
 * @property {(project: Project) => string} tabOf
 * @property {string} tabRail
 * @property {string} tabStations
 * @property {(project: Project) => boolean} itselfLit
 * @property {() => void} restTheTabStations
 * @property {Map<string, { de: string, vers: string, depuis: number }>} displacementsRequests
 * @property {(text: string, gesture?: () => void, kind?: import("../components/button/button.js").Kind) => any} button
 * @property {(tag: string, text: string, className?: string) => HTMLElement} block
 * @property {(error: unknown) => string} messageOf
 */

/** @param {EnvOfKitchen} env */
export function holdTheKitchen(env) {
  const { document, brigade, stationsOfProject, block, button } = env;
  const lineOfStationsOfProject = Object.assign(document.createElement("p"), { ariaLive: "polite" });
  const choiceOfMove = Object.assign(document.createElement("section"), { className: "demenagement", ariaLabel: "Move the kitchen", hidden: true });
  const theMove = holdTheMove(choiceOfMove);
  const moveSays = Object.assign(document.createElement("p"), { className: "demenagement-dit", ariaLive: "polite" });
  const repositoryHeld = Object.assign(document.createElement("div"), { hidden: true });
  stationsOfProject.append(lineOfStationsOfProject, choiceOfMove, moveSays, repositoryHeld);
  let moveSaysFor = { projet: "", dit: "", refus: false, detail: "" };

  /** @param {Project} project */
  function kitchenOf(project) {
    const request = env.projectSeen(project);
    const stationsRead = env.stationsViews()?.stations ?? [];
    const servedCards = stationsRead.filter(({ projets: projects }) => projects.includes(project.nom));
    const stations = [
      ...servedCards.map(({ id, nom: name }) => ({ id, nom: name, bloquee: false })),
      ...(request?.stations ?? [])
        .filter((/** @type {{ id: string }} */ { id }) => !servedCards.some((served) => served.id === id))
        .map((/** @type {any} */ station) => {
          const readEntry = stationsRead.find(({ id }) => id === station.id);
          const notServed = station.etat === "attendu" && readEntry !== undefined && readEntry.projets.length > 0 && !readEntry.projets.includes(project.nom);
          return { id: station.id, nom: station.nom, bloquee: notServed };
        }),
    ];
    return { stations };
  }

  /**
 * @param {Project} project
 * @param {ReturnType<typeof kitchenOf>["stations"]} stations
 * @returns {{ id: string | null, nom: string, ici: boolean } | undefined}
 */
  function orCooked(project, stations) {
    const locale = env.projectsSeen()?.locale ?? null;
    const said = env.projectSeen(project)?.cuitSur;
    if (said !== undefined && said !== null) return { ...said, ici: said.ici || (said.id !== null && said.id === locale) };
    const trackingBy = env.projectSeen(project)?.suiviPar;
    const itsOwnOne = stations.find(({ id }) => id === trackingBy?.id) ?? stations.find(({ bloquee: blocked }) => !blocked);
    if (itsOwnOne !== undefined) return { id: itsOwnOne.id, nom: itsOwnOne.nom, ici: itsOwnOne.id === locale || project.ici === true };
    if (project.ici === true && env.servedByThisComputer(project) !== false) return { id: null, nom: "", ici: true };
    return undefined;
  }

  /**
 * @param {Project} project
 * @param {ReturnType<typeof orCooked>} or
 * @param {MoveInProgress | null} inProgress
 * @param {boolean} readEntries
 */
  function displacementOf(project, or, inProgress, readEntries) {
    const entrusted = env.projectsSeen()?.projets.some(({ nom: name, suiviPar: trackingBy }) => name === project.nom && trackingBy !== undefined) ?? false;
    const frozen = inProgress !== null && (inProgress.etape === "acceptee" || inProgress.etape === "remise");
    const resumed = inProgress !== null && !frozen;
    const paired = (env.stationsViews()?.stations ?? []).filter(({ etat: state, cuisine: kitchen }) => state !== "illisible" && kitchen !== false);
    const destinations = paired.filter(({ id }) => id !== or?.id || resumed);
    const whyNot = !readEntries
      ? "your stations are still being read on GitHub"
      : !entrusted
        ? `${project.nom} was not added to a station from this app: the app does not move its kitchen`
        : or === undefined || or.id === null
          ? "the app does not know yet which station it cooks on"
          : frozen
            ? "a move is already under way: it finishes first"
            : destinations.length === 0
              ? "no other station of yours can take it: pair another one first"
              : "";
    return { offert: whyNot === "", pourquoiPas: whyNot, destinations };
  }

  /**
 * @param {Project} project
 * @param {MoveInProgress | null} inProgress
 */
  const refusalOfMove = (project, inProgress) => (inProgress !== null && inProgress.etape === "refusee" ? `${project.nom} stays on ${inProgress.de}: ${inProgress.vers} refused to take it over — ${inProgress.dit}` : "");

  /**
 * @param {Project} project
 * @param {ReturnType<typeof orCooked>} or
 * @param {MoveInProgress | null} inProgress
 * @param {boolean} readEntries
 */
  function setTheMove(project, or, inProgress, readEntries) {
    if (theMove.now !== undefined && theMove.now.projet !== project.nom) theMove.close();
    const { offert, destinations } = displacementOf(project, or, inProgress, readEntries);
    if (!offert) theMove.close();
    const ofIt = moveSaysFor.projet === project.nom && moveSaysFor.dit !== "";
    const refusalByIt = refusalOfMove(project, inProgress);
    const said = ofIt ? moveSaysFor.dit : refusalByIt;
    const refusal = ofIt ? moveSaysFor.refus : refusalByIt !== "";
    moveSays.classList.toggle("refus", refusal);
    moveSays.replaceChildren(...(said === "" ? [] : [block("span", said)]), ...(ofIt && moveSaysFor.detail !== "" ? [hover(document, moveSaysFor.detail)] : []));
    moveSays.hidden = said === "";
    if (theMove.now === undefined || or === undefined) return;
    const since = or.ici && or.nom === "" ? env.workstation().nom : or.nom;
    const recommended = env.projectsSeen()?.recommandee ?? null;
    const aims = theMove.now;
    const machines = destinations.map((station) => {
      const keep = station.id === or.id;
      const title = [env.projectsSeen()?.machines[station.id]?.implique ?? "", station.etat === "en-ligne" ? "" : station.dit].filter((line) => line !== "").join(" · ");
      const choice = Object.assign(button(keep ? `keep it on ${station.nom}` : station.nom, () => void relocate(project, station.id, { nomme: station.nom, depuis: since, garder: keep }), !keep && station.id === recommended ? "recommande" : "secondaire"), { disabled: aims.part, title });
      choice.dataset.vers = station.id;
      return choice;
    });
    const cancel = Object.assign(button(CANCEL, () => (theMove.close(), setStationsOfProject()), "discret"), { disabled: aims.part });
    const theMachines = Object.assign(document.createElement("div"), { className: "machines-du-demenagement" });
    theMachines.append(...machines, cancel);
    choiceOfMove.replaceChildren(block("p", `Move ${project.nom}'s kitchen from ${since} to:`, "titre"), theMachines, block("p", "Its cooks in flight stop and their tickets go back to the rail; its whole journal follows it.", "prix"));
    choiceOfMove.hidden = false;
  }

  function openTheChoiceOfMachine() {
    const project = env.current();
    if (project === undefined) return;
    theMove.open(project.nom);
    moveSaysFor = { projet: "", dit: "", refus: false, detail: "" };
    setStationsOfProject();
    env.restTheTabStations();
  }

  /**
 * @param {Project} project
 * @param {string} to
 * @param {{ nomme: string, depuis: string, garder: boolean }} dits
 */
  async function relocate(project, to, { nomme: named, depuis: since, garder: keep }) {
    if (theMove.now === undefined || theMove.now.projet !== project.nom) return;
    const aims = theMove.now;
    aims.part = true;
    aims.vers = to;
    moveSaysFor = { projet: project.nom, dit: `asking your stations to move ${project.nom}'s kitchen…`, refus: false, detail: "" };
    setStationsOfProject();
    env.restTheTabStations();
    try {
      const rendered = await brigade.demenagerLaCuisine(project.nom, to);
      if (!("refus" in rendered)) {
        if (keep) env.displacementsRequests.delete(project.nom);
        else env.displacementsRequests.set(project.nom, { de: since, vers: named, depuis: Date.now() });
      }
      moveSaysFor =
        "refus" in rendered
          ? { projet: project.nom, dit: `${project.nom} stays on ${since}: ${rendered.refus}`, refus: true, detail: rendered.detail ?? "" }
          : keep
            ? { projet: project.nom, dit: `${project.nom} keeps cooking on ${named}: the move is called off`, refus: false, detail: "" }
            : { projet: project.nom, dit: `${project.nom}'s kitchen moves to ${named}: ${since} hands it over as soon as ${named} is ready — until then it cooks on ${since}`, refus: false, detail: "" };
    } catch (error) {
      moveSaysFor = { projet: project.nom, dit: `${project.nom} stays on ${since}: nothing was sent`, refus: true, detail: env.messageOf(error) };
    }
    if (theMove.now === aims) theMove.close();
    if (env.current()?.nom === project.nom) setStationsOfProject();
    env.restTheTabStations();
  }

  function setStationsOfProject() {
    const project = env.current();
    stationsOfProject.hidden = project === undefined;
    if (project === undefined) return;
    const { stations } = kitchenOf(project);
    const readEntries = env.stationsViews() !== undefined && env.projectsSeen() !== undefined;
    const or = orCooked(project, stations);
    const inProgress = env.projectSeen(project)?.demenagement ?? null;
    if (stations.length > 0 || or !== undefined) lineOfStationsOfProject.replaceChildren(...(inProgress !== null && inProgress.etape !== "refusee" ? [inMovement(document, inProgress)] : []));
    else lineOfStationsOfProject.textContent = readEntries ? `No station cooks ${project.nom} yet.` : READ_OF("your stations on GitHub");
    setTheMove(project, or, inProgress, readEntries);
    const seenOne = env.projectSeen(project);
    const retained = setRepositoryHeld(document, { acces: seenOne?.acces ?? null, clone: seenOne?.clone ?? null, refus: seenOne?.refus ?? null, worktree: seenOne?.worktree ?? null, maintenant: Date.now(), copier: (command) => void navigator.clipboard.writeText(command), ouvrir: (url) => void brigade.autoriserSurGitHub(url) });
    repositoryHeld.hidden = retained === null;
    repositoryHeld.replaceChildren(...(retained === null ? [] : [retained]));
    const saysByTheAlert = (seenOne?.acces ?? seenOne?.worktree?.acces ?? seenOne?.refus ?? null) !== null;
    const rows = env.narrow() && env.tabOf(project) !== env.tabRail;
    const onStations = env.tabOf(project) === env.tabStations;
    lineOfStationsOfProject.hidden = onStations || lineOfStationsOfProject.childElementCount === 0;
    if (onStations) for (const pose of [moveSays, choiceOfMove]) pose.hidden = true;
    stationsOfProject.hidden =
      rows ||
      (env.itselfLit(project) && (repositoryHeld.hidden || saysByTheAlert) && theMove.now?.projet !== project.nom) ||
      (onStations && repositoryHeld.hidden) ||
      ((repositoryHeld.hidden || saysByTheAlert) && theMove.now?.projet !== project.nom && moveSays.hidden && lineOfStationsOfProject.hidden);
  }

  return {
    kitchenOf,
    orCooked,
    displacementOf,
    refusalOfMove,
    theMove,
    relocate,
    openTheChoiceOfMachine,
    setStationsOfProject,
    get moveSaysFor() {
      return moveSaysFor;
    },
  };
}
