// The GitHub adapter of the app's code host (REST, through the app's client), and the `gh` arguments the app plays on pull requests.
import { pages } from "../board/client.ts";
import type { Writer } from "../ticket-store/store.ts";
import type { CodeHost } from "./host.ts";

export function githubHost<T>(repository: string, read: (path: string) => Promise<T>, write?: Writer): CodeHost<T> {
  const base = `/repos/${repository}`;
  return {
    pull: (delivery) => read(`${base}/pulls/${delivery}`), openPulls: () => pages(read, `${base}/pulls?state=open`), closedOnEpic: (epic) => pages(read, `${base}/pulls?state=closed&base=${encodeURIComponent(`epic/${epic}`)}`),
    closedPulls: (since) => pages(read, `${base}/pulls?state=closed&sort=updated&direction=desc`, undefined, (last) => Date.parse(String(last.updated_at)) < since),
    checks: (ref) => Promise.all(["check-runs", "status"].map((what) => read(`${base}/commits/${encodeURIComponent(ref)}/${what}?per_page=100`))) as Promise<[T, T]>,
    branchHead: (branch) => read(`${base}/git/ref/heads/${branch}`),
    createBranch: (name, commit) => write!("POST", `${base}/git/refs`, { ref: `refs/heads/${name}`, sha: commit }),
    writeFile: (method, path, body) => write!(method, `${base}/contents/${path}`, body), openPull: (body) => write!("POST", `${base}/pulls`, body), deleteBranch: (name) => write!("DELETE", `${base}/git/refs/heads/${name}`),
  };
}

export const ghPull = {
  latest: () => ["pr", "list", "--state", "all", "--limit", "5", "--json", "number,state"], // `--repo` is added by the caller
  merged: (repository: string) => ["pr", "list", "--repo", repository, "--state", "merged", "--limit", "1", "--json", "number"],
  merge: (delivery: number, repository: string) => ["pr", "merge", String(delivery), "--repo", repository, "--squash"],
};
