import { gestures, ghCli } from "../code-host/index.ts";
import { watchSettings } from "../design/index.ts";
import { GITHUB, gitCli, projectsOfTheKitchen } from "../shared/index.ts";
import { ledgerOf, splitTokens } from "../tokens/index.ts";
import { periodTokens } from "./period-tokens.ts";

export async function tokensCommand(station: string, [project, ticket]: string[]): Promise<number> {
  if (project !== undefined && ticket !== undefined) {
    process.stdout.write(`${JSON.stringify({ ticket: Number(ticket), ...splitTokens(ledgerOf(station, project).filter((record) => record.issue === Number(ticket))) })}\n`);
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
