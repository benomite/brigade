// What GitHub Actions did with the base branch's latest commit (#5434). The completed-runs reading alone cannot see a
// push that never ran (Actions disabled, minutes used up, a broken workflow file): an older run then looks like main's
// verdict. This says the commit, its runs with their real state, or that it has none.
import type { Gh } from "./kitchen/github.ts";

type Run = { name: string; event: string; status: string; conclusion: string | null };

export async function latestCommitRuns(gh: Gh, repo: string, base: string): Promise<string> {
  const fail = (error: Error) => `could not be read: ${error.message.slice(0, 200)}`;
  const commit = await gh(["api", `repos/${repo}/commits?sha=${base}&per_page=1`]).then((raw) => (JSON.parse(raw) as Array<{ sha?: string; commit: { committer: { date: string } } }>)[0], fail);
  if (typeof commit === "string") return commit;
  const date = commit?.commit.committer.date ?? "inconnue";
  if (!commit?.sha) return `dernière fusion : ${date}`;
  const runs = await gh(["api", `repos/${repo}/actions/runs?head_sha=${commit.sha}&per_page=50`]).then((raw) => (JSON.parse(raw) as { workflow_runs: Run[] }).workflow_runs, fail);
  const sha = commit.sha.slice(0, 8);
  const shown = typeof runs === "string" ? runs
    : runs.length === 0 ? `NO run exists for it: GitHub Actions did not run on this commit (disabled, minutes used up, or a broken workflow file); the runs above are older and say nothing about it`
    : runs.map((run) => `${run.name} [${run.event}] : ${run.conclusion ?? `${run.status}, not finished`}`).join("; ");
  return `dernière fusion : ${date}\nrun(s) du dernier commit ${sha} : ${shown}`;
}
