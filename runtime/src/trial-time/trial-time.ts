import { gitCli, productDocPath, projectsOfTheKitchen, type Git } from "../shared/index.ts";
import { tokenSplits } from "../tokens/index.ts";

const CHECKED = "[x] runs end to end";
const MS_PER_HOUR = 3_600_000;

async function checkedAtOf(git: Git, clone: string, base: string): Promise<string | null> {
  const read = (args: string[]) => git(clone, args).catch(() => "");
  const path = productDocPath(await read(["show", `origin/${base}:CLAUDE.md`]));
  if (!path) return null;
  const [commit, date] = (await read(["log", "-1", "--format=%H %cI", `-S${CHECKED}`, `origin/${base}`, "--", path])).trim().split(" ");
  return commit && date && (await read(["show", `${commit}:${path}`])).includes(CHECKED) ? new Date(date).toISOString() : null;
}

export async function trialOfProject(station: string, project: string) {
  const spent = tokenSplits.ofProject(station, project);
  const found = projectsOfTheKitchen(station).find((one) => one.name === project);
  const checkedAt = found === undefined ? null : await checkedAtOf(gitCli(process.env, found.clone), found.clone, found.base);
  const hours = spent.firstRunAt === null || checkedAt === null ? null : Math.round((Date.parse(checkedAt) - Date.parse(spent.firstRunAt)) / (MS_PER_HOUR / 100)) / 100;
  return { ...spent, checkedAt, hours };
}
