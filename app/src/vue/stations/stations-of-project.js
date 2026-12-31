// @ts-check

import { localStationReader } from "../project/stations/LocalRead.js";
import { holdGuardHere } from "../rail/guard-here.js";
import { actionOfStop, haltStation, WITHOUT_ACTION } from "../project/stations/StopStation.js";
import { DONE_SAYS } from "../project/stations/AddStation.js";
import { NOT_REACHED, THIS_COMPUTER } from "../lexicon/lexicon.js";
import { choiceOfDisplacement, choiceOfStation, HERE } from "./choice.js";
import { BRING_BACK } from "./choice-station.js";
import { displacementTracking, isOneComputer, topOf, servingOf, MAY_STILL_COOK, ONE_MINUTE_MS } from "./state.js";
import { keyOf, OR_DISPLACE, setTheTabOfStations, WHO_COOKED as WHO_COOKED_TAB, WHO_OF_OTHER } from "./stations-tab.js";

/**
 * @param {string} station
 * @param {string} project
 * @param {string} reason
 */
export const DOES_NOT_COOK = (station, project, reason) => `${station} does not cook ${project}: ${reason}`;

/** @typedef {import("../../bar.ts").Shown["projets"][number]} Project */

/** @param {any} env */
export function holdTheStationsTab(env) {
  const { document, brigade, rest } = env;
  /** @type {Map<string, Set<string>>} */
  const detailsOpen = new Map();
  /** @type {Set<string>} */
  const addServerOpen = new Set();
  /** @type {{ projet: string, id: string, enCours: boolean } | undefined} */
  let stopRequest;
  let stopSaysFor = { projet: "", texte: "", refus: false, detail: "" };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteOfDisplacement;
  /**
   * @param {Project} project
   * @param {number} now
   */
  function topOfProject(project, now) {
    const seenOfProject = env.projectSeen(project);
    const stations = env.stationsViews()?.stations ?? [];
    const locale = env.projectsSeen()?.locale ?? null;
    const readEntries = env.stationsViews() !== undefined && env.projectsSeen() !== undefined;
    const held = env.heldOnes.get(project.nom);
    const readThe = held === undefined ? Number.NaN : Date.parse(held.a);
    const hereServes = env.servedByThisComputer(project);
    const base = {
      projet: project.nom,
      lignes: [],
      stations,
      locale,
      ici: project.ici === true,
      maintenant: now,
      ...(Number.isNaN(readThe) ? {} : { lu: readThe }),
      ...(hereServes === undefined ? {} : { iciSert: hereServes, hote: env.workstation().nom }),
      ...(project.redemarre === undefined ? {} : { redemarre: project.redemarre }),
    };
    const server = env.serverOf(project);
    const declared = server === undefined ? {} : { declarees: [{ nom: server.nom, distante: true }] };
    const without = servingOf({ ...base, ...declared });
    const displacement = displacementTracking({ publie: seenOfProject?.demenagement, demande: env.displacementsRequests.get(project.nom), servantes: without, stations });
    if (displacement === null) env.displacementsRequests.delete(project.nom);
    const servingOnes = displacement === null ? without : servingOf({ ...base, ...declared, vers: displacement.vers });
    const fire = env.counterOf(project.nom, "rail");
    const top = topOf({ servantes: servingOnes, deplacement: displacement, maintenant: now, ...(fire === undefined ? {} : { fire }) });
    return { vuDuProjet: seenOfProject, lues: readEntries, locale, servantes: servingOnes, haut: top };
  }
  const { guardHere, warned: warnedHere, confirm: confirmHere, giveUp: giveUpHere } = holdGuardHere(() => rest());
  /** @param {Project} project */
  function tabOfStations(project) {
    const now = Date.now();
    const { vuDuProjet: seenOfProject, lues: readEntries, locale, servantes: servingOnes, haut: top } = topOfProject(project, now);
    clearTimeout(minuteOfDisplacement);
    if (top.etat === "deplacement" && top.bloque === null) minuteOfDisplacement = env.later(rest, top.depuis + ONE_MINUTE_MS - now);
    const or = env.orCooked(project, env.kitchenOf(project).stations);
    const server = env.serverOf(project);
    const inProgress = seenOfProject?.demenagement ?? null;
    const movable = env.displacementOf(project, or, inProgress, env.stationsViews() !== undefined && env.projectsSeen() !== undefined);
    const moveChoice = choiceOfDisplacement(movable.destinations, { locale, ordinateur: isOneComputer });
    const { ajout: addition } = env.additionOfStationOf(project);
    const stateOfTheAddition = env.additionOfStation.etatDe(project.nom);
    const reading = env.narrow();
    const itsOwnHere = local.station();
    const broughtBack = top.etat === "hors-ligne" ? BRING_BACK(top.station, top.sorte !== "box") : top.etat === "eteint" ? top.releve : "";
    const toHereByDisplacement = movable.offert && moveChoice.some(({ cle: key }) => key === locale);
    const toHere = !reading && top.etat === "hors-ligne" && !top.ici && (toHereByDisplacement || addition?.donnees.iciOffert === true);
    const cookHere = !reading && top.etat === "personne" && addition?.donnees.iciOffert === true;
    /** @type {import("./stations-tab.js").SeenOfTheTab["choix"]} */
    let choice;
    if (!reading && env.theMove.now?.projet === project.nom && or !== undefined) {
      choice = { titre: OR_DISPLACE(project.nom, or.ici && or.nom === "" ? env.workstation().nom : or.nom), choix: moveChoice, deplacement: true, ...(env.theMove.now.vers === undefined ? {} : { enCours: env.theMove.now.vers }) };
    } else if (!reading && addition !== undefined && stateOfTheAddition.ouvert) {
      const offered = choiceOfStation({ ici: addition.donnees.iciOffert, hote: itsOwnHere?.nom ?? "", serveur: server?.nom, projet: project.nom, depot: addition.donnees.depot, stations: servingOnes.length > 0 ? [] : (env.stationsViews()?.stations ?? []), locale, moteurs: addition.donnees.moteurs });
      choice = { titre: servingOnes.length > 0 ? WHO_OF_OTHER(project.nom) : WHO_COOKED_TAB(project.nom), choix: offered, deplacement: false, ...(stateOfTheAddition.enCours === undefined ? {} : { enCours: stateOfTheAddition.enCours }), ...(stateOfTheAddition.refus === undefined ? {} : { refus: stateOfTheAddition.refus }) };
    }
    const quota = env.tableauOf(project.nom)?.quotaGithub;
    const engineHere = local.engineOf(project.nom);
    const moveSaysFor = env.moveSaysFor();
    const repository = env.repositoryOf(project);
    const refusedBy = (env.stationsViews()?.stations ?? []).flatMap((/** @type {import("../../stations/stations.ts").StationVue} */ station) => station.refusals?.filter(({ repo }) => repo.toLowerCase() === repository.toLowerCase()).map(({ reason }) => ({ texte: DOES_NOT_COOK(station.nom, project.nom, reason), refus: true, detail: "" })) ?? []);
    const refusalByIt = env.refusalOfMove(project, inProgress);
    const saidOnes = [
      ...(stopSaysFor.projet === project.nom && stopSaysFor.texte !== "" ? [stopSaysFor] : []),
      ...(moveSaysFor.projet === project.nom && moveSaysFor.refus ? [{ texte: moveSaysFor.dit, refus: true, detail: moveSaysFor.detail }] : refusalByIt === "" ? [] : [{ texte: refusalByIt, refus: true, detail: "" }]),
      ...(addition !== undefined && !stateOfTheAddition.ouvert && stateOfTheAddition.fait !== undefined ? [{ texte: DONE_SAYS(stateOfTheAddition, project.nom), refus: false, detail: "" }] : []),
      ...refusedBy,
    ];
    const openOnes = detailsOpen.get(project.nom) ?? new Set();
    detailsOpen.set(project.nom, openOnes);
    const details = new Map(reading ? [] : servingOnes.map((station) => [keyOf(station), local.details(project, station)]));
    const serveHere = () => {
      if (addition === undefined) return;
      guardHere(project, server, () => {
        addition.gestes.ouvrir();
        addition.gestes.servirIci();
      });
    };
    return setTheTabOfStations(
      document,
      {
        projet: project.nom,
        poste: env.workstation().nom,
        lues: readEntries,
        haut: top,
        ramener: broughtBack,
        versIci: toHere,
        cuireIci: cookHere,
        ...(server === undefined ? {} : { serveur: server.nom }),
        ...(warnedHere()?.projet === project.nom ? { avertir: MAY_STILL_COOK(/** @type {{ serveur: string }} */ (warnedHere()).serveur, project.nom) } : {}),
        servantes: servingOnes,
        ...(choice === undefined ? {} : { choix: choice }),
        ...(saidOnes.length === 0 ? {} : { dit: saidOnes[0] }),
        deplacable: { offert: !reading && movable.offert, pourquoi: reading ? "" : movable.pourquoiPas },
        ...(stopRequest?.projet === project.nom ? { arret: { id: stopRequest.id, enCours: stopRequest.enCours } } : {}),
        details,
        ouverts: openOnes,
        lecture: reading,
        quiCuit: addition !== undefined,
        ...(quota === undefined ? {} : { quota }),
        ...(engineHere === undefined ? {} : { moteurIci: engineHere }),
        ajoutDeServeur: addServerOpen.has(project.nom),
      },
      {
        choisirQuiCuit: () => addition?.gestes.ouvrir(),
        deplacer: () => env.openTheChoiceOfMachine(),
        versIci: () => {
          if (toHereByDisplacement && locale !== null && or !== undefined) {
            return guardHere(project, server, () => {
              env.theMove.open(project.nom);
              void env.relocate(project, locale, { nomme: itsOwnHere?.nom ?? env.workstation().nom, depuis: or.nom, garder: false });
            });
          }
          serveHere();
        },
        cuireIci: serveHere,
        confirmerIci: confirmHere,
        renoncerIci: giveUpHere,
        choisir: (oneOf) => {
          if (env.theMove.now?.projet === project.nom && or !== undefined) {
            const station = movable.destinations.find((/** @type {{ id: string }} */ { id }) => id === oneOf.cle);
            return void env.relocate(project, oneOf.cle, { nomme: station?.nom ?? oneOf.nom, depuis: or.ici && or.nom === "" ? env.workstation().nom : or.nom, garder: oneOf.cle === or.id });
          }
          if (addition === undefined) return;
          if (oneOf.cle === HERE) return guardHere(project, server, () => addition.gestes.servirIci());
          addition.gestes.cuireSur(oneOf.cle, oneOf.nom);
        },
        annuler: () => {
          if (env.theMove.now?.projet === project.nom) {
            env.theMove.close();
            return rest();
          }
          addition?.gestes.annuler();
        },
        arreter: (key) => {
          stopRequest = { projet: project.nom, id: key, enCours: false };
          stopSaysFor = { projet: "", texte: "", refus: false, detail: "" };
          rest();
        },
        confirmerArret: (key) => void stopTheStation(project, servingOnes.find((station) => keyOf(station) === key)),
        renoncerArret: () => {
          stopRequest = undefined;
          rest();
        },
        basculer: (key, opened) => void (opened ? openOnes.add(key) : openOnes.delete(key)),
        basculerServeur: (opened) => void (opened ? addServerOpen.add(project.nom) : addServerOpen.delete(project.nom)),
        copier: (command) => navigator.clipboard?.writeText(command),
      },
    );
  }
  /**
   * @param {Project} project
   * @param {import("./state.js").Serving | undefined} station
   */
  async function stopTheStation(project, station) {
    if (station === undefined || stopRequest?.projet !== project.nom || stopRequest.enCours) return;
    const servedHere = env.depotsServedHere();
    const gesture = actionOfStop(
      {
        projet: project.nom,
        depot: env.repositoryOf(project),
        station: { nom: station.nom, ici: station.ici },
        ...(servedHere === undefined ? {} : { liste: servedHere }),
      },
      {
        retirerIci: async (oneOf) => (await brigade.servirUnProjet?.(oneOf, false)) ?? { refus: NOT_REACHED(`${THIS_COMPUTER}'s station`) },
      },
    );
    if (gesture === undefined) {
      stopRequest = undefined;
      stopSaysFor = { projet: project.nom, texte: WITHOUT_ACTION(station.nom), refus: true, detail: "" };
      return rest();
    }
    stopRequest.enCours = true;
    rest();
    const said = await haltStation(gesture);
    stopRequest = undefined;
    stopSaysFor = { projet: project.nom, ...said };
    void env.servedOnes.lire();
    if (env.current()?.nom === project.nom) rest();
  }
  const local = localStationReader({
    doc: document,
    pont: brigade,
    poste: () => env.workstation(),
    telephone: () => env.phoneSeen() !== undefined,
    stations: () => env.stationsViews()?.stations ?? [],
    locale: () => (env.projectsSeen() === undefined ? undefined : (env.projectsSeen().locale ?? null)),
    redessiner: (name) => {
      if (env.current()?.nom === name) rest();
    },
  });
  return { top: topOfProject, tab: tabOfStations };
}
