import { join } from "node:path";
import type { Locale } from "./box.ts";
import { PRINCIPAL } from "./workstation/role.ts";

export const TOKEN_ROLES = ["cook", "pass", "manager", "supervisor", "closer"] as const;
export type TokenRole = (typeof TOKEN_ROLES)[number];
export type PeriodOfTokens = { roles: Record<TokenRole, number>; total: number; work: { merged: number; sentBack: number; reworked: number } };
export type TokensOfProject = { day: PeriodOfTokens; week: PeriodOfTokens } | { sans: string };
export type RunOfCommand = (node: string, args: string[], env: Record<string, string | undefined>) => Promise<{ code: number | null; output: string; errors: string }>;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function periodOf(read: unknown): PeriodOfTokens | undefined {
  if (!isObject(read) || !isObject(read.roles) || !isObject(read.work) || !isCount(read.total)) return undefined;
  const { roles, work } = read;
  if (!TOKEN_ROLES.every((role) => isCount(roles[role])) || !isCount(work.merged) || !isCount(work.sentBack) || !isCount(work.reworked)) return undefined;
  return { roles: Object.fromEntries(TOKEN_ROLES.map((role) => [role, roles[role]])) as Record<TokenRole, number>, total: read.total, work: { merged: work.merged, sentBack: work.sentBack, reworked: work.reworked } };
}

export function tokensOfCommandOutput(output: string): TokensOfProject {
  let read: unknown;
  try {
    read = JSON.parse(output);
  } catch {
    return { sans: "the tokens command printed something that is not JSON" };
  }
  const day = isObject(read) ? periodOf(read.day) : undefined;
  const week = isObject(read) ? periodOf(read.week) : undefined;
  return day === undefined || week === undefined ? { sans: "the tokens command printed a reading the app does not know" } : { day, week };
}

export async function readTheTokensOfProject({ locale, project, run }: { locale: Locale | undefined; project: string; run: RunOfCommand }): Promise<TokensOfProject> {
  if (locale === undefined) return { sans: "this computer does not cook the project, so it has no tokens to read here" };
  const { code, output, errors } = await run(locale.node, [join(locale.runtime, PRINCIPAL), "tokens", project], { ...locale.env, BRIGADE_STATION_DIR: locale.racine });
  if (code !== 0) return { sans: `the tokens command failed${code === null ? "" : ` (exit ${code})`}${errors.trim() === "" ? "" : `: ${errors.trim().slice(-300)}`}` };
  return tokensOfCommandOutput(output);
}
