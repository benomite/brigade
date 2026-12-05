// La vue du rail d'un projet, nourrie de GitHub seul : colonnes, cartes, file TODO et état de la cuisine se tirent des
// issues, labels et PR du dépôt, lus par lecture.ts. Il suffit que l'app soit connectée à GitHub.
//
// Ce module rend cette lecture sous la forme que le rail lisait sur la box (box.ts, `Lecture`), pour que facts.ts,
// awaiting.ts, words-of-state.ts et home.ts dessinent le même rail : `facts` (l'objet `faits`) et `status` (ses rubriques, le bloc
// `awaiting`, la ligne `rail` et celle de chaque ticket). Ce que GitHub ne porte pas n'est pas lu : la lecture échoue en
// `pasPublie`, jamais un rail vide. Aucun import de box.ts : rien ici ne peut lancer de commande.
// Les veilles du rail (`ouvrirVeilleDuTableau`) passent par `tenirLecturesDuTableau` : une lecture à la fois par projet.
import { setTimeout as wait } from "node:timers/promises";
import { FRESHNESS_MAX_OF_A_READ_MS, INTERVAL_OF_THE_STANDBY_MS } from "../vue/served/freshness.ts";
import type { ReadOfBoardOfRepository, LineOfTheFile, HeadingOfBoard, BoardRead, PauseOfReads } from "./read.ts";

// Les commandes que la lecture remplace, comme la veille des box les nomme (facts.ts, `COMMANDE` ; upstream.ts) : la vue
// du rail les demande, la lecture en rend la sortie.
export const FACTS = "facts";
export const STATUS = "status";
export const UPSTREAM = "upstream";

// Une lecture, de la forme de celle de la veille des box (box.ts, `Lecture`) : des sorties, ou l'échec de la lecture de
// GitHub — `duTableau` la distingue d'une commande en échec, et `erreur` est sa raison en une phrase.
export type OutputOfBoard = { commande: string; texte: string };
// `horsLigne` : GitHub n'a pas été joint (read.ts) — l'app est hors ligne, rien n'est en panne (#1818).
export type FailureOfBoard = { erreur: string; atteinte: true; cas: null; duTableau: true; pasPublie?: true; horsLigne?: true; pause?: PauseOfReads };
// `publieLe` : l'heure où l'état montré a été lu sur GitHub — l'âge du rail (#2054).
export type ReadOfRail = { projet: string; demande: number; a: string } & ({ sorties: OutputOfBoard[]; publieLe?: string; pause?: PauseOfReads; mainVerte?: BoardRead["mainVerte"] } | FailureOfBoard);
// Une commande demandée : son texte — ou ce qui le compose d'après les sorties d'avant (box.ts, `Commande`), que la
// lecture ne rend pas.
export type CommandRequested = string | ((...readEntries: never[]) => string);

// Les titres de `status` sur onze colonnes.
const TITLE = 11;
const line = (title: string, value: string) => `${title.padEnd(TITLE)}${value}`;
// Le bord du bloc `awaiting`, que le second relit.
const HEAD_AWAITING = "awaiting";
const END_AWAITING = "end awaiting";

export function durationIn(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(hours / 24)} d`;
}

// Les lignes d'une rubrique, comme `status` les écrit : la première sur la ligne de son titre, les suivantes en retrait
// — la forme que words-of-state.ts et awaiting.ts relisent.
const linesOfHeading = ({ titre: title, lignes: lines }: HeadingOfBoard): string[] =>
  lines.map((text, rank) => (rank === 0 ? (title === "" ? text : line(title, text)) : `${" ".repeat(TITLE)}${text}`));

// Le bloc `awaiting` de `status` : sa tête, une ligne par attente — son nom,
// depuis combien de temps, ce qui attend et le geste, son titre —, puis ce qui n'est pas une décision. Les durées se
// comptent jusqu'à la lecture (`lu`). Ce qui attend le chef lu de GitHub (wait-of-chef.ts, #2460) passe par lui :
// l'app et le second en lisent le même bloc.
export function blockAwaiting({ file, bilans, lu: readOne }: { file: readonly LineOfTheFile[]; bilans: readonly string[]; lu: string }): string[] {
  // Une attente dont le début n'est pas connu ne dit aucune durée (#4951).
  const since = (instant: string | null, before = "") => (instant === null ? "" : `${before}for ${durationIn(Date.parse(readOne) - Date.parse(instant))}`);
  const oldest = file.find(({ depuis }) => depuis !== null)?.depuis ?? null;
  const head =
    file.length === 0
      ? "nothing awaits the chef"
      : file.length === 1
        ? `1 decision awaits the chef${since(oldest, " — ")}`
        : `${file.length} decisions await the chef${since(oldest, " — the oldest ")}`;
  return [
    line(HEAD_AWAITING, head),
    ...file.map(({ nom: name, depuis: instant, ligne: said, titre: title }) => `  ${name}  ${since(instant) === "" ? "" : `${since(instant)}  `}${said}${title === null ? "" : `  ${title}`}`),
    ...bilans.map((bilan) => `  ${bilan}`),
    END_AWAITING,
    "",
  ];
}

// La sortie de `status` que la lecture porte : ses rubriques dans l'ordre de `status`, le bloc `awaiting` juste avant la
// ligne `rail`, et sous elle la ligne de chaque ticket. Sans ce que la box seule lit (les serveurs, les worktrees, les
// transcripts, les derniers événements) : GitHub ne le porte pas.
export function statusOfBoard(readOne: Pick<BoardRead, "file" | "bilans" | "cuisine" | "lignesDuRail" | "luLe">): string {
  const { rubriques: headings } = readOne.cuisine;
  const rankOfRail = headings.findIndex(({ titre: title }) => title === "rail");
  const before = rankOfRail === -1 ? headings : headings.slice(0, rankOfRail);
  const after = rankOfRail === -1 ? [] : headings.slice(rankOfRail + 1);
  const rail = rankOfRail === -1 ? { titre: "rail", lignes: [`${readOne.lignesDuRail.length} on the rail`] } : (headings[rankOfRail] as HeadingOfBoard);
  return [
    ...before.flatMap(linesOfHeading),
    "",
    ...blockAwaiting({ file: readOne.file, bilans: readOne.bilans, lu: readOne.luLe }),
    line("rail", rail.lignes[0] ?? ""),
    ...readOne.lignesDuRail.map(({ ligne: itsOwnOne }) => itsOwnOne),
    "",
    ...after.flatMap(linesOfHeading),
    "",
  ].join("\n");
}

// La sortie d'une commande demandée, tirée de la lecture — ou pourquoi elle ne s'en tire pas, en une phrase.
export function outputOfBoard(readOne: BoardRead, command: CommandRequested): { texte: string } | { raison: string; pasPublie?: true } {
  if (command === FACTS) return { texte: JSON.stringify(readOne.faits) };
  if (command === STATUS) return { texte: statusOfBoard(readOne) };
  const name = typeof command === "string" ? `\`${command}\`` : "this reading";
  return { raison: `${name.charAt(0).toUpperCase()}${name.slice(1)} is not read from GitHub for ${readOne.depot}: only the station's log carries it.`, pasPublie: true };
}

// La lecture de la veille que celle de GitHub donne, pour ces commandes, dans leur ordre : la première qui ne s'en tire
// pas fait l'échec, comme la première commande qui échoue sur une box.
export function readOfBoard(readOne: ReadOfBoardOfRepository, project: string, request: number, commands: readonly CommandRequested[]): ReadOfRail {
  const failure = (error: string, notPublished?: true, outsideLine?: true, pause?: PauseOfReads): ReadOfRail => ({ projet: project, demande: request, a: readOne.luLe, erreur: error, atteinte: true, cas: null, duTableau: true, ...(notPublished === undefined ? {} : { pasPublie: notPublished }), ...(outsideLine === undefined ? {} : { horsLigne: outsideLine }), ...(pause === undefined ? {} : { pause }) });
  if (!readOne.lu) return failure(readOne.raison, undefined, readOne.horsLigne, readOne.pause);
  const outputs: OutputOfBoard[] = [];
  for (const command of commands) {
    const output = outputOfBoard(readOne, command);
    if ("raison" in output) return failure(output.raison, output.pasPublie);
    outputs.push({ commande: command as string, texte: output.texte });
  }
  return { projet: project, demande: request, a: readOne.luLe, sorties: outputs, publieLe: readOne.luLe, ...(readOne.pause === undefined ? {} : { pause: readOne.pause }), ...(readOne.mainVerte === undefined ? {} : { mainVerte: readOne.mainVerte }) };
}

// Le dernier rail lu de chaque projet, gardé sur disque pour survivre à un redémarrage de l'app (#4620) : sous la pause du
// budget GitHub, un rail lu avant s'affiche, avec son âge, au lieu de rien.
export type KeptReads = { lire(name: string): BoardRead | undefined; ecrire(name: string, readOne: BoardRead): void };

// Les lectures des projets sur GitHub : une seule à la fois par projet, reprise par qui la demande tant qu'elle a moins
// de `fraicheurMs` — les veilles du rail, des faits et de l'amont, lancées ensemble, n'en font qu'une. La dernière
// lecture réussie de chaque projet est gardée : c'est elle que visent les gestes du rail (actions-github.ts).
export function holdReadsOfBoard<P extends { nom: string }>(options: { lire: (project: P) => Promise<ReadOfBoardOfRepository>; fraicheurMs: number; maintenant?: () => number; garde?: KeptReads }) {
  const now = options.maintenant ?? Date.now;
  const freshnessMs = Math.min(options.fraicheurMs, FRESHNESS_MAX_OF_A_READ_MS);
  const readEntries = new Map<string, { a: number; lecture: Promise<ReadOfBoardOfRepository> }>();
  const succeeded = new Map<string, BoardRead>();
  return {
    lire(project: P): Promise<ReadOfBoardOfRepository> {
      const heldOne = readEntries.get(project.nom);
      if (heldOne !== undefined && now() - heldOne.a < freshnessMs) return heldOne.lecture;
      const reading = options.lire(project).then((readOne) => {
        // Le rail gardé que rend la pause n'est pas une lecture neuve : ni gardé de nouveau, ni pris pour la dernière lue.
        if (readOne.lu && readOne.pause === undefined) {
          succeeded.set(project.nom, readOne);
          options.garde?.ecrire(project.nom, readOne);
        }
        return readOne;
      });
      readEntries.set(project.nom, { a: now(), lecture: reading });
      return reading;
    },
    dernier(name: unknown): BoardRead | undefined {
      if (typeof name !== "string") return undefined;
      // Après un redémarrage, la dernière lecture gardée sur disque (#4620) tient lieu de la dernière lue.
      const kept = succeeded.get(name) ?? options.garde?.lire(name);
      if (kept !== undefined && !succeeded.has(name)) succeeded.set(name, kept);
      return kept;
    },
    // La prochaine lecture va à GitHub, sans reprendre la dernière : « read again », ou un geste posté.
    oublier(): void {
      readEntries.clear();
    },
  };
}

// La veille du rail sur GitHub : l'usage de celle des box (box.ts, `ouvrirVeille`) — ce qui est affiché, les
// commandes à y lire, la demande à laquelle chaque lecture répond. Chaque projet est lu tout de suite,
// puis à chaque intervalle. `lisible` : un projet dont la vue lit le rail (absent : tous).
export function openStandbyOfBoard<P extends { nom: string }>(options: {
  lire: (project: P) => Promise<ReadOfBoardOfRepository>;
  // Absent, la veille du rail de l'app : `INTERVALLE_DE_LA_VEILLE_MS`.
  intervalleMs?: number;
  // L'attente entre deux lectures : celle de Node, sauf aux tests, qui lisent l'intervalle demandé sans l'attendre.
  attendre?: typeof wait;
  lisible?: (project: P) => boolean;
  surLecture(reading: ReadOfRail): void;
}) {
  let tour: AbortController | undefined;

  async function follow(project: P, commands: readonly CommandRequested[], request: number, signal: AbortSignal): Promise<void> {
    for (;;) {
      if (options.lisible?.(project) ?? true) {
        // `lire` ne lève pas (read.ts) ; un pont qui lèverait quand même rend un échec, pas une veille arrêtée.
        const readOne = await options.lire(project).catch((error: unknown): ReadOfBoardOfRepository => ({ lu: false, depot: project.nom, luLe: new Date().toISOString(), raison: `The rail was not read: ${error instanceof Error ? error.message : String(error)}` }));
        if (signal.aborted) return;
        options.surLecture(readOfBoard(readOne, project.nom, request, commands));
      }
      await (options.attendre ?? wait)(options.intervalleMs ?? INTERVAL_OF_THE_STANDBY_MS, undefined, { signal }).catch(() => {});
      if (signal.aborted) return;
    }
  }

  function stop(): void {
    tour?.abort();
  }

  return {
    regarder(projects: readonly P[], commands: readonly CommandRequested[], request: number): void {
      stop();
      const { signal } = (tour = new AbortController());
      for (const project of projects) void follow(project, commands, request, signal);
    },
    fermer: stop,
  };
}
