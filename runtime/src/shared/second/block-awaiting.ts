const TITLE = 11;
const HEAD_AWAITING = "awaiting";
const END_AWAITING = "end awaiting";

export type LineOfTheBlock = { nom: string; titre: string | null; depuis: string | null; ligne: string };

export const lineOfStatus = (title: string, value: string) => `${title.padEnd(TITLE)}${value}`;
export const indentOfStatus = " ".repeat(TITLE);

function durationIn(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(hours / 24)} d`;
}

export function blockAwaiting({ file, bilans, lu: readOne }: { file: readonly LineOfTheBlock[]; bilans: readonly string[]; lu: string }): string[] {
  const since = (instant: string | null, before = "") => (instant === null ? "" : `${before}for ${durationIn(Date.parse(readOne) - Date.parse(instant))}`);
  const oldest = file.find(({ depuis }) => depuis !== null)?.depuis ?? null;
  const head =
    file.length === 0
      ? "nothing awaits the chef"
      : file.length === 1
        ? `1 decision awaits the chef${since(oldest, " — ")}`
        : `${file.length} decisions await the chef${since(oldest, " — the oldest ")}`;
  return [
    lineOfStatus(HEAD_AWAITING, head),
    ...file.map(({ nom: name, depuis: instant, ligne: said, titre: title }) => `  ${name}  ${since(instant) === "" ? "" : `${since(instant)}  `}${said}${title === null ? "" : `  ${title}`}`),
    ...bilans.map((bilan) => `  ${bilan}`),
    END_AWAITING,
    "",
  ];
}
