// The GitHub adapter of the app's code host (REST, through the app's client), and the `gh` arguments the app plays on pull requests.
import { pages } from "../account/board/client.ts";
import type { Writer } from "../ticket-store/store.ts";
import type { CodeHost } from "./host.ts";

export function githubHost<T>(repository: string, read: (path: string) => Promise<T>, write?: Writer): CodeHost<T> {
  const base = `/repos/${repository}`;
  return {
    pull: (delivery) => read(`${base}/pulls/${delivery}`), openPulls: () => pages(read, `${base}/pulls?state=open`), closedOnEpic: (epic) => pages(read, `${base}/pulls?state=closed&base=${encodeURIComponent(`epic/${epic}`)}`),
    closedPulls: (since) => pages(read, `${base}/pulls?state=closed&sort=updated&direction=desc`, undefined, (last) => Date.parse(String(last.updated_at)) < since),
    checks: (ref) => Promise.all(["check-runs", "status"].map((what) => read(`${base}/commits/${encodeURIComponent(ref)}/${what}?per_page=100`))) as Promise<[T, T]>,
    pullFiles: (delivery, page) => read(`${base}/pulls/${delivery}/files?per_page=100&page=${page}`),
    file: (path, ref) => read(`${base}/contents/${path}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`),
    branchHead: (branch) => read(`${base}/git/ref/heads/${branch}`),
    createBranch: (name, commit) => write!("POST", `${base}/git/refs`, { ref: `refs/heads/${name}`, sha: commit }),
    writeFile: (method, path, body) => write!(method, `${base}/contents/${path}`, body), openPull: (body) => write!("POST", `${base}/pulls`, body), deleteBranch: (name) => write!("DELETE", `${base}/git/refs/heads/${name}`),
    findPulls: (query, all) => pages(read, `/search/issues?q=${encodeURIComponent(`repo:${repository} is:pr ${all === true ? "" : "is:open "}${query}`)}`, "items"),
    setPullState: (delivery, state) => write!("PATCH", `${base}/pulls/${delivery}`, { state }),
    repository: () => read(base),
  };
}

export const ghPull = {
  latest: () => ["pr", "list", "--state", "all", "--limit", "5", "--json", "number,state"], // `--repo` is added by the caller
  merged: (repository: string) => ["pr", "list", "--repo", repository, "--state", "merged", "--limit", "1", "--json", "number"],
  merge: (delivery: number, repository: string) => ["pr", "merge", String(delivery), "--repo", repository, "--squash"],
};

// The `gh` arguments that ask whether a file exists in a repository (its default branch).
export const ghFile = { exists: (repository: string, path: string) => ["api", `repos/${repository}/contents/${path}`, "--silent"] };

// GitHub's documented limit for a file in a repository: a larger one is refused before anything is sent.
export const GITHUB_FILE_LIMIT = { bytes: 100 * 1024 * 1024, label: "100 MB" };
