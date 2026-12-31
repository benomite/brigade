export const WANTED_FILE = "brigade-wanted.json";
export const WANTED_REFUSALS_FILE = "brigade-wanted-refusals.json";
export type Wanted = { name: string; repo: string; host: "github" | "gitlab"; tickets?: string; requestedAt: string };
export type WantedRefusal = { repo: string; reason: string };

const MAX_REASON = 300;
const sameRepo = (a: unknown, b: string) => typeof a === "string" && a.toLowerCase() === b.toLowerCase();

function entriesIn(raw: string | undefined, marker: string, key: string): Record<string, unknown>[] {
  try {
    const file = JSON.parse(raw ?? "null") as Record<string, unknown> | null;
    const entries = file?.brigade === marker ? file[key] : undefined;
    return Array.isArray(entries) ? entries.filter((entry): entry is Record<string, unknown> => typeof entry === "object" && entry !== null && !Array.isArray(entry)) : [];
  } catch {
    return [];
  }
}

export const readRefusals = (raw: string | undefined): WantedRefusal[] =>
  entriesIn(raw, "wanted-refusals", "refusals").flatMap(({ repo, reason }) => (typeof repo === "string" && typeof reason === "string" && reason.trim() !== "" ? [{ repo, reason: reason.slice(0, MAX_REASON) }] : []));

export function rewriteWanted(raw: string | undefined, repo: string, asked: Wanted | null): string | null {
  const before = entriesIn(raw, "wanted", "projects");
  const kept = before.filter((entry) => !sameRepo(entry.repo, repo));
  const after = asked === null ? kept : [...kept, asked];
  return kept.length === before.length && asked === null ? null : `${JSON.stringify({ brigade: "wanted", projects: after }, null, 2)}\n`;
}
