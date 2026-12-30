import { gestures, ghCli } from "../code-host/index.ts";
import { watchSettings } from "../design/index.ts";
import { GITHUB, gitCli, projectsOfTheKitchen } from "../shared/index.ts";
import { ledgerOf, splitTokens } from "../tokens/index.ts";
import { periodTokens } from "./period-tokens.ts";

function splitsByTicket(station: string, project: string): Record<number, ReturnType<typeof splitTokens>> {
  const records = ledgerOf(station, project);
  const tickets = new Set(records.flatMap(({ issue }) => (issue === null ? [] : [issue])));
  return Object.fromEntries([...tickets].map((ticket) => [ticket, splitTokens(records.filter(({ issue }) => issue === ticket))]));
}

function totalOfProject(station: string, project: string) {
  const records = ledgerOf(station, project);
  const firstRunAt = records.length === 0 ? null : new Date(Math.min(...records.map(({ at }) => at))).toISOString();
  return { ...splitTokens(records), firstRunAt };
}

export async function tokensCommand(station: string, [project, flag]: string[]): Promise<number> {
  if (project !== undefined && flag === "--total") {
    process.stdout.write(`${JSON.stringify(totalOfProject(station, project))}\n`);
    return 0;
  }
  if (project !== undefined && flag === "--by-ticket") {
    process.stdout.write(`${JSON.stringify(splitsByTicket(station, project))}\n`);
    return 0;
  }
  const found = projectsOfTheKitchen(station).find((one) => one.name === project);
  if (found === undefined) return 2;
  const watched = watchSettings(gitCli(process.env, found.clone), found.clone, found.base, () => {});
  await watched.read();
  const host = gestures(ghCli(process.env.BRIGADE_GH_BIN || "gh", process.env), found.repo, () => watched.settings()?.providers ?? GITHUB, undefined, undefined, found.ticketsRepo);
  process.stdout.write(`${await periodTokens(station, found.name, found.base, host, new Date())}\n`);
  return 0;
}
