// The files of the chef's answer, written by the app itself on a ticket's branch through the code host (GitHub Git Data API),
// with the chef's token, in ONE commit: blobs, tree, commit, ref update. They never pass through an agent's network access.
// A missing branch is created from the ticket's base (`main`, or `epic/<n>`). A failure never writes twice: after a timeout or a
// 5xx the app reads the branch, and the commit message carries a digest of the files, so a retry finds the commit that landed.
import { createHash } from "node:crypto";
import type { CallGitHub, AnswerGitHub } from "../account/board/client.ts";
import { refusalOf } from "../account/board/client.ts";
import type { MethodOfWriting } from "../priority.ts";
import { GITHUB_FILE_LIMIT } from "../code-host/github.ts";

export type FileToWrite = { path: string; bytes: Uint8Array };
export type ClientOfTheFiles = { lire: CallGitHub; ecrire: (method: MethodOfWriting, path: string, body?: unknown) => Promise<AnswerGitHub> };
// `uncertain`: something may be written; a retry finishes without a second commit.
export type FilesWritten = { written: true; commit: string; already: boolean } | { refus: string; detail: string; uncertain?: true };

const object = (value: unknown): Record<string, unknown> => (typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");

export async function writeFilesOnBranch({ repository, branch, ticket, epic, files, client }: { repository: string; branch: string; ticket: number; epic?: number; files: FileToWrite[]; client: ClientOfTheFiles }): Promise<FilesWritten> {
  const big = files.find((one) => one.bytes.length > GITHUB_FILE_LIMIT.bytes);
  if (big !== undefined) return { refus: `nothing was sent: ${big.path} is over the ${GITHUB_FILE_LIMIT.label} limit of a file on GitHub`, detail: "" };
  const base = `/repos/${repository}/git`;
  const hash = createHash("sha256");
  for (const one of [...files].sort((a, b) => a.path.localeCompare(b.path))) hash.update(`${one.path}\0${one.bytes.length}\0`).update(one.bytes);
  const message = `#${ticket} — the chef's files: ${files.map((one) => one.path).join(", ")}\n\nFiles-Digest: ${hash.digest("hex")}`;
  const digest = message.slice(message.lastIndexOf("Files-Digest"));
  // Each call: its data, or its failure (status 0 for a timeout).
  const call = async (what: string, run: () => Promise<AnswerGitHub>, ok = [200, 201]): Promise<{ data: Record<string, unknown> } | { status: number; failure: string }> => {
    try {
      const sent = await run();
      return ok.includes(sent.status) ? { data: object(sent.data) } : { status: sent.status, failure: refusalOf(what, sent).message };
    } catch (error) {
      return { status: 0, failure: error instanceof Error ? error.message : String(error) };
    }
  };
  const head = (name: string) => call("the branch", () => client.lire(`${base}/ref/heads/${name}`), [200, 404]);
  const commitOf = async (sha: string) => call("the commit", () => client.lire(`${base}/commits/${sha}`));
  const unread = (detail: string): FilesWritten => ({ refus: `GitHub could not be read to check the branch ${branch}`, detail, uncertain: true });
  // Whether the head of the branch is already a commit of these files; its sha, or the failure that kept GitHub from being read.
  const landed = async (): Promise<{ head: string; done: boolean } | { failure: string }> => {
    const ref = await head(branch);
    if (!("data" in ref)) return { failure: ref.failure };
    const sha = text(object(ref.data.object).sha);
    if (sha === "") return { head: "", done: false };
    const commit = await commitOf(sha);
    return "data" in commit ? { head: sha, done: text(commit.data.message).endsWith(digest) } : { failure: commit.failure };
  };

  let state = await landed();
  if ("failure" in state) return unread(state.failure);
  if (state.done) return { written: true, commit: state.head, already: true };
  // After a timeout or a 5xx, read the branch: a commit that landed is the answer; otherwise nothing moved.
  const fail = async (failed: { status: number; failure: string }, what: string): Promise<FilesWritten> => {
    const refused = { refus: `nothing was written on ${branch}: ${what}`, detail: failed.failure };
    if (failed.status > 0 && failed.status < 500) return refused;
    state = await landed();
    if ("failure" in state) return { refus: `The files may have been written on ${branch}`, detail: failed.failure, uncertain: true };
    return state.done ? { written: true, commit: state.head, already: true } : refused;
  };
  let parent = state.head;
  if (parent === "") {
    const from = epic === undefined ? "main" : `epic/${epic}`;
    const origin = await head(from);
    if (!("data" in origin)) return unread(origin.failure);
    parent = text(object(origin.data.object).sha);
    if (parent === "") return { refus: `nothing was sent: the branch ${branch} does not exist and neither does its base ${from}`, detail: "" };
    const created = await call("the branch", () => client.ecrire("POST", `${base}/refs`, { ref: `refs/heads/${branch}`, sha: parent }));
    if (!("data" in created) && created.status !== 422) return fail(created, "the branch was not created");
  }
  const shas: { path: string; sha: string }[] = [];
  for (const one of files) {
    const blob = await call(`the file ${one.path}`, () => client.ecrire("POST", `${base}/blobs`, { content: Buffer.from(one.bytes).toString("base64"), encoding: "base64" }));
    if (!("data" in blob)) return fail(blob, `${one.path} was not sent`);
    shas.push({ path: one.path, sha: text(blob.data.sha) });
  }
  const parentCommit = await commitOf(parent);
  if (!("data" in parentCommit)) return unread(parentCommit.failure);
  const tree = await call("the tree", () => client.ecrire("POST", `${base}/trees`, { base_tree: text(object(parentCommit.data.tree).sha), tree: shas.map((one) => ({ path: one.path, mode: "100644", type: "blob", sha: one.sha })) }));
  if (!("data" in tree)) return fail(tree, "the tree was not created");
  const commit = await call("the commit", () => client.ecrire("POST", `${base}/commits`, { message, tree: text(tree.data.sha), parents: [parent] }));
  if (!("data" in commit)) return fail(commit, "the commit was not created");
  const sha = text(commit.data.sha);
  const moved = await call("the branch update", () => client.ecrire("PATCH", `${base}/refs/heads/${branch}`, { sha }));
  return "data" in moved ? { written: true, commit: sha, already: false } : fail(moved, "the branch was not updated");
}
