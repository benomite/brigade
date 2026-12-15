// The GitLab adapter of the app's code host (gitlab.com REST v4, through the app's client): a merge request is a delivery, a commit's
// pipeline its checks. It speaks Brigade's shapes to its callers (a delivery has `number`, `html_url`, `head.ref`, `merged_at`…), so the
// board, the green of main and the settings change read GitLab as they read GitHub. Also the `glab` arguments the demo plays, and the
// links to gitlab.com.
import { pages, type AnswerGitHub, type CallGitHub, type Send } from "../account/board/client.ts";
import type { ClientOfThePriority, SendGitHub } from "../priority.ts";
import type { Writer } from "../ticket-store/store.ts";
import type { CodeHost } from "./host.ts";
type Raw = Record<string, unknown>;

export const API_GITLAB = "https://gitlab.com/api/v4";
export const SITE_GITLAB = "https://gitlab.com";

// The app's GitLab client: a `GET` and a write, with the token the app holds for gitlab.com (none: the request leaves without, and
// GitLab says what it refuses). A path is relative to the API (`/projects/...`).
export function gitlabClient({ token, send, write }: { token: () => Promise<string | null>; send: Send; write: SendGitHub }): ClientOfThePriority {
  const headers = async (more: Record<string, string> = {}): Promise<Record<string, string>> => {
    const held = await token().catch(() => null);
    return { Accept: "application/json", ...(held === null || held === "" ? {} : { "PRIVATE-TOKEN": held }), ...more };
  };
  const lire: CallGitHub = async (path, added) => send(`${API_GITLAB}${path}`, await headers(added));
  return { lire, ecrire: async (method, path, body) => write(method, `${API_GITLAB}${path}`, await headers(body === undefined ? {} : { "Content-Type": "application/json" }), body) };
}

const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const idOf = (project: string): string => encodeURIComponent(project);

// A merge request, as a delivery. `state`: GitLab's `merged` is a closed delivery with a `merged_at`. GitLab gives no line counts on
// a merge request, so none are said.
export function deliveryOf(mr: unknown): Raw {
  const one = object(mr);
  return {
    number: one.iid, title: one.title, body: text(one.description), state: one.state === "opened" ? "open" : "closed", draft: one.draft === true,
    html_url: one.web_url, created_at: one.created_at, updated_at: one.updated_at, closed_at: one.closed_at ?? null, merged_at: one.merged_at ?? null,
    head: { ref: one.source_branch, sha: one.sha }, base: { ref: one.target_branch }, user: { login: object(one.author).username },
  };
}

// A pipeline's status, as the check-runs a commit would have: one run, `completed` with its conclusion, or not finished.
const CONCLUSIONS: Record<string, string> = { success: "success", failed: "failure", canceled: "cancelled", cancelled: "cancelled", skipped: "skipped" };
export function runsOf(commit: unknown): { total_count: number; check_runs: Raw[] } {
  const pipeline = object(object(commit).last_pipeline);
  const status = text(pipeline.status);
  if (status === "") return { total_count: 0, check_runs: [] };
  const conclusion = CONCLUSIONS[status];
  return { total_count: 1, check_runs: [{ name: "pipeline", status: conclusion === undefined ? "in_progress" : "completed", conclusion: conclusion ?? null, html_url: pipeline.web_url }] };
}

// How a read's answer is reshaped. A reader that gives the data (`T` is the data) is reshaped as it is, and a refusal throws in it; one that
// gives the whole answer (`T` is `AnswerGitHub`, main-green-github.ts) is reshaped inside it, and a refusal passes through untouched.
export type Reshape<T> = { shape(answer: T, shape: (data: unknown) => unknown): T; ok(answer: T): boolean };
export const onData: Reshape<unknown> = { shape: (answer, shape) => shape(answer), ok: () => true };
export const onAnswer: Reshape<AnswerGitHub> = { shape: (answer, shape) => (answer.status === 200 ? { ...answer, data: shape(answer.data) } : answer), ok: (answer) => answer.status === 200 };

const shapeWritten = (answer: AnswerGitHub, shape: (data: unknown) => unknown): AnswerGitHub => (answer.status === 201 || answer.status === 200 ? { ...answer, data: shape(answer.data) } : answer);

export function gitlabHost<T>(project: string, read: (path: string) => Promise<T>, write?: Writer, how: Reshape<T> = onData as Reshape<T>): CodeHost<T> {
  const reshape = how.shape;
  const base = `/projects/${idOf(project)}`;
  const mrs = `${base}/merge_requests`;
  const files = (path: string) => `${base}/repository/files/${encodeURIComponent(path)}`;
  const branch = (name: string) => `${base}/repository/branches/${encodeURIComponent(name)}`;
  const finished = (list: Raw[]) => list.filter((mr) => mr.state !== "opened").map(deliveryOf);
  const asTuple = (one: T): [T, T] => [reshape(one, runsOf), reshape(one, () => ({ total_count: 0, statuses: [] }))];
  return {
    pull: async (delivery) => reshape(await read(`${mrs}/${delivery}`), deliveryOf),
    openPulls: async () => (await pages(read, `${mrs}?state=opened`)).map(deliveryOf),
    closedOnEpic: async (epic) => finished(await pages(read, `${mrs}?state=all&target_branch=${encodeURIComponent(`epic/${epic}`)}`)),
    closedPulls: async (since) => finished(await pages(read, `${mrs}?state=all&order_by=updated_at&sort=desc&updated_after=${encodeURIComponent(new Date(since).toISOString())}`)),
    // The commit's latest pipeline (a branch, a commit, or HEAD): no pipeline, no check.
    checks: async (ref) => asTuple(await read(`${base}/repository/commits/${encodeURIComponent(ref)}`)),
    // A file reads as GitHub's `contents`: its content (base64) and the commit that last changed it, which a write gives back; a folder, its entries.
    file: async (path, ref) => {
      const at = `ref=${encodeURIComponent(ref ?? "HEAD")}`;
      const one = await read(`${files(path)}?${at}`).catch(() => null);
      if (one !== null && how.ok(one)) return reshape(one, (data) => ({ type: "file", name: object(data).file_name, path: object(data).file_path, content: object(data).content, encoding: object(data).encoding, sha: object(data).last_commit_id }));
      const tree = await read(`${base}/repository/tree?path=${encodeURIComponent(path)}&${at}&per_page=100`);
      return reshape(tree, (data) => (Array.isArray(data) ? data.map((entry) => ({ name: object(entry).name, path: object(entry).path, sha: object(entry).id, type: object(entry).type === "tree" ? "dir" : "file" })) : data));
    },
    branchHead: async (name) => reshape(await read(branch(name)), (data) => ({ object: { sha: object(object(data).commit).id } })),
    createBranch: (name, commit) => write!("POST", `${base}/repository/branches`, { branch: name, ref: commit }),
    // `sha` is the commit that last changed the file (the read gives it): GitLab refuses a file changed since. Without one, the file is created.
    writeFile: async (method, path, body) => {
      const { message, content, sha, branch: on } = object(body);
      const answer = method === "DELETE" ? await write!("DELETE", files(path), { branch: on, commit_message: message }) : await write!(sha === undefined ? "POST" : "PUT", files(path), { branch: on, content, encoding: "base64", commit_message: message, ...(sha === undefined ? {} : { last_commit_id: sha }) });
      return answer.status === 204 ? { ...answer, status: 200 } : answer;
    },
    openPull: async (body) => {
      const { title, head, base: into, body: description } = object(body);
      return shapeWritten(await write!("POST", mrs, { title, source_branch: head, target_branch: into, description }), deliveryOf);
    },
    deleteBranch: (name) => write!("DELETE", branch(name)),
    findPulls: async (query, all) => (await pages(read, `${mrs}?state=${all === true ? "all" : "opened"}&search=${encodeURIComponent(query)}`)).map(deliveryOf),
    setPullState: (delivery, state) => write!("PUT", `${mrs}/${delivery}`, { state_event: state === "closed" ? "close" : "reopen" }),
    repository: async () =>
      reshape(await read(base), (data) => {
        const one = object(data), access = Math.max(Number(object(object(one.permissions).project_access).access_level) || 0, Number(object(object(one.permissions).group_access).access_level) || 0);
        return { full_name: one.path_with_namespace, name: one.path, default_branch: one.default_branch, private: one.visibility !== "public", permissions: { push: access >= 30, admin: access >= 40 } };
      }),
  };
}

// The `glab` arguments the demo plays on merge requests, as `ghPull` is for `gh` (`--repo` is added by the caller of `latest`).
export const glabPull = {
  latest: () => ["mr", "list", "--all", "--per-page", "5", "--output", "json"],
  merged: (project: string) => ["mr", "list", "--repo", project, "--merged", "--per-page", "1", "--output", "json"],
  merge: (delivery: number, project: string) => ["mr", "merge", String(delivery), "--repo", project, "--squash", "--yes"],
};

// Where a delivery, a commit and a pipeline open on gitlab.com.
export const gitlabLinks = {
  delivery: (project: string, delivery: number) => `${SITE_GITLAB}/${project}/-/merge_requests/${delivery}`,
  commit: (project: string, commit: string) => `${SITE_GITLAB}/${project}/-/commit/${commit}`,
  pipeline: (project: string, pipeline: number) => `${SITE_GITLAB}/${project}/-/pipelines/${pipeline}`,
};
