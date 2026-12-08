// What GitHub Actions did with the base branch's latest commit (#5434). The completed-runs reading alone cannot see a
// push that never ran (Actions disabled, minutes used up, a broken workflow file): an older run then looks like main's
// verdict. This says the commit, its runs with their real state, or that it has none.
import type { Gh } from "./kitchen/github.ts";

type Run = { name: string; event: string; status: string; conclusion: string | null };

// The workflows whose file is still on the base branch, each with whether a push to the base triggers it (#5445). A file
// gone from the base (deleted, or listed as such) is left out; a workflow list that cannot be read gives null.
export type Workflows = Map<number, { name: string; push: boolean }>;

export async function baseWorkflows(gh: Gh, repo: string, base: string): Promise<Workflows | null> {
  const listed = await gh(["api", `repos/${repo}/actions/workflows?per_page=100`]).then((raw) => (JSON.parse(raw) as { workflows: Array<{ id: number; name: string; path: string; state: string }> }).workflows, () => null);
  if (!listed) return null;
  const found = await Promise.all(listed.filter((one) => one.state !== "deleted").map(async (one) => {
    const text = await gh(["api", `repos/${repo}/contents/${one.path}?ref=${base}`]).then((raw) => Buffer.from((JSON.parse(raw) as { content: string }).content, "base64").toString("utf8"), (error: Error) => (/404|not found/i.test(error.message) ? null : ""));
    if (text === null) return null;
    // The file's text can fool the reading (#5462): a workflow that ever ran on a push to the base does declare one.
    const push = text === "" || pushesTo(text, base) || await ranOnPush(gh, repo, one.id, base);
    return [one.id, { name: one.name, push }] as const;
  }));
  return new Map(found.filter((one) => one !== null));
}

// Whether GitHub ever ran this workflow for a push to the base; a read that fails says yes (unsure reads as yes).
async function ranOnPush(gh: Gh, repo: string, id: number, base: string): Promise<boolean> {
  return gh(["api", `repos/${repo}/actions/workflows/${id}/runs?event=push&branch=${base}&per_page=1`]).then((raw) => {
    const data = JSON.parse(raw) as { total_count?: number; workflow_runs?: unknown[] };
    return (data.total_count ?? 0) > 0 || (data.workflow_runs?.length ?? 0) > 0;
  }, () => true);
}

// Whether the `on:` of a workflow file runs it on a push to `base`. Unsure reads as yes: only a clear "no" is reported.
export function pushesTo(text: string, base: string): boolean {
  const lines = text.split("\n").map((line) => line.replace(/(^|\s+)#.*$/, "").trimEnd());
  const at = lines.findIndex((line) => /^["']?on["']?\s*:/.test(line));
  if (at < 0) return true;
  const inline = lines[at]!.replace(/^["']?on["']?\s*:/, "").trim();
  if (inline) return /\bpush\b/.test(inline);
  const block: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && !/^\s/.test(line)) break;
    if (line.trim()) block.push(line);
  }
  const indent = (line: string) => line.length - line.trimStart().length;
  const top = block[0] === undefined ? 0 : indent(block[0]);
  const start = block.findIndex((line) => indent(line) === top && /^\s*(-\s*)?push\b/.test(line));
  if (start < 0) return block.length === 0;
  const after = block.slice(start + 1);
  const end = after.findIndex((line) => indent(line) <= top);
  const body = [block[start]!.replace(/^\s*(-\s*)?push\s*:?/, ""), ...(end < 0 ? after : after.slice(0, end))].join("\n");
  const names = (key: string) => {
    const hit = new RegExp(`${key}\\s*:\\s*(\\[[^\\]]*\\]|(?:\\s*-\\s*[^\\s]+)+|[^\\s]+)`).exec(body);
    return hit ? [...hit[1]!.matchAll(/[^\s,[\]'"]+/g)].map((one) => one[0]).filter((one) => one !== "-") : null;
  };
  const matches = (list: string[]) => list.some((one) => one === base || one.includes("*"));
  const only = names("branches");
  if (only) return matches(only);
  const ignored = names("branches-ignore");
  if (ignored) return !ignored.includes(base);
  return !names("tags");
}

export async function latestCommitRuns(gh: Gh, repo: string, base: string, workflows: Workflows | null = null): Promise<string> {
  const fail = (error: Error) => `could not be read: ${error.message.slice(0, 200)}`;
  const commit = await gh(["api", `repos/${repo}/commits?sha=${base}&per_page=1`]).then((raw) => (JSON.parse(raw) as Array<{ sha?: string; commit: { committer: { date: string } } }>)[0], fail);
  if (typeof commit === "string") return commit;
  const date = commit?.commit.committer.date ?? "inconnue";
  if (!commit?.sha) return `dernière fusion : ${date}`;
  const byCommit = await gh(["api", `repos/${repo}/actions/runs?head_sha=${commit.sha}&per_page=50`]).then((raw) => (JSON.parse(raw) as { workflow_runs: Run[] }).workflow_runs, fail);
  // The commit query can leave out a push run (#5465): each push workflow is also asked for its own push runs on the branch, and those of this commit join the list.
  const pushes = typeof byCommit === "string" || !workflows ? [] : (await Promise.all([...workflows].filter(([, one]) => one.push).map(([id]) => gh(["api", `repos/${repo}/actions/workflows/${id}/runs?branch=${base}&event=push&per_page=10`]).then((raw) => ((JSON.parse(raw) as { workflow_runs?: Array<Run & { head_sha?: string }> }).workflow_runs ?? []).filter((run) => run.head_sha === commit.sha), () => [] as Run[])))).flat();
  const runs = typeof byCommit === "string" ? byCommit : [...byCommit, ...pushes.filter((run) => !byCommit.some((one) => one.name === run.name && one.event === run.event))];
  const sha = commit.sha.slice(0, 8);
  const shown = typeof runs === "string" ? runs
    : runs.length === 0 && workflows && workflows.size > 0 && [...workflows.values()].every((one) => !one.push) ? `no workflow is triggered by a push to ${base} (${[...workflows.values()].map((one) => one.name).join(", ")} run on other events): no run is expected for this commit, and Actions is not at fault; the PR's CI result is the verdict`
    : runs.length === 0 ? `expected push run missing${workflows ? ` (${[...workflows.values()].filter((one) => one.push).map((one) => one.name).join(", ")} declare a push to ${base})` : ""}: NO run exists for it: GitHub Actions did not run on this commit; the runs above are older and say nothing about it\n${await whyNone(gh, repo, base)}`
    : runs.map((run) => `${run.name} [${run.event}] : ${run.conclusion ?? `${run.status}, not finished`}`).join("; ");
  // Runs exist but a push workflow has none of event push on this commit (only a schedule ran, say): its push run is missing.
  const absent = typeof runs === "string" || !workflows ? [] : [...workflows.values()].filter((one) => one.push && !runs.some((run) => run.name === one.name && run.event === "push")).map((one) => one.name);
  const missing = absent.length > 0 && typeof runs !== "string" && runs.length > 0
    ? `\nexpected push run missing (${absent.join(", ")} declare a push to ${base}, no push run on this commit): GitHub Actions did not run ${absent.join(", ")} for it\n${await whyNone(gh, repo, base)}` : "";
  return `dernière fusion : ${date}\nrun(s) du dernier commit ${sha} : ${shown}${missing}`;
}

// Why a commit has no run, from the API: Actions switched off, a workflow disabled, and the newest push run on the branch.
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
