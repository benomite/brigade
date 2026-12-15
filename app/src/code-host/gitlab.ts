// The GitLab adapter of the app's code host (gitlab.com REST v4): a merge request is a delivery, a commit's pipeline its checks, both
// reshaped as GitHub's (`number`, `html_url`, `head.ref`, `merged_at`…) so the board, the green of main and the settings change read them alike.
import { pages, type AnswerGitHub, type Send } from "../account/board/client.ts";
import type { ClientOfThePriority, SendGitHub } from "../priority.ts";
import type { Writer } from "../ticket-store/store.ts";
import type { CodeHost } from "./host.ts";
type Raw = Record<string, unknown>;
export const API_GITLAB = "https://gitlab.com/api/v4", SITE_GITLAB = "https://gitlab.com";
// The app's GitLab client, with the token the app holds for gitlab.com (none: the request leaves without). A path is relative to the API.
export function gitlabClient({ token, send, write }: { token: () => Promise<string | null>; send: Send; write: SendGitHub }): ClientOfThePriority {
  const headers = async (more: Record<string, string> = {}) => {
    const held = await token().catch(() => null);
    return { Accept: "application/json", ...(held === null || held === "" ? {} : { "PRIVATE-TOKEN": held }), ...more };
  };
  return { lire: async (path, added) => send(`${API_GITLAB}${path}`, await headers(added)), ecrire: async (method, path, body) => write(method, `${API_GITLAB}${path}`, await headers(body === undefined ? {} : { "Content-Type": "application/json" }), body) };
}

const object = (value: unknown): Raw => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");
// A merge request, as a delivery: GitLab's `merged` is a closed one with a `merged_at`. No line counts, GitLab gives none.
export function deliveryOf(mr: unknown): Raw {
  const one = object(mr);
  return {
    number: one.iid, title: one.title, body: text(one.description), state: one.state === "opened" ? "open" : "closed", draft: one.draft === true,
    html_url: one.web_url, created_at: one.created_at, updated_at: one.updated_at, closed_at: one.closed_at ?? null, merged_at: one.merged_at ?? null,
    head: { ref: one.source_branch, sha: one.sha }, base: { ref: one.target_branch }, user: { login: object(one.author).username },
  };
}

// A commit's pipeline, as the check-runs it would have: one run, `completed` with its conclusion, or not finished.
const CONCLUSIONS: Record<string, string> = { success: "success", failed: "failure", canceled: "cancelled", cancelled: "cancelled", skipped: "skipped" };
export function runsOf(commit: unknown): { total_count: number; check_runs: Raw[] } {
  const pipeline = object(object(commit).last_pipeline), status = text(pipeline.status), conclusion = CONCLUSIONS[status];
  return status === "" ? { total_count: 0, check_runs: [] } : { total_count: 1, check_runs: [{ name: "pipeline", status: conclusion === undefined ? "in_progress" : "completed", conclusion: conclusion ?? null, html_url: pipeline.web_url }] };
}

// How a read's answer is reshaped: a reader that gives the data (a refusal throws in it) as it is; one that gives the whole answer
// (`AnswerGitHub`, main-green-github.ts) inside it, a refusal passing untouched.
export type Reshape<T> = { shape(answer: T, shape: (data: unknown) => unknown): T; ok(answer: T): boolean };
export const onData: Reshape<unknown> = { shape: (answer, shape) => shape(answer), ok: () => true };
export const onAnswer: Reshape<AnswerGitHub> = { shape: (answer, shape) => (answer.status === 200 || answer.status === 201 ? { ...answer, data: shape(answer.data) } : answer), ok: (answer) => answer.status === 200 };

export function gitlabHost<T>(project: string, read: (path: string) => Promise<T>, write?: Writer, how: Reshape<T> = onData as Reshape<T>): CodeHost<T> {
  const reshape = how.shape, base = `/projects/${encodeURIComponent(project)}`, mrs = `${base}/merge_requests`, tree = `${base}/repository`;
  const files = (path: string) => `${tree}/files/${encodeURIComponent(path)}`, branch = (name: string) => `${tree}/branches/${encodeURIComponent(name)}`;
  const finished = (list: Raw[]) => list.filter((mr) => mr.state !== "opened").map(deliveryOf);
  const found = (state: string, more = "") => pages(read, `${mrs}?state=${state}${more}`);
  return {
    pull: async (delivery) => reshape(await read(`${mrs}/${delivery}`), deliveryOf), openPulls: async () => (await found("opened")).map(deliveryOf),
    closedOnEpic: async (epic) => finished(await found("all", `&target_branch=${encodeURIComponent(`epic/${epic}`)}`)),
    closedPulls: async (since) => finished(await found("all", `&order_by=updated_at&sort=desc&updated_after=${encodeURIComponent(new Date(since).toISOString())}`)),
    checks: async (ref) => { const one = await read(`${tree}/commits/${encodeURIComponent(ref)}`); return [reshape(one, runsOf), reshape(one, () => ({ total_count: 0, statuses: [] }))]; },
    // A file reads as GitHub's `contents` (`sha`: the commit that last changed it, which GitLab asks back on a write; none: created); a folder, its entries.
    file: async (path, ref) => {
      const at = `ref=${encodeURIComponent(ref ?? "HEAD")}`, one = await read(`${files(path)}?${at}`).catch(() => null);
      if (one !== null && how.ok(one)) return reshape(one, (data) => ({ type: "file", name: object(data).file_name, path: object(data).file_path, content: object(data).content, encoding: object(data).encoding, sha: object(data).last_commit_id }));
      return reshape(await read(`${tree}/tree?path=${encodeURIComponent(path)}&${at}&per_page=100`), (data) => (Array.isArray(data) ? data.map((entry) => ({ name: object(entry).name, path: object(entry).path, sha: object(entry).id, type: object(entry).type === "tree" ? "dir" : "file" })) : data));
    },
    branchHead: async (name) => reshape(await read(branch(name)), (data) => ({ object: { sha: object(object(data).commit).id } })),
    createBranch: (name, commit) => write!("POST", `${tree}/branches`, { branch: name, ref: commit }), deleteBranch: (name) => write!("DELETE", branch(name)),
    writeFile: async (method, path, body) => {
      const { message, content, sha, branch: on } = object(body);
      const answer = method === "DELETE" ? await write!("DELETE", files(path), { branch: on, commit_message: message }) : await write!(sha === undefined ? "POST" : "PUT", files(path), { branch: on, content, encoding: "base64", commit_message: message, ...(sha === undefined ? {} : { last_commit_id: sha }) });
      return answer.status === 204 ? { ...answer, status: 200 } : answer;
    },
    openPull: async (body) => { const { title, head, base: into, body: description } = object(body); return onAnswer.shape(await write!("POST", mrs, { title, source_branch: head, target_branch: into, description }), deliveryOf); },
    findPulls: async (query, all) => (await found(all === true ? "all" : "opened", `&search=${encodeURIComponent(query)}`)).map(deliveryOf),
    setPullState: (delivery, state) => write!("PUT", `${mrs}/${delivery}`, { state_event: state === "closed" ? "close" : "reopen" }),
    repository: async () => reshape(await read(base), (data) => {
      const one = object(data), access = Math.max(...["project_access", "group_access"].map((who) => Number(object(object(one.permissions)[who]).access_level) || 0));
      return { full_name: one.path_with_namespace, name: one.path, default_branch: one.default_branch, private: one.visibility !== "public", permissions: { push: access >= 30, admin: access >= 40 } };
    }),
  };
}

// Where a delivery, a commit and a pipeline open on gitlab.com.
export const gitlabLinks = {
  delivery: (project: string, delivery: number) => `${SITE_GITLAB}/${project}/-/merge_requests/${delivery}`,
  commit: (project: string, commit: string) => `${SITE_GITLAB}/${project}/-/commit/${commit}`,
  pipeline: (project: string, pipeline: number) => `${SITE_GITLAB}/${project}/-/pipelines/${pipeline}`,
};
