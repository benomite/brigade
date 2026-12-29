import { setTimeout as wait } from "node:timers/promises";
import { FRESHNESS_MAX_OF_A_READ_MS, INTERVAL_OF_THE_STANDBY_MS } from "../vue/projects-served/freshness.ts";
import type { ReadOfBoardOfRepository, LineOfTheFile, HeadingOfBoard, BoardRead, PauseOfReads } from "./read.ts";

export const FACTS = "facts";
export const STATUS = "status";

export type OutputOfBoard = { commande: string; texte: string };
export type FailureOfBoard = { erreur: string; atteinte: true; cas: null; duTableau: true; pasPublie?: true; horsLigne?: true; pause?: PauseOfReads };
export type ReadOfRail = { projet: string; demande: number; a: string } & ({ sorties: OutputOfBoard[]; publieLe?: string; pause?: PauseOfReads; mainVerte?: BoardRead["mainVerte"]; imagesDesRevues?: BoardRead["imagesDesRevues"] } | FailureOfBoard);
export type CommandRequested = string | ((...readEntries: never[]) => string);

const TITLE = 11;
const line = (title: string, value: string) => `${title.padEnd(TITLE)}${value}`;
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

const linesOfHeading = ({ titre: title, lignes: lines }: HeadingOfBoard): string[] =>
  lines.map((text, rank) => (rank === 0 ? (title === "" ? text : line(title, text)) : `${" ".repeat(TITLE)}${text}`));

export function blockAwaiting({ file, bilans, lu: readOne }: { file: readonly LineOfTheFile[]; bilans: readonly string[]; lu: string }): string[] {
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

export function outputOfBoard(readOne: BoardRead, command: CommandRequested): { texte: string } | { raison: string; pasPublie?: true } {
  if (command === FACTS) return { texte: JSON.stringify(readOne.faits) };
  if (command === STATUS) return { texte: statusOfBoard(readOne) };
  const name = typeof command === "string" ? `\`${command}\`` : "this reading";
  return { raison: `${name.charAt(0).toUpperCase()}${name.slice(1)} is not read from GitHub for ${readOne.depot}: only the station's log carries it.`, pasPublie: true };
}

export function readOfBoard(readOne: ReadOfBoardOfRepository, project: string, request: number, commands: readonly CommandRequested[]): ReadOfRail {
  const failure = (error: string, notPublished?: true, outsideLine?: true, pause?: PauseOfReads): ReadOfRail => ({ projet: project, demande: request, a: readOne.luLe, erreur: error, atteinte: true, cas: null, duTableau: true, ...(notPublished === undefined ? {} : { pasPublie: notPublished }), ...(outsideLine === undefined ? {} : { horsLigne: outsideLine }), ...(pause === undefined ? {} : { pause }) });
  if (!readOne.lu) return failure(readOne.raison, undefined, readOne.horsLigne, readOne.pause);
  const outputs: OutputOfBoard[] = [];
  for (const command of commands) {
    const output = outputOfBoard(readOne, command);
    if ("raison" in output) return failure(output.raison, output.pasPublie);
    outputs.push({ commande: command as string, texte: output.texte });
  }
  return { projet: project, demande: request, a: readOne.luLe, sorties: outputs, publieLe: readOne.luLe, ...(readOne.pause === undefined ? {} : { pause: readOne.pause }), ...(readOne.mainVerte === undefined ? {} : { mainVerte: readOne.mainVerte }), ...(readOne.imagesDesRevues === undefined ? {} : { imagesDesRevues: readOne.imagesDesRevues }) };
}

export type KeptReads = { lire(name: string): BoardRead | undefined; ecrire(name: string, readOne: BoardRead): void };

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
      const kept = succeeded.get(name) ?? options.garde?.lire(name);
      if (kept !== undefined && !succeeded.has(name)) succeeded.set(name, kept);
      return kept;
    },
    oublier(): void {
      readEntries.clear();
    },
  };
}

export function openStandbyOfBoard<P extends { nom: string }>(options: {
  lire: (project: P) => Promise<ReadOfBoardOfRepository>;
  intervalleMs?: number;
  attendre?: typeof wait;
  lisible?: (project: P) => boolean;
  surLecture(reading: ReadOfRail): void;
}) {
  let tour: AbortController | undefined;

  async function follow(project: P, commands: readonly CommandRequested[], request: number, signal: AbortSignal): Promise<void> {
    for (;;) {
      if (options.lisible?.(project) ?? true) {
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
