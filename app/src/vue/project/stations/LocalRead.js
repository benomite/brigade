// @ts-check

import { nameOf } from "../../stations/engines.js";
import { RECORDING } from "../../lexicon/lexicon.js";
import { connectionAtTheStation, linesOfTheStationLocale } from "./LocalStation.js";

const REVIEW_MS = 30_000;
const TRYING = (/** @type {string} */ url) => `Trying ${url}…`;
/** @typedef {Omit<import("./LocalStation.js").StateOfTheStationLocale, "poste" | "projet" | "station"> & { projet: string, a: number, moteurs?: import("./LocalStation.js").EnginesOffered, moteurDit?: import("../../components/setting/setting.js").Says, moteur?: { name: string, fallback: boolean, until: number | null, lacks?: string, fallbackLacks?: string } }} Read */
/** @typedef {{ nom: string }} Named */
/** @typedef {{ doc: import("../../components/element/element.js").Fabrique, pont: any, poste: () => { nom: string }, telephone: () => boolean, stations: () => readonly any[], locale: () => string | null | undefined, redessiner: (project: string) => void, }} Deps */

/** @param {Deps} deps */
export function localStationReader(deps) {
  /** @type {Read} */
  let read = { projet: "", a: 0 };
  /** @type {any[] | undefined} */
  let linesSet;
  let linesPose = "";
  /** @type {{ projet: string, endpointFor?: import("./LocalStation.js").EngineSlot, endpointDraft?: import("./LocalStation.js").EndpointDraft }} */
  let endpointAsked = { projet: "" };
  const station = () => {
    if (deps.telephone()) return null;
    const locale = deps.locale();
    if (locale === undefined) return undefined;
    return locale === null ? null : deps.stations().find(({ id }) => id === locale);
  };
  /** @param {Read} readOne */
  const rest = (readOne) => {
    if (read === readOne) deps.redessiner(readOne.projet);
  };
  /** @param {unknown} error */
  const says = (error) => (error instanceof Error ? error.message : String(error));
  /** @param {string} name */
  function readIt(name) {
    /** @type {Read} */
    const readOne = { projet: name, a: Date.now() };
    read = readOne;
    void Promise.resolve(deps.pont.dossiersDeLaStation?.(name) ?? { refus: "its folders could not be read", detail: "this app does not read them" }).then(
      (rendered) => (readOne.dossiers = rendered),
      (error) => (readOne.dossiers = { refus: "its folders could not be read", detail: says(error) }),
    ).then(() => rest(readOne));
    void Promise.resolve(deps.pont.lireReglagesDeLaStation?.()).then(
      (readOnes) => {
        if (readOnes === undefined || "refus" in readOnes) return;
        const { engines = [], cooking } = /** @type {Partial<import("../../../settings-of-the-station.ts").SettingsShown>} */ (readOnes);
        readOne.moteurs = { choix: readOnes.engine, secours: readOnes.fallbackEngine, offerts: engines, endpoint: readOnes.endpoint ?? null };
        const cookingId = cooking?.id ?? readOnes.engine;
        const lacksOf = (/** @type {string | undefined} */ id) => engines.find((one) => one.id === id && one.lacks !== undefined)?.lacks;
        const lacks = lacksOf(cookingId);
        const fallbackLacks = cookingId === readOnes.fallbackEngine ? undefined : lacksOf(readOnes.fallbackEngine);
        readOne.moteur = { name: nameOf(engines, cookingId), fallback: cooking?.fallback ?? false, until: cooking?.until ?? null, ...(lacks === undefined ? {} : { lacks }), ...(fallbackLacks === undefined ? {} : { fallbackLacks }) };
      },
      () => undefined,
    ).then(() => rest(readOne));
  }
  /** @param {import("./LocalStation.js").EngineChange} change */
  function changeEngine(change) {
    const name = read.projet;
    read.moteurDit = { enCours: change.endpoint === undefined ? RECORDING : TRYING(change.endpoint.baseUrl) };
    rest(read);
    const refused = (/** @type {unknown} */ error) => ({ refus: "nothing was changed", detail: says(error) });
    void Promise.resolve(deps.pont.ecrireReglagesDeLaStation?.(change) ?? { refus: "this app cannot change it" }).catch(refused).then((done) => {
      readIt(name);
      if (!("refus" in done) || change.endpoint === undefined) endpointAsked = { projet: "" };
      if (read.projet === name) read.moteurDit = "refus" in done ? done : { fait: done.fait };
      linesSet = undefined;
      rest(read);
    });
  }
  /**
   * @param {Named} project
   * @returns {any[]}
   */
  function lines(project) {
    if (read.projet !== project.nom || Date.now() - read.a > REVIEW_MS) readIt(project.nom);
    const readOne = read;
    const here = station();
    /** @type {import("./LocalStation.js").StateOfTheStationLocale} */
    const state = {
      poste: deps.poste().nom,
      projet: project.nom,
      station: here == null ? here : { id: here.id, nom: here.nom, max: here.max },
      ...(readOne.dossiers === undefined ? {} : { dossiers: readOne.dossiers }),
      ...(readOne.moteurs === undefined ? {} : { moteurs: readOne.moteurs }),
      ...(readOne.moteurDit === undefined ? {} : { moteurDit: readOne.moteurDit }),
      ...(endpointAsked.projet !== project.nom || endpointAsked.endpointFor === undefined ? {} : { endpointFor: endpointAsked.endpointFor }),
      ...(endpointAsked.projet !== project.nom || endpointAsked.endpointDraft === undefined ? {} : { endpointDraft: endpointAsked.endpointDraft }),
    };
    const { endpointDraft: _typed, ...drawn } = state;
    const pose = JSON.stringify(drawn);
    if (linesSet !== undefined && pose === linesPose) return linesSet;
    linesPose = pose;
    linesSet = linesOfTheStationLocale(deps.doc, state, {
      moteur: changeEngine,
      endpointChosen: (slot) => {
        endpointAsked = { projet: project.nom, endpointFor: slot };
        rest(read);
      },
      endpointTyped: (draft) => {
        endpointAsked = { ...(endpointAsked.projet === project.nom ? endpointAsked : {}), projet: project.nom, endpointDraft: draft };
      },
    });
    return linesSet;
  }
  /**
   * @param {Named} project
   * @param {{ id: string, ici: boolean }} servingOne
   */
  function details(project, servingOne) {
    const readEntry = deps.stations().find(({ id }) => id === servingOne.id);
    return servingOne.ici ? lines(project) : readEntry === undefined ? [] : [connectionAtTheStation(deps.doc, readEntry)];
  }
  return {
    station,
    details,
    /** @param {string} project */
    engineOf: (project) => (read.projet === project ? read.moteur : undefined),
  };
}
