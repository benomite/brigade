// Les stations du chef sur la home : celles qu'il a appairées, et celles de son compte qui ne le sont pas tant qu'elles sont en ligne,
// lues sur GitHub toutes les trente secondes, chacune en une ligne (« online · version X · no project », « offline for 4 min · … »). Une station éteinte passe hors ligne sans quitter la
// liste ; une lecture ratée garde la liste d'avant et dit pourquoi elle n'est pas fraîche.
// L'appairage : le chef tape le code de la station ; l'app cherche parmi les gists de station du compte celui qui publie
// l'empreinte de ce code et y écrit l'appairage. Un code mal formé, inconnu ou échu est refusé en une ligne, sans rien écrire.
import { capacitiesRead } from "../projects/request.ts";
import { documentOfPairing, fingerprint, FILE_PAIRING, FILE_STATION, FILE_TERMINAL, readPairing, readTerminal, readDocument, normalize, type DocumentPairing, type DocumentStation, type PublishedConnection, type PublishedEngine, type PublishedTerminal } from "./document.ts";
import { followTheVersions, type VersionsViews } from "./versions.ts";
import { readRefusals, rewriteWanted, WANTED_FILE, WANTED_REFUSALS_FILE, type Wanted, type WantedRefusal } from "./wanted.ts";
import type { GistOfStation, GitHubOfStations } from "../account/stations/github.ts";
export type StateOfStation = "en-ligne" | "hors-ligne" | "illisible";
// Une station telle que la home la montre. `id` : son gist. `cuisine` : faux d'un téléphone ; `coeurs` : ceux de sa machine, si
// publiés. Pour la liste de l'accueil (home.ts) : `dit`, son état en quelques mots (« online », « offline for 12 min ») ; sa
// `version` ; ses `projets` ; sa connexion Max, nulle si elle n'en dit rien ; `versionDit`, sa ligne de mise à jour
// (`ligneDeVersion`) ; `fournit`, ce que son appairage dit qu'elle fournit (document.ts).
export type StationVue = { terminal?: PublishedTerminal; id: string; nom: string; machine: string; coeurs?: number; cuisine?: false; fournit?: string[]; etat: StateOfStation; ligne: string; dit: string; version: string; projets: string[]; max: PublishedConnection["etat"] | null; maxDepuis?: string | null; moteur?: PublishedEngine; versionDit?: string; refusals?: WantedRefusal[] };
// `sans` : pourquoi la dernière lecture n'a pas abouti (la liste est celle d'avant). `limite` : GitHub limite les appels du
// compte, `reprise` l'heure où il les rend, nulle s'il ne l'a pas dite.
export type SeenOfStations = { a: string; stations: StationVue[]; sans?: string; limite?: { reprise: string | null } };
export type Asked = { demandee: string } | { refus: string; detail?: string };
export type Pairing = { appairee: string } | { refus: string; detail?: string };
export const CADENCE_MS = 30_000;

// La station est dite hors ligne quand elle a manqué deux signes de vie, à la minute près (un signe en retard ne la fait pas clignoter).
export const outsideLineAfter = (cadenceMs: number) => 2 * cadenceMs + 30_000;

export function duration(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(hours / 24)} days`;
}

export const projectsOf = (projects: readonly string[]) => (projects.length === 0 ? "no project" : `${projects.length} project${projects.length > 1 ? "s" : ""}: ${projects.join(", ")}`);

export function stateOf(document: DocumentStation, now: number): { etat: StateOfStation; dit: string } {
  const sign = Date.parse(document.signeDeVie);
  const stopped = document.arreteeLe === null ? null : Date.parse(document.arreteeLe);
  const since = stopped !== null && stopped >= sign ? stopped : now - sign > outsideLineAfter(document.cadenceMs) ? sign : null;
  return since === null ? { etat: "en-ligne", dit: "online" } : { etat: "hors-ligne", dit: `offline for ${duration(now - since)}` };
}

// La ligne de mise à jour de la page d'une station (« up to date · on this version for 3 days »). Une station hors ligne n'est
// dite à jour de rien, une mise à jour ratée ne dit pas « up to date » ; `depuisLe` (versions.ts) manque : pas de durée.
export function lineOfVersion(document: DocumentStation, now: number, sinceThe: string | null = null): string {
  if (stateOf(document, now).etat !== "en-ligne") return "";
  const since = sinceThe === null ? "" : `on this version for ${duration(now - Date.parse(sinceThe))}`;
  return document.miseAJour === null ? ["up to date", since].filter((piece) => piece !== "").join(" · ") : since;
}

export function lineOf(document: DocumentStation, now: number): { etat: StateOfStation; ligne: string } {
  const { etat: state, dit: said } = stateOf(document, now);
  return { etat: state, ligne: `${said} · version ${document.version} · ${projectsOf(document.projets)}` };
}

// Ce que `gh` répond quand GitHub limite les appels du compte (« API rate limit exceeded… »).
export const LIMIT = /rate limit/i;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
export type OptionsStations = {
  github: GitHubOfStations;
  surLecture: (seenOne: SeenOfStations) => void;
  cadenceMs?: number;
  maintenant?: () => number;
  versions?: VersionsViews;
};

export type Stations = {
  vu(): SeenOfStations | undefined;
  relire(): Promise<SeenOfStations>;
  // `fournit` : ce que la station fournit, quand l'app de sa machine l'appaire — l'appairage le porte.
  appairer(tape: unknown, provides?: readonly string[]): Promise<Pairing>;
  // Réécrit ce que l'appairage d'une station dit qu'elle fournit, s'il en dit autre chose — la station de cet
  // ordinateur, appairée avant que l'app ne l'y écrive. Rend vrai quand il a été réécrit.
  tenirCeQuElleFournit(id: string, provides: readonly string[]): Promise<boolean>;
  askToCook(to: string, wanted: Wanted): Promise<Asked>;
  withdrawWanted(repo: string): Promise<void>;
  fermer(): void;
};

export function holdStations(options: OptionsStations): Stations {
  const { github } = options;
  const now = options.maintenant ?? Date.now;
  const readOnes = new Map<string, { misAJour: string; document: DocumentStation | { illisible: string }; appairage: DocumentPairing | null; terminal: PublishedTerminal | null; refusals: WantedRefusal[] }>();
  let seenOne: SeenOfStations | undefined;
  let inProgress: Promise<SeenOfStations> | undefined;
  const versions = followTheVersions(options.versions);

  const show = (without?: string, limit?: SeenOfStations["limite"]): SeenOfStations => {
    const instant = now();
    const stations = [...readOnes].map(([id, { document, appairage: pairing, terminal, refusals }]): StationVue =>
      "illisible" in document
        ? { id, nom: id, machine: "", etat: "illisible", ligne: `unreadable: ${document.illisible}`, dit: "unreadable", version: "", projets: [], max: null, versionDit: "" }
        : {
            id,
            nom: document.nom,
            machine: document.machine,
            ...(document.cuisine === false ? { cuisine: false as const } : {}),
            ...(document.coeurs === undefined ? {} : { coeurs: document.coeurs }),
            ...(pairing?.fournit === undefined ? {} : { fournit: pairing.fournit }),
            ...(terminal === null ? {} : { terminal }),
            ...lineOf(document, instant),
            dit: stateOf(document, instant).dit,
            version: document.version,
            projets: document.projets,
            // Une station qui se tait ne dit plus sa connexion : ce qu'elle en a publié avant n'est plus sûr.
            max: stateOf(document, instant).etat === "en-ligne" ? (document.connexionMax?.etat ?? null) : null,
            maxDepuis: stateOf(document, instant).etat === "en-ligne" ? (document.connexionMax?.depuis ?? null) : null,
            // Pas plus que sa connexion : le moteur d'une station qui se tait n'est plus sûr.
            ...(document.moteur === undefined || stateOf(document, instant).etat !== "en-ligne" ? {} : { moteur: document.moteur }),
            versionDit: lineOfVersion(document, instant, versions.vue(id, document.version, instant)),
            ...(refusals.length === 0 ? {} : { refusals }),
          },
    );
    stations.sort((a, b) => a.nom.localeCompare(b.nom) || a.id.localeCompare(b.id));
    seenOne = { a: new Date(instant).toISOString(), stations, ...(without === undefined ? {} : { sans: without }), ...(limit === undefined ? {} : { limite: limit }) };
    options.surLecture(seenOne);
    return seenOne;
  };

  const readGist = async (gist: GistOfStation) => {
    const before = readOnes.get(gist.id);
    if (before !== undefined && before.misAJour === gist.misAJour && gist.misAJour !== "") return before;
    const files = await github.lire(gist.id);
    if (files === null) return undefined;
    const raw = files[FILE_STATION];
    return { misAJour: gist.misAJour, document: raw === undefined ? { illisible: "its gist no longer holds its state" } : readDocument(raw), appairage: readPairing(files[FILE_PAIRING]), terminal: readTerminal(files[FILE_TERMINAL]), refusals: readRefusals(files[WANTED_REFUSALS_FILE]) };
  };

  const read = async (): Promise<SeenOfStations> => {
    try {
      const listed = await github.lister();
      const rereadOnes = await Promise.all(listed.map(async (gist) => [gist, await readGist(gist)] as const));
      readOnes.clear();
      const instant = now();
      for (const [{ id, appairee: paired }, readOne] of rereadOnes) if (readOne !== undefined && (paired || ("nom" in readOne.document && stateOf(readOne.document, instant).etat === "en-ligne"))) readOnes.set(id, readOne);
      return show();
    } catch (error) {
      const without = `your stations could not be read on GitHub — ${message(error)}`;
      // GitHub limite les appels du compte : l'heure où il les rend se lit sans en dépenser un.
      if (!LIMIT.test(without)) return show(without);
      return show(without, { reprise: (await github.reprise?.().catch(() => null)) ?? null });
    }
  };

  const reread = () => {
    inProgress ??= read().finally(() => (inProgress = undefined));
    return inProgress;
  };

  const pair = async (tape: unknown, provides: readonly string[] = []): Promise<Pairing> => {
    const said = typeof tape === "string" ? tape.trim() : "";
    const code = normalize(said);
    if (code === null) return { refus: `“${said.slice(0, 20)}” is not a pairing code: the station shows 8 letters and digits, like 7KQ2-M9XD` };
    const searched = fingerprint(code);
    let name: string;
    try {
      const candidates = (await github.lister()).filter(({ appairee: pairedOne }) => !pairedOne);
      const documents = await Promise.all(
        candidates.map(async ({ id }) => {
          const raw = (await github.lire(id))?.[FILE_STATION];
          const document = raw === undefined ? undefined : readDocument(raw);
          return document === undefined || "illisible" in document ? undefined : { id, document };
        }),
      );
      const instant = now();
      const found = documents.find((readOne) => readOne?.document.appairage?.empreinte === searched || readOne?.document.echus.includes(searched) === true);
      if (found === undefined) return { refus: "no station shows this code: check it on the station, it is 8 letters and digits" };
      const { appairage: pairing } = found.document;
      name = found.document.nom;
      if (pairing?.empreinte !== searched || Date.parse(pairing.expireLe) <= instant) return { refus: `this code has expired: station ${name} shows a new one in its log — type that one` };
      await github.ecrire(found.id, { [FILE_PAIRING]: documentOfPairing({ appaireeLe: new Date(instant).toISOString(), empreinte: searched, fournit: [...provides] }) });
    } catch (error) {
      return { refus: "nothing was paired: GitHub could not be read or written", detail: message(error) };
    }
    // La home la montre tout de suite : une lecture partie avant l'écriture ne la verrait pas.
    await inProgress;
    await reread();
    return { appairee: name };
  };

  const holdWhatItProvides = async (id: string, provides: readonly string[]): Promise<boolean> => {
    const readOne = readOnes.get(id);
    const pairing = readOne?.appairage ?? null;
    const wanted = capacitiesRead(provides);
    if (pairing === null || (pairing.fournit ?? []).join("+") === wanted.join("+")) return false;
    await github.ecrire(id, { [FILE_PAIRING]: documentOfPairing({ ...pairing, fournit: wanted }) });
    await inProgress;
    await reread();
    return true;
  };

  const rewriteAll = async (repo: string, to: string | null, wanted: Wanted | null) => {
    const holding = (await github.lister()).filter((gist) => gist.wanted || gist.id === to);
    for (const { id } of holding) {
      const files = await github.lire(id);
      const rewritten = files === null ? null : rewriteWanted(files[WANTED_FILE], repo, id === to ? wanted : null);
      if (rewritten !== null) await github.ecrire(id, { [WANTED_FILE]: rewritten });
    }
    await inProgress;
    await reread();
  };

  const askToCook = async (to: string, wanted: Wanted): Promise<Asked> => {
    const station = seenOne?.stations.find(({ id }) => id === to);
    if (station === undefined) return { refus: "this station is no longer one of your stations" };
    try {
      await rewriteAll(wanted.repo, to, wanted);
    } catch (error) {
      return { refus: `${station.nom} was not asked: GitHub could not be written`, detail: message(error) };
    }
    return { demandee: station.nom };
  };

  void reread();
  const standby = setInterval(() => void reread(), options.cadenceMs ?? CADENCE_MS);

  return {
    vu: () => seenOne,
    relire: reread,
    appairer: pair,
    tenirCeQuElleFournit: holdWhatItProvides,
    askToCook,
    withdrawWanted: (repo) => rewriteAll(repo, null, null),
    fermer: () => clearInterval(standby),
  };
}
