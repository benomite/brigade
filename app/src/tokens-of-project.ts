import { execFile } from "node:child_process";
import { join } from "node:path";
import type { Locale } from "./box.ts";
import type { ReadTokensOfProject } from "./board/tokens-by-role.ts";
import { PRINCIPAL } from "./workstation/role.ts";
import { TOKEN_ROLES, type PeriodOfTokens, type TokenRole } from "../../runtime/src/shared/tokens-by-role.ts";

export type TokensOfProject = { day: PeriodOfTokens; week: PeriodOfTokens } | { sans: string };
export type RunOfCommand = (node: string, args: string[], env: Record<string, string | undefined>) => Promise<{ code: number | null; output: string; errors: string }>;

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function periodOf(read: unknown): PeriodOfTokens | undefined {
  if (!isObject(read) || !isObject(read.roles) || !isObject(read.noTicket) || !isObject(read.work) || !isCount(read.total)) return undefined;
  const { roles, noTicket, work } = read;
  if (!TOKEN_ROLES.every((role) => isCount(roles[role]) && isCount(noTicket[role])) || !isCount(work.merged) || !isCount(work.sentBack) || !isCount(work.reworked)) return undefined;
  const byRole = (counts: Record<string, unknown>) => Object.fromEntries(TOKEN_ROLES.map((role) => [role, counts[role]])) as Record<TokenRole, number>;
  return { roles: byRole(roles), noTicket: byRole(noTicket), total: read.total, work: { merged: work.merged, sentBack: work.sentBack, reworked: work.reworked } };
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

export const runTheTokensCommand: RunOfCommand = (node, args, env) =>
  new Promise((resolve) =>
    execFile(node, args, { env, timeout: 60_000, maxBuffer: 1024 * 1024, windowsHide: true }, (error, output, errors) =>
      resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : null, output, errors }),
    ),
  );

const runTheTokensOf = (locale: Locale, project: string, extra: string[], run: RunOfCommand) =>
  run(locale.node, [join(locale.runtime, PRINCIPAL), "tokens", project, ...extra], { ...locale.env, BRIGADE_STATION_DIR: locale.racine });

export const readTheTokensByTicket = ({ locale, project, run }: { locale: Locale; project: string; run: RunOfCommand }): ReadTokensOfProject => async () => {
  const { code, output } = await runTheTokensOf(locale, project, ["--by-ticket"], run);
  return code === 0 ? output : undefined;
};

export async function readTheTokensOfProject({ locale, project, run }: { locale: Locale | undefined; project: string; run: RunOfCommand }): Promise<TokensOfProject> {
  if (locale === undefined) return { sans: "this computer does not cook the project, so it has no tokens to read here" };
  const { code, output, errors } = await runTheTokensOf(locale, project, [], run);
  if (code !== 0) return { sans: `the tokens command failed${code === null ? "" : ` (exit ${code})`}${errors.trim() === "" ? "" : `: ${errors.trim().slice(-300)}`}` };
  return tokensOfCommandOutput(output);
}
