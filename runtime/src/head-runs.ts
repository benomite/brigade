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
    : runs.length === 0 ? `NO run exists for it: GitHub Actions did not run on this commit; the runs above are older and say nothing about it\n${await whyNone(gh, repo, base)}`
    : runs.map((run) => `${run.name} [${run.event}] : ${run.conclusion ?? `${run.status}, not finished`}`).join("; ");
  return `dernière fusion : ${date}\nrun(s) du dernier commit ${sha} : ${shown}`;
}

// Why a commit has no run, from the API: Actions switched off, a workflow disabled, and the newest push run on the branch.
async function whyNone(gh: Gh, repo: string, base: string): Promise<string> {
  const read = <T>(path: string, show: (data: T) => string) => gh(["api", path]).then((raw) => show(JSON.parse(raw) as T), (error: Error) => `could not be read: ${error.message.slice(0, 200)}`);
  const lines = await Promise.all([
    read(`repos/${repo}/actions/permissions`, (data: { enabled?: boolean }) => `Actions ${data.enabled === false ? "DISABLED for the repository" : "enabled for the repository"}`),
    read(`repos/${repo}/actions/workflows`, (data: { workflows: Array<{ name: string; state: string }> }) => `workflows: ${data.workflows.map((one) => `${one.name} ${one.state}`).join(", ") || "none"}`),
    read(`repos/${repo}/actions/runs?branch=${base}&event=push&per_page=1`, (data: { workflow_runs: Array<{ name: string; head_sha: string; created_at: string; conclusion: string | null; status: string }> }) => {
      const last = data.workflow_runs[0];
      return last ? `newest push run on ${base}: ${last.name} ${last.head_sha.slice(0, 8)} at ${last.created_at} (${last.conclusion ?? last.status})` : `no push run on ${base} at all`;
    }),
  ]);
  return `Cause, read from the API: ${lines.join("; ")}`;
}
