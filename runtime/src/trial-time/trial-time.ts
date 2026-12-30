import { gitCli, productDocPath, projectsOfTheKitchen, type Git } from "../shared/index.ts";
import { proofChecked } from "../epics/index.ts";
import { tokenSplits } from "../tokens/index.ts";

const MS_PER_HOUR = 3_600_000;

async function checkedAtOf(git: Git, clone: string, base: string): Promise<string | null> {
  const read = (args: string[]) => git(clone, args).catch(() => "");
  const path = productDocPath(await read(["show", `origin/${base}:CLAUDE.md`]));
  if (!path) return null;
  const commits = (await read(["log", "--format=%H %cI", `origin/${base}`, "--", path])).trim().split("\n").filter(Boolean).map((line) => line.split(" ") as [string, string]);
  let checkedAt: string | null = null;
  for (const [commit, date] of commits) {
    if (!proofChecked(await read(["show", `${commit}:${path}`]))) break;
    checkedAt = new Date(date).toISOString();
  }
  return checkedAt;
}

export async function trialOfProject(station: string, project: string) {
  const spent = tokenSplits.ofProject(station, project);
  const found = projectsOfTheKitchen(station).find((one) => one.name === project);
  const checkedAt = found === undefined ? null : await checkedAtOf(gitCli(process.env, found.clone), found.clone, found.base);
  const hours = spent.firstRunAt === null || checkedAt === null ? null : Math.round((Date.parse(checkedAt) - Date.parse(spent.firstRunAt)) / (MS_PER_HOUR / 100)) / 100;
  return { ...spent, checkedAt, hours };
}
