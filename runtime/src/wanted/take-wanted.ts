import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { cloneUrlOf } from "../code-host/index.ts";
import { execFile, gitLimits, projectsFile, projectsOfTheKitchen, readJson, readText, strict, writeState, writeWhole, type KitchenProject } from "../shared/index.ts";
import { parseWanted, refusalsDocument, sameRepo, WANTED_REFUSALS_FILE, type WantedProject, type WantedRefusal } from "./wanted-file.ts";

const RETRY_MS = 5 * 60_000;
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,199}$/;
type Options = { root: string; env: NodeJS.ProcessEnv; request: () => Promise<string | undefined>; say: (line: string) => void; now?: () => number };
type Refused = WantedRefusal & { requestedAt: string; at: number };

const keyOf = ({ repo, requestedAt }: WantedProject) => `${repo.toLowerCase()} ${requestedAt}`;
const withoutGit = (url: string) => url.trim().replace(/\.git$/, "");

export function wantedProjects(options: Options) {
  const now = options.now ?? Date.now;
  const takenFile = join(options.root, "kitchen", "wanted-taken.json");
  let refusals: Refused[] = [];
  let running: Promise<void> | null = null;
  let unread = "";
  const git = (cwd: string, args: string[]) =>
    new Promise<string>((resolve, reject) =>
      execFile("git", ["-C", cwd, ...args], { env: strict(options.env), timeout: gitLimits(options.env).network, encoding: "utf8" }, (error, stdout, stderr) =>
        error ? reject(new Error(String(stderr).trim().split("\n").at(-1) || error.message)) : resolve(String(stdout)),
      ),
    );

  async function cloneOf(project: WantedProject): Promise<string | { refused: string }> {
    const folder = join(options.root, project.name), clone = join(folder, "depot"), url = cloneUrlOf(project.host, project.repo);
    if (existsSync(clone)) {
      const origin = await git(clone, ["config", "--get", "remote.origin.url"]).catch(() => "");
      return sameRepo(withoutGit(origin), withoutGit(url)) ? clone : { refused: `${clone} already holds something else than ${project.repo}: move it away, then choose this station again` };
    }
    const aside = join(folder, "depot.taking");
    if (existsSync(folder) && readdirSync(folder).some((entry) => entry !== "depot.taking")) return { refused: `${folder} already holds something else than ${project.repo}: choose this station again under another name` };
    rmSync(aside, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    try {
      await git(folder, ["clone", "--quiet", url, aside]);
    } catch (error) {
      rmSync(aside, { recursive: true, force: true });
      return { refused: `it cannot read ${project.repo}: ${(error as Error).message}` };
    }
    renameSync(aside, clone);
    return clone;
  }

  async function take(project: WantedProject, served: readonly KitchenProject[]): Promise<string | null> {
    const other = served.find(({ name }) => name === project.name);
    if (other !== undefined) return `this station already cooks another project called ${project.name} (${other.repo})`;
    const clone = await cloneOf(project);
    if (typeof clone !== "string") return clone.refused;
    const base = (await git(clone, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).catch(() => "")).trim().replace(/^origin\//, "");
    if (!BRANCH.test(base)) return `${project.repo} has no default branch to cook on: push one, then choose this station again`;
    const file = projectsFile(options.root);
    mkdirSync(dirname(file), { recursive: true });
    const text = readText(file);
    writeWhole(file, `${text}${text === "" || text.endsWith("\n") ? "" : "\n"}${project.name} ${project.repo} ${base}${project.tickets === undefined ? "" : ` TICKETS=${project.tickets}`}\n`);
    return null;
  }

  async function takeAll(): Promise<void> {
    let text: string | undefined;
    try {
      text = await options.request();
    } catch (error) {
      if (unread !== (error as Error).message) options.say(`station: the projects the app asks of it could not be read — ${(error as Error).message}`);
      unread = (error as Error).message;
      return;
    }
    unread = "";
    const taken = new Set(readJson<string[]>(takenFile, []));
    const kept: Refused[] = [];
    for (const project of parseWanted(text)) {
      const served = projectsOfTheKitchen(options.root);
      if (served.some(({ repo }) => sameRepo(repo, project.repo)) || taken.has(keyOf(project))) continue;
      const before = refusals.find(({ repo, requestedAt }) => sameRepo(repo, project.repo) && requestedAt === project.requestedAt);
      if (before !== undefined && now() - before.at < RETRY_MS) {
        kept.push(before);
        continue;
      }
      const reason = await take(project, served).catch((error: Error) => error.message);
      if (reason === null) {
        writeState(takenFile, [...taken.add(keyOf(project))]);
        options.say(`station: it cooks ${project.name} (${project.repo}) now, as the app asked`);
        continue;
      }
      if (before?.reason !== reason) options.say(`station: it does not cook ${project.name} (${project.repo}) — ${reason}`);
      kept.push({ repo: project.repo, reason, requestedAt: project.requestedAt, at: now() });
    }
    refusals = kept;
  }

  return {
    take: (): Promise<void> => (running ??= takeAll().finally(() => (running = null))),
    documents: () => ({ [WANTED_REFUSALS_FILE]: refusalsDocument(refusals) }),
  };
}
