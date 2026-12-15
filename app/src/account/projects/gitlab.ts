// The gitlab.com projects of the chef, read by the `glab` of this computer: those « Add a project » offers when GitLab is the service
// picked — each with its default branch, offered as the integration branch — and one project read by its path, for a link pasted.
// The counterpart of github.ts; nothing here runs unless the chef picks GitLab.
import { execFile, type ExecFileException } from "node:child_process";
import type { RepositoryOfChef } from "./github.ts";
import { isGitLabProject } from "../../projects/services.js";
export type SettingsOfGitLab = { glab: string; delaiMs: number };
const BY_PAGE = 100;
const PAGES_MAX = 10;

function failure(settings: SettingsOfGitLab, error: ExecFileException, errors: string): string {
  if (error.code === "ENOENT") return `\`${settings.glab}\` is not on this computer: the app reads your projects with your own \`glab\``;
  if (error.killed === true) return `GitLab gave no answer within ${Math.round(settings.delaiMs / 1000)} s`;
  return errors.trim().split("\n").at(-1) || error.message;
}

function callGlab(settings: SettingsOfGitLab, path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(settings.glab, ["api", "--hostname", "gitlab.com", path], { windowsHide: true, timeout: settings.delaiMs, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1" } }, (error, output, errors) =>
      error === null ? resolve(output) : reject(new Error(failure(settings, error, errors))),
    );
  });
}

type Raw = { path_with_namespace?: unknown; default_branch?: unknown; archived?: unknown };
const projectOf = ({ path_with_namespace, default_branch }: Raw): RepositoryOfChef | undefined =>
  typeof path_with_namespace === "string" && isGitLabProject(path_with_namespace) ? { depot: path_with_namespace, base: typeof default_branch === "string" ? default_branch : "main" } : undefined;

// The projects this account is a member of, the most recently active first; no archived one.
export function projectsOfChefOnGitLab(settings: SettingsOfGitLab): () => Promise<RepositoryOfChef[]> {
  return async () => {
    const projects: RepositoryOfChef[] = [];
    for (let page = 1; page <= PAGES_MAX; page++) {
      const readOnes = JSON.parse(await callGlab(settings, `projects?membership=true&archived=false&simple=true&order_by=last_activity_at&per_page=${BY_PAGE}&page=${page}`)) as Raw[];
      if (!Array.isArray(readOnes)) throw new Error("the list of your projects is not what GitLab returns");
      for (const one of readOnes) {
        const project = one.archived === true ? undefined : projectOf(one);
        if (project !== undefined) projects.push(project);
      }
      if (readOnes.length < BY_PAGE) break;
    }
    return projects;
  };
}

// One project read by its path, `group/project` — its own, a group's, or a public one: its default branch, or the refusal in a sentence.
export function readOneProjectOnGitLab(settings: SettingsOfGitLab): (path: unknown) => Promise<RepositoryOfChef | { refus: string }> {
  return async (path) => {
    if (typeof path !== "string" || !isGitLabProject(path)) return { refus: "that is not a project path: group/project" };
    try {
      const project = projectOf(JSON.parse(await callGlab(settings, `projects/${encodeURIComponent(path)}`)) as Raw);
      return project ?? { refus: `${path} is not a project GitLab knows` };
    } catch (error) {
      const said = error instanceof Error ? error.message : String(error);
      return { refus: /404|Not Found/i.test(said) ? `${path} was not found on GitLab, or it is private` : `${path} could not be read on GitLab — ${said}` };
    }
  };
}
