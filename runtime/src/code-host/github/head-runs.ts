// What GitHub Actions did with the base branch's latest commit. The completed-runs reading alone cannot see a push that
// never ran (Actions disabled, minutes used up, a broken workflow file): an older run then looks like main's verdict.
import type { Gh } from "../../kitchen/github.ts";

type Run = { id?: number; workflow_id?: number; name: string; event: string; status: string; conclusion: string | null; created_at?: string; updated_at?: string; head_sha?: string };

// The workflows whose file is still on the base branch, each with whether a push to the base triggers it. A file gone
// from the base is left out; a workflow list that cannot be read gives null. A push trigger with `paths` / `paths-ignore`
// runs only for a commit that touches matching files.
type WorkflowEntry = readonly [number, { name: string; push: boolean; events?: string[]; byName?: boolean; paths?: string[] | null; pathsIgnore?: string[] | null }];
export type Workflows = Map<number, WorkflowEntry[1]>;

// The workflow files of the base branch as the station's own checkout has them (`origin/<base>`, through git): the last resort
// when the API cannot list or return them (#6083).
export type LocalFiles = { list: () => Promise<string[]>; read: (path: string) => Promise<string> };

// The entry of a workflow for a run: by id, or by name for a workflow known only from its file (negative id).
export const workflowOf = (workflows: Workflows, run: { workflow_id: number; name: string }) =>
  workflows.get(run.workflow_id) ?? [...workflows.values()].find((one) => one.byName && one.name === run.name);

export async function baseWorkflows(gh: Gh, repo: string, base: string, local?: LocalFiles): Promise<Workflows | null> {
  const viaActions = await gh(["api", `repos/${repo}/actions/workflows?per_page=100`]).then((raw) => (JSON.parse(raw) as { workflows: Array<{ id: number; name: string; path: string; state: string }> }).workflows, () => null);
  // The Actions list unreadable (#6080): the files of the base branch's workflow directory say the same thing.
  const viaApi = (viaActions?.length ? viaActions : null) ?? await gh(["api", `repos/${repo}/contents/.github/workflows?ref=${base}`]).then((raw) => {
    const dir = JSON.parse(raw) as unknown;
    const files = Array.isArray(dir) ? (dir as Array<{ name?: string; path: string; type?: string }>).filter((one) => typeof one.name === "string") : [];
    if (files.length === 0) return null;
    return (files as Array<{ name: string; path: string; type?: string }>).filter((one) => one.type !== "dir" && /\.ya?ml$/.test(one.name)).map((one, at) => ({ id: -1 - at, name: one.name, path: one.path, state: "active" }));
  }, () => null);
  const fromGit = async () => {
    const files = (await local!.list().catch(() => [])).filter((path) => /\.ya?ml$/.test(path));
    return files.length === 0 ? null : files.map((path, at) => ({ id: -1 - at, name: path.split("/").at(-1)!, path, state: "active" }));
  };
  const listed = viaApi ?? (local ? await fromGit() : null);
  if (!listed) return null;
  const found = await Promise.all(listed.filter((one) => one.state !== "deleted").map(async (one) => {
    const text = await gh(["api", `repos/${repo}/contents/${one.path}?ref=${base}`]).then((raw) => Buffer.from((JSON.parse(raw) as { content?: string }).content ?? "", "base64").toString("utf8"), async (error: Error) => {
      if (/404|not found/i.test(error.message) && !local) return null;
      // The API cannot return the file: the checkout's own copy of the base branch, if it has one.
      const own = local ? await local.read(one.path).catch(() => undefined) : undefined;
      return own ?? (/404|not found/i.test(error.message) ? null : undefined);
    });
    if (text === null) return null;
    // Only the parsed `on:` decides: an old push run (a trigger since removed, a `workflow_call`) proves nothing. A file that
    // could not be read (undefined, #5547) or that GitHub does not inline (over 1 MB) proves nothing either: no push run is claimed missing.
    // A workflow listed from its file (id < 0) is named by its `name:`, as GitHub names its runs.
    const name = one.id < 0 ? /^name:\s*["']?([^"'\r\n#]+?)["']?\s*(#.*)?$/m.exec(text ?? "")?.[1] ?? one.name : one.name;
    if (text === undefined || !/^\uFEFF?\s*["']?on["']?\s*:/m.test(text)) return [one.id, { name, push: false, ...(one.id < 0 ? { byName: true } : {}) }] as WorkflowEntry;
    return [one.id, { name, push: pushesTo(text, base), events: eventsOf(text), ...(one.id < 0 ? { byName: true } : {}), ...pushPaths(text) }] as WorkflowEntry;
  }));
  // No workflow found is no answer (#6090): an empty list must not read as "no workflow expects a push" nor as "a push run is missing".
  return found.some((one) => one !== null) ? new Map(found.filter((one) => one !== null)) : null;
}

// The events named by the `on:` of a workflow file (`pull_request`, `push`, ...).
export function eventsOf(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.replace(/(^|\s+)#.*$/, "").trimEnd());
  const at = lines.findIndex((line) => /^["']?on["']?\s*:/.test(line));
  if (at < 0) return [];
  const inline = lines[at]!.replace(/^["']?on["']?\s*:/, "").trim();
  if (inline) return [...inline.matchAll(/[a-z_]+/g)].map((one) => one[0]);
  const block = lines.slice(at + 1).filter((line, i, all) => line.trim() && all.slice(0, i).every((before) => !before.trim() || /^\s/.test(before)) && /^\s/.test(line));
  const top = block[0] === undefined ? 0 : block[0].length - block[0].trimStart().length;
  return block.filter((line) => line.length - line.trimStart().length === top).map((line) => /^\s*(?:-\s*)?([a-z_]+)/.exec(line)?.[1]).filter((one): one is string => !!one);
}

// Whether the `on:` of a workflow file runs it on a push to `base`. Unsure reads as yes: only a clear "no" is reported.
export const pushesTo = (text: string, base: string): boolean => pushFilters(text, base).push;

// The `paths` and `paths-ignore` of the push trigger, null when it has none (or the file cannot be read as one).
export function pushPaths(text: string): { paths: string[] | null; pathsIgnore: string[] | null } {
  const { paths, pathsIgnore } = pushFilters(text, "");
  return { paths, pathsIgnore };
}

function pushFilters(text: string, base: string): { push: boolean; paths: string[] | null; pathsIgnore: string[] | null } {
  const none = { paths: null, pathsIgnore: null };
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.replace(/(^|\s+)#.*$/, "").trimEnd());
  const at = lines.findIndex((line) => /^["']?on["']?\s*:/.test(line));
  if (at < 0) return { push: true, ...none };
  const inline = lines[at]!.replace(/^["']?on["']?\s*:/, "").trim();
  if (inline) return { push: /\bpush\b/.test(inline), ...none };
  const block: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !/^\s/.test(line)) break;
    if (line.trim()) block.push(line);
  }
  const indent = (line: string) => line.length - line.trimStart().length;
  const top = block[0] === undefined ? 0 : indent(block[0]);
  const start = block.findIndex((line) => indent(line) === top && /^\s*(-\s*)?push\b/.test(line));
  if (start < 0) return { push: block.length === 0, ...none };
  const after = block.slice(start + 1);
  const end = after.findIndex((line) => indent(line) <= top);
  const body = [block[start]!.replace(/^\s*(-\s*)?push\s*:?/, ""), ...(end < 0 ? after : after.slice(0, end))].join("\n");
  const names = (key: string) => {
    const hit = new RegExp(`(?:^|[\\s{,])${key}\\s*:\\s*(\\[[^\\]]*\\]|(?:\\s*-\\s*[^\\s]+)+|[^\\s]+)`).exec(body);
    return hit ? [...hit[1]!.matchAll(/[^\s,[\]'"]+/g)].map((one) => one[0]).filter((one) => one !== "-") : null;
  };
  const matches = (list: string[]) => list.some((one) => one === base || one.includes("*"));
  const filters = { paths: names("paths"), pathsIgnore: names("paths-ignore") };
  const only = names("branches");
  if (only) return { push: matches(only), ...filters };
  const ignored = names("branches-ignore");
  if (ignored) return { push: !ignored.includes(base), ...filters };
  return { push: !names("tags"), ...filters };
}

function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*" && glob[i + 1] === "*") { i++; if (glob[i + 1] === "/") { i++; out += "(?:.*/)?"; } else out += ".*"; } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}
const globMatches = (globs: string[], file: string) => globs.some((glob) => globToRegExp(glob).test(file));

// Whether a push touching `files` runs a workflow with these filters; no files known (null) reads as yes.
export function pathsTrigger(filters: { paths?: string[] | null; pathsIgnore?: string[] | null }, files: string[] | null): boolean {
  if (!files) return true;
  const { paths, pathsIgnore } = filters;
  if (paths) {
    const positive = paths.filter((one) => !one.startsWith("!"));
    const negative = paths.filter((one) => one.startsWith("!")).map((one) => one.slice(1));
    return files.some((file) => (positive.length === 0 || globMatches(positive, file)) && !globMatches(negative, file));
  }
  return pathsIgnore ? files.some((file) => !globMatches(pathsIgnore, file)) : true;
}

// The files a commit changes; null when unknown (read failed, or GitHub's 300-file cap cut the list).
const changedFiles = (gh: Gh, repo: string, sha: string): Promise<string[] | null> =>
  gh(["api", `repos/${repo}/commits/${sha}`]).then((raw) => {
    const files = (JSON.parse(raw) as { files?: Array<{ filename: string; previous_filename?: string }> }).files;
    return Array.isArray(files) && files.length < 300 ? files.flatMap((one) => [one.filename, ...(one.previous_filename ? [one.previous_filename] : [])]) : null;
  }, () => null);

export type BranchRun = { id?: number; workflow_id: number; name: string; event: string; conclusion: string; created_at?: string; updated_at: string; head_sha?: string };

// The base branch's last commit and its runs, as GitHub has them now (a read that fails says why).
export type Head = { commit: { sha?: string; commit: { committer: { date: string } } } | undefined | string; runs: Run[] | string };

export async function readHead(gh: Gh, repo: string, base: string): Promise<Head> {
  const fail = (error: Error) => `could not be read: ${error.message.slice(0, 200)}`;
  const commit = await gh(["api", `repos/${repo}/commits?sha=${base}&per_page=1`]).then((raw) => (JSON.parse(raw) as Array<{ sha?: string; commit: { committer: { date: string } } }>)[0], fail);
  if (typeof commit === "string" || !commit?.sha) return { commit, runs: [] };
  const runs = await gh(["api", `repos/${repo}/actions/runs?head_sha=${commit.sha}&per_page=50`]).then((raw) => (JSON.parse(raw) as { workflow_runs: Run[] }).workflow_runs, fail);
  return { commit, runs };
}

export async function latestCommitRuns(gh: Gh, repo: string, base: string, workflows: Workflows | null = null, latest: BranchRun[] = [], head?: Head): Promise<string> {
  const { commit, runs } = head ?? await readHead(gh, repo, base);
  if (typeof commit === "string") return commit;
  const date = commit?.commit.committer.date ?? "inconnue";
  if (!commit?.sha) return `dernière fusion : ${date}`;
  const sha = commit.sha.slice(0, 8);
  // Only the workflows whose push trigger matches the commit's changed files are expected to have run.
  const all = workflows ? [...workflows.values()] : [];
  const files = all.some((one) => one.push && (one.paths || one.pathsIgnore)) ? await changedFiles(gh, repo, commit.sha) : null;
  const expected = all.filter((one) => one.push && pathsTrigger(one, files));
  const shown = typeof runs === "string" ? runs
    : runs.length === 0 && all.length > 0 && all.every((one) => !one.push) ? `no workflow is triggered by a push to ${base} (${all.map((one) => `${one.name}${one.events?.length ? ` [${one.events.join(", ")}]` : ""}`).join(", ")} run on other events): no run is expected for this commit, and Actions is not at fault; the PR's CI result is the verdict`
    : runs.length === 0 && all.length > 0 && expected.length === 0 ? `no run is expected for this commit: ${all.filter((one) => one.push).map((one) => one.name).join(", ")} declare a push to ${base} only for changes to certain paths, and this commit touches none of them; Actions is not at fault`
    : runs.length === 0 && !workflows ? `no run exists for this commit; the workflow files could not be read, so a push run is not known to be expected: nothing is claimed missing`
    : runs.length === 0 ? `expected push run missing (${expected.map((one) => one.name).join(", ")} declare a push to ${base}): NO run exists for it: GitHub Actions did not run on this commit; the runs above are older and say nothing about it\n${await whyNone(gh, repo, base)}`
    : runs.map((run) => `${run.name} [${run.event}] : ${run.conclusion ?? `${run.status}, not finished`}`).join("; ");
  // Runs exist but a push workflow has none of event push on this commit (only a schedule ran, say): its push run is missing.
  const absent = typeof runs === "string" || !workflows ? [] : expected.filter((one) => !runs.some((run) => run.name === one.name && run.event === "push")).map((one) => one.name);
  const missing = absent.length > 0 && typeof runs !== "string" && runs.length > 0
    ? `\nexpected push run missing (${absent.join(", ")} declare a push to ${base}, no push run on this commit): GitHub Actions did not run ${absent.join(", ")} for it\n${await whyNone(gh, repo, base)}` : "";
  // A workflow's newest push run that belongs to an older commit is not main's current verdict, whatever the parsing says.
  const stale = typeof runs === "string" ? [] : latest.filter((run) => run.event === "push" && run.head_sha && run.head_sha !== commit.sha && !runs.some((one) => one.name === run.name && one.event === "push") && (!workflows || workflowOf(workflows, run)?.push))
    .map((run) => `\n${run.name}: its newest push run on ${base} is for ${run.head_sha!.slice(0, 8)} (${run.updated_at}), not for the last commit ${sha}: it says nothing about this commit`);
  return `dernière fusion : ${date}\nrun(s) du dernier commit ${sha} : ${shown}${missing}${stale.join("")}${workflows ? "" : "\nthe workflow files could not be read: whether a push run is expected for this commit is unknown"}`;
}

// Why a commit has no run, from the API: Actions off, a workflow disabled, the newest push run on the branch.
async function whyNone(gh: Gh, repo: string, base: string): Promise<string> {
  const read = <T>(path: string, show: (data: T) => string) => gh(["api", path]).then((raw) => show(JSON.parse(raw) as T), (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  const lines = await Promise.all([
    read(`repos/${repo}/actions/permissions`, (data: { enabled?: boolean }) => `Actions ${data.enabled === false ? "DISABLED for the repository" : "enabled for the repository"}`),
    read(`repos/${repo}/actions/workflows`, (data: { workflows: Array<{ name: string; state: string }> }) => `workflows: ${data.workflows.map((one) => `${one.name} ${one.state}`).join(", ") || "none"}`),
    read(`repos/${repo}/actions/runs?branch=${base}&event=push&per_page=1`, (data: { total_count?: number; workflow_runs: Array<{ name: string; head_sha: string; created_at: string; conclusion: string | null; status: string }> }) => {
      const last = data.workflow_runs[0];
      const query = `query repos/${repo}/actions/runs?branch=${base}&event=push&per_page=1 returned total_count=${data.total_count ?? "?"}`;
      return last ? `newest push run on ${base}: ${last.name} ${last.head_sha.slice(0, 8)} at ${last.created_at} (${last.conclusion ?? last.status}) [${query}]` : `no push run on ${base} at all [${query}]`;
    }),
  ]);
  return `Cause, read from the API: ${lines.join("; ")}`;
}
