import { gestures, ghCli } from "../code-host/index.ts";
import { watchSettings } from "../design/index.ts";
import { GITHUB, gitCli, projectsOfTheKitchen } from "../shared/index.ts";
import { ledgerOf, splitTokens } from "../tokens/index.ts";
import { periodTokens } from "./period-tokens.ts";

const BY_TICKET = "--by-ticket";

function splitsByTicket(station: string, project: string): Record<number, ReturnType<typeof splitTokens>> {
  const records = ledgerOf(station, project);
  const tickets = new Set(records.flatMap(({ issue }) => (issue === null ? [] : [issue])));
  return Object.fromEntries([...tickets].map((ticket) => [ticket, splitTokens(records.filter(({ issue }) => issue === ticket))]));
}

export async function tokensCommand(station: string, [project, flag]: string[]): Promise<number> {
  if (project !== undefined && flag === BY_TICKET) {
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
