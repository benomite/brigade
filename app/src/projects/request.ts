// Ce que l'app demande à une station et ce que la station en dit : deux fichiers de plus dans le gist de chaque station
// appairée (stations/document.ts), sans autre liaison entre l'app et la station.
//   - `brigade-projets.json`, écrit par l'app : les projets demandés à cette station, et si elle en est la principale ;
//   - `brigade-projets-suivi.json`, écrit par la station : où en est chaque projet (servi, à autoriser, en préparation,
//     refusé, secondaire), où il cuit (`cuitSur`, `ici`), son déménagement (`bascule`) et son onboarding (`onboarding`).
// Un déménagement ajoute `remise` (station quittée) et `reprise` (station qui reprend), et `fournit` dit ce que la machine
// sait faire en plus de coder : l'app les relit et les réécrit tels quels.

export const FILE_PROJECTS = "brigade-projets.json";
export const FILE_TRACKING = "brigade-projets-suivi.json";
export const FORMAT = 1;

export type Calibrated = { modele: string; effort: string };

// Le fil entre l'app et les stations garde sa clé historique `principale` : la station dont le gist porte le suivi du
// projet (son onboarding, son refus, ses choix). L'app ne le lit et ne l'écrit que par ces deux gestes.
export const doorTheTracking = (project: Pick<ProjectRequest, "principale">): boolean => project.principale;

export type ProjectRequest = {
  nom: string;
  depot: string;
  base: string;
  principale: boolean;
  cooks: number;
  manager: Calibrated;
  reviewer: Calibrated;
  // Quand le chef a ouvert le parcours, et quand il l'a validé.
  ouvertLe: string | null;
  demandeLe: string | null;
  // Le déménagement en cours, vu de la station qu'il quitte (`remise`) ou de celle qui le reprend
  // (`reprise`) : l'autre station, son gist, l'instant de la demande. Écrits par le runtime seul.
  remise?: { vers: string; gist: string; demandeLe: string };
  reprise?: { de: string; gist: string; demandeLe: string };
  // Les capacités de la machine de cette station, en plus de coder (`navigateur-headless`, `android`…).
  fournit?: string[];
  // L'issue que le chef retient pour chaque besoin qui manque à la principale, par identifiant de choix :
  // `{ "need:postgres": "provide-here" }`. La station la pose à son journal à sa lecture suivante.
  choix?: Selections;
};

export type StateOfProject = "servi" | "a-autoriser" | "en-preparation" | "refuse" | "secondaire";
// Où en est un déménagement, vu d'une station : demandé, accepté
// par celle qui le reprend, refusé par elle, remis par celle qu'il quitte, reçu — fini.
export type StepOfToggle = "demandee" | "acceptee" | "refusee" | "remise" | "recue";
export type Toggle = { de: string; vers: string; demandeLe: string; etape: StepOfToggle };
// `cuitSur` : la station où il cuit, telle que celle-ci la connaît ; `ici` : il cuit sur l'ordinateur du chef. `acces` : le dépôt
// refuse à la station de le récupérer ou d'y pousser, avec le geste qui le lève ; `worktree` : sa cuisine ne prépare pas de
// worktree, avec la raison et l'heure du prochain essai.
export type AccessBlocked = { bloque: "fetch" | "push"; raison: string; geste: string };
export type FailureOfWorktree = { ticket: number; raison: string; prochainEssai: string | null; acces: AccessBlocked | null };
// `clone` : la station ne parvient pas à cloner le dépôt : cause, geste, où le faire, pages GitHub, compte de la station, ce que
// gh et git ont dit (`detail`, replié) et l'écart entre deux essais en secondes. Absent quand le clone n'échoue pas.
export type FailureOfClone = { raison: string; geste: string; ou: string; liens: string[]; detail: string; reessaieToutesLes: number };
// `refus` : pourquoi la station ne sert pas le projet, pour le chef — un code stable, une phrase, et ce
// que le chef fait. Absent quand rien n'est refusé.
export type Refusal = { code: string; message: string; action: string };
export type Selections = Record<string, string>;
export type Delay = { ajouteLe: string; serviLe: string | null; duree: number | null };
export type TrackingOfProject = { nom: string; etat: StateOfProject; dit: string; autoriser: string[]; cuitSur: string | null; ici: boolean; bascule: Toggle | null; acces: AccessBlocked | null; refus: Refusal | null; worktree: FailureOfWorktree | null; clone?: FailureOfClone };

const STATES: readonly string[] = ["servi", "a-autoriser", "en-preparation", "refuse", "secondaire"];
const STEPS: readonly string[] = ["demandee", "acceptee", "refusee", "remise", "recue"];
const text = (value: unknown): value is string => typeof value === "string";
const date = (value: unknown): string | null => (text(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const nameOfStation = (value: unknown): value is string => text(value) && value.trim() !== "" && value.length <= 100;
export const CAPACITY = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;
// Les capacités lisibles, chacune une fois : la station ignore les autres.
export const capacitiesRead = (readEntries: unknown): string[] =>
  Array.isArray(readEntries) ? [...new Set(readEntries.filter((readEntry): readEntry is string => text(readEntry) && readEntry.length <= 60 && CAPACITY.test(readEntry.trim())).map((readEntry) => readEntry.trim().normalize("NFC")))] : [];
const gist = (value: unknown): value is string => text(value) && /^[A-Za-z0-9]{1,64}$/.test(value);
const readAccess = (readOne: unknown): AccessBlocked | null => {
  const { bloque: blocked, raison: reason, geste: action } = (readOne ?? {}) as Record<string, unknown>;
  return (blocked === "fetch" || blocked === "push") && text(reason) && reason.trim() !== "" && text(action) && action.trim() !== "" ? { bloque: blocked, raison: reason, geste: action } : null;
};
const readRefusal = (readOne: unknown): Refusal | null => {
  const { code, message, action } = (readOne ?? {}) as Record<string, unknown>;
  return text(code) && text(message) && message.trim() !== "" && text(action) && action.trim() !== "" ? { code, message, action } : null;
};
const readFailure = (readOne: unknown): FailureOfWorktree | null => {
  const { ticket, raison: reason, prochainEssai: nextTrial, acces: access } = (readOne ?? {}) as Record<string, unknown>;
  if (typeof ticket !== "number" || !Number.isInteger(ticket) || ticket <= 0 || !text(reason) || reason.trim() === "") return null;
  return { ticket, raison: reason, prochainEssai: date(nextTrial), acces: readAccess(access) };
};
const readClone = (readOne: unknown): FailureOfClone | null => {
  const { cause, raison: reason, geste: action, ou: or, liens: links, detail, reessaieToutesLes: reessaieAllThe } = (readOne ?? {}) as Record<string, unknown>;
  if (!text(cause) || !text(reason) || reason.trim() === "" || !text(action) || action.trim() === "") return null;
  return {
    raison: reason,
    geste: action,
    ou: text(or) ? or : "",
    // Seules des pages de GitHub s'ouvrent d'un geste.
    liens: Array.isArray(links) ? links.filter((url): url is string => text(url) && /^https:\/\/github\.com\//.test(url)) : [],
    detail: text(detail) ? detail : "",
    reessaieToutesLes: typeof reessaieAllThe === "number" && Number.isFinite(reessaieAllThe) && reessaieAllThe > 0 ? reessaieAllThe : 30,
  };
};
const sentence = (value: unknown): value is string => text(value) && value.trim() !== "";
const readSelections = (readOne: unknown): Selections => (readOne === null || typeof readOne !== "object" || Array.isArray(readOne) ? {} : Object.fromEntries(Object.entries(readOne as Record<string, unknown>).filter((entry): entry is [string, string] => sentence(entry[0]) && sentence(entry[1]))));
const calibrated = (readOne: unknown): Calibrated => {
  const { modele: model, effort } = (readOne ?? {}) as Record<string, unknown>;
  return { modele: text(model) ? model : "", effort: text(effort) ? effort : "" };
};

export function documentOfRequest(projects: readonly ProjectRequest[]): string {
  return `${JSON.stringify({ brigade: "projets", format: FORMAT, projets: projects }, null, 2)}\n`;
}

// Ce que l'app a écrit dans le gist d'une station, relu. Absent : rien de
// demandé. Illisible : null — l'app ne le réécrit pas sans le dire.
export function readRequest(raw: string | undefined): ProjectRequest[] | null {
  if (raw === undefined) return [];
  let readOne: { brigade?: unknown; projets?: unknown };
  try {
    readOne = JSON.parse(raw) as typeof readOne;
  } catch {
    return null;
  }
  if (readOne === null || typeof readOne !== "object" || readOne.brigade !== "projets" || !Array.isArray(readOne.projets)) return null;
  return (readOne.projets as unknown[]).flatMap((raw) => {
    const { nom: name, depot: repository, base, principale: main, cooks, fournit: provides, manager, reviewer, ouvertLe: openThe, demandeLe: requestThe, remise: putBackOne, reprise: resumption, choix: choice } = (raw ?? {}) as Record<string, unknown>;
    if (!text(name) || !text(repository) || !text(base)) return [];
    const capacities = capacitiesRead(provides);
    const thePutBack = (putBackOne ?? {}) as Record<string, unknown>;
    const theResumption = (resumption ?? {}) as Record<string, unknown>;
    const selections = readSelections(choice);
    return [
      {
        nom: name,
        depot: repository,
        base,
        principale: main === true,
        cooks: typeof cooks === "number" ? cooks : 0,
        manager: calibrated(manager),
        reviewer: calibrated(reviewer),
        ouvertLe: date(openThe),
        demandeLe: date(requestThe),
        ...(nameOfStation(thePutBack.vers) && gist(thePutBack.gist) && date(thePutBack.demandeLe) !== null ? { remise: { vers: thePutBack.vers, gist: thePutBack.gist, demandeLe: thePutBack.demandeLe as string } } : {}),
        ...(nameOfStation(theResumption.de) && gist(theResumption.gist) && date(theResumption.demandeLe) !== null ? { reprise: { de: theResumption.de, gist: theResumption.gist, demandeLe: theResumption.demandeLe as string } } : {}),
        ...(capacities.length === 0 ? {} : { fournit: capacities }),
        // Réécrites telles quelles par tout autre geste : sans elles, la station oublierait ce que le chef a choisi.
        ...(Object.keys(selections).length === 0 ? {} : { choix: selections }),
      },
    ];
  });
}

export function readTracking(raw: string | undefined): TrackingOfProject[] {
  if (raw === undefined) return [];
  try {
    const readOne = JSON.parse(raw) as { brigade?: unknown; projets?: unknown };
    if (readOne?.brigade !== "projets-suivi" || !Array.isArray(readOne.projets)) return [];
    return (readOne.projets as unknown[]).flatMap((raw) => {
      const { nom: name, etat: state, dit: said, autoriser: allow, cuitSur: cookedOn, ici: here, bascule: toggle, acces: access, refus: refusal, worktree, clone } = (raw ?? {}) as Record<string, unknown>;
      if (!text(name) || !text(state) || !STATES.includes(state)) return [];
      const failureOfClone = readClone(clone);
      return [
        {
          nom: name,
          etat: state as StateOfProject,
          dit: text(said) ? said : "",
          autoriser: Array.isArray(allow) ? allow.filter((url): url is string => text(url) && /^https:\/\/github\.com\//.test(url)) : [],
          cuitSur: nameOfStation(cookedOn) ? cookedOn : null,
          ici: here === true,
          bascule: readToggle(toggle),
          acces: readAccess(access),
          refus: readRefusal(refusal),
          worktree: readFailure(worktree),
          ...(failureOfClone === null ? {} : { clone: failureOfClone }),
        },
      ];
    });
  } catch {
    return [];
  }
}

// Où en est un projet neuf, de son ajout à son premier ticket (`Onboarding`) : la station principale l'écrit dans son suivi, sous
// `onboarding`, par nom de projet. Quatre étapes dans l'ordre, chacune faite, courante ou à venir, avec sa phrase et, courante, le
// geste attendu du chef ; le ticket qui prépare le dépôt, son état, et, en échec, pourquoi et quand il repart. L'app n'en ouvre que
// des pages de GitHub.
export type ActionOfOnboarding = { liens: string[] };
export type StepOfOnboarding = { geste: ActionOfOnboarding | null };
export type PreparationOfRepository = { url: string; pr: string | null };
export type Onboarding = { etapes: StepOfOnboarding[]; preparation: PreparationOfRepository | null; sansBacASable: boolean | null };

const STATES_OF_STEP: readonly string[] = ["faite", "courante", "a-venir"];
const STATES_OF_PREPARATION: readonly string[] = ["en-cours", "en-echec", "a-relire", "suspendu", "faite", "abandonne"];
const pageGitHub = (value: unknown): value is string => text(value) && /^https:\/\/github\.com\//.test(value);

function readAction(readOne: unknown): ActionOfOnboarding | null {
  if (readOne === null || typeof readOne !== "object") return null;
  const { quoi: what, liens: links } = readOne as Record<string, unknown>;
  if (!text(what) || what.trim() === "") return null;
  return { liens: Array.isArray(links) ? links.filter(pageGitHub) : [] };
}

function readPreparation(readEntry: unknown): PreparationOfRepository | null {
  if (readEntry === null || typeof readEntry !== "object") return null;
  const { ticket, url, etat: state, pr } = readEntry as Record<string, unknown>;
  if (typeof ticket !== "number" || !Number.isInteger(ticket) || ticket <= 0 || !pageGitHub(url) || !text(state) || !STATES_OF_PREPARATION.includes(state)) return null;
  return { url, pr: pageGitHub(pr) ? pr : null };
}

function readOneOnboarding(readOne: unknown): Onboarding | null {
  if (readOne === null || typeof readOne !== "object") return null;
  const { etat: state, etapes: steps, preparation, sansBacASable: withoutSandbox } = readOne as Record<string, unknown>;
  if ((state !== "en-cours" && state !== "pret") || !Array.isArray(steps)) return null;
  const readEntries = steps.flatMap((raw): StepOfOnboarding[] => {
    const { etape: step, titre: title, etat: itsOwn, geste: action } = (raw ?? {}) as Record<string, unknown>;
    if (!text(step) || !text(title) || !text(itsOwn) || !STATES_OF_STEP.includes(itsOwn)) return [];
    return [{ geste: readAction(action) }];
  });
  if (readEntries.length === 0) return null;
  return { etapes: readEntries, preparation: readPreparation(preparation), sansBacASable: typeof withoutSandbox === "boolean" ? withoutSandbox : null };
}

export function readOnboarding(raw: string | undefined): Record<string, Onboarding> {
  if (raw === undefined) return {};
  try {
    const readOne = JSON.parse(raw) as { brigade?: unknown; onboarding?: unknown };
    if (readOne?.brigade !== "projets-suivi" || readOne.onboarding === null || typeof readOne.onboarding !== "object" || Array.isArray(readOne.onboarding)) return {};
    return Object.fromEntries(
      Object.entries(readOne.onboarding as Record<string, unknown>).flatMap(([name, oneOf]): [string, Onboarding][] => {
        const onboarding = readOneOnboarding(oneOf);
        return onboarding === null ? [] : [[name, onboarding]];
      }),
    );
  } catch {
    return {};
  }
}

export function readToggle(readEntry: unknown): Toggle | null {
  const { de: of, vers: to, demandeLe: requestThe, etape: step } = (readEntry ?? {}) as Record<string, unknown>;
  return nameOfStation(of) && nameOfStation(to) && date(requestThe) !== null && text(step) && STEPS.includes(step) ? { de: of, vers: to, demandeLe: requestThe as string, etape: step as StepOfToggle } : null;
}
