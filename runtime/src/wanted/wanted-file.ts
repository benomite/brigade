import { attempt, CODE_HOSTS } from "../shared/index.ts";

export const WANTED_FILE = "brigade-wanted.json";
export const WANTED_REFUSALS_FILE = "brigade-wanted-refusals.json";
export type WantedProject = { name: string; repo: string; host: (typeof CODE_HOSTS)[number]; tickets?: string; requestedAt: string };
export type WantedRefusal = { repo: string; reason: string };

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;
const PATH = /^\w[\w.-]*(\/\w[\w.-]*)+$/;
const MAX_REASON = 300;

const isRepoPath = (value: unknown): value is string => typeof value === "string" && value.length <= 255 && PATH.test(value) && !/\.\.|\.git(\/|$)/.test(value);
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export function parseWanted(text: string | undefined): WantedProject[] {
  const file = attempt(() => JSON.parse(text ?? "null") as { brigade?: unknown; projects?: unknown } | null, null);
  if (file?.brigade !== "wanted" || !Array.isArray(file.projects)) return [];
  return (file.projects as (Partial<Record<keyof WantedProject, unknown>> | null)[]).flatMap((raw) => {
    const { name, repo, host, tickets, requestedAt } = raw ?? {};
    if (typeof name !== "string" || !NAME.test(name) || !isRepoPath(repo) || !CODE_HOSTS.some((one) => one === host)) return [];
    if (typeof requestedAt !== "string" || Number.isNaN(Date.parse(requestedAt)) || (tickets !== undefined && !isRepoPath(tickets))) return [];
    return [{ name, repo, host: host as WantedProject["host"], ...(tickets === undefined ? {} : { tickets }), requestedAt }];
  });
}

export const refusalsDocument = (refusals: readonly WantedRefusal[]) => ({ brigade: "wanted-refusals", refusals: refusals.map(({ repo, reason }) => ({ repo, reason: reason.slice(0, MAX_REASON) })) });
