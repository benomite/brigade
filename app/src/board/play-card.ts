import type { BoardRead } from "./read.ts";
import { textOf, type ReadFile } from "./direction-card.ts";
import { stepOfBinding } from "../play.ts";

export type PlayCard = { commit: string; merged: string[]; neverPlayed: boolean };
type Delivery = Record<string, unknown>;

export function titlesMergedSince(deliveries: Delivery[], base: string, sinceMs: number): string[] {
  return deliveries
    .filter((delivery) => (delivery.base as { ref?: unknown } | undefined)?.ref === base && typeof delivery.merged_at === "string" && Date.parse(delivery.merged_at) > sinceMs && typeof delivery.title === "string")
    .sort((older, newer) => Date.parse(older.merged_at as string) - Date.parse(newer.merged_at as string))
    .map((delivery) => delivery.title as string);
}

export type PlayCardSources = {
  base: string;
  lire: ReadFile;
  head: () => Promise<{ status: number; data: unknown }>;
  lastLaunched: () => string | null;
  mergedSince: (lastLaunched: string, head: string) => Promise<string[]>;
};

export async function readPlayCard({ base, lire, head, lastLaunched, mergedSince }: PlayCardSources): Promise<PlayCard | null> {
  const answer = await head();
  const commit = answer.status === 200 ? ((answer.data as { object?: { sha?: unknown } } | null)?.object?.sha ?? null) : null;
  if (typeof commit !== "string" || commit === "") return null;
  const last = lastLaunched();
  if (last === commit) return null;
  const claudeMd = await textOf(lire, "CLAUDE.md");
  if (claudeMd === null || stepOfBinding(claudeMd, "Play") === null) return null;
  return { commit, merged: last === null ? [] : await mergedSince(last, commit), neverPlayed: last === null };
}

export async function withThePlayCard(readOne: BoardRead, sources: PlayCardSources): Promise<BoardRead> {
  const card = await readPlayCard(sources);
  return card === null ? readOne : { ...readOne, faits: { ...readOne.faits, carteJouer: card } };
}

export const messageOfPlayAnswer = (commit: string, answer: string): string =>
  `I played the current build (${commit.slice(0, 7)}). My answer: ${answer.replace(/[\s\x00-\x1f\x7f]+/g, " ").trim()}`;
