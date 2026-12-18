// A fake GitHub for a design request: one folder at `HEAD`, its blobs, the ticket's comments, and the writes the app makes.
import { requestMarker, type DesignRequest } from "../../../runtime/src/shared/design/review-file.ts";
import { SKETCHES_OPENING } from "../../../runtime/src/shared/design/decisions.ts";
import type { AnswerGitHub } from "../../src/account/board/client.ts";
import type { ClientOfTheAnswer } from "../../src/board-actions/answer-github.ts";

export const HEAD = "a".repeat(40);
export const TICKET = 77;
// A PNG signature and its IHDR header, then `n`: only what the limits read (the sides, `width` by `height`) is real.
export const png = (n: number, width = 1, height = 1, size = 0) => {
  const header = Buffer.alloc(25);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(header);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12);
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  header[24] = n;
  return Buffer.concat([header, Buffer.alloc(Math.max(0, size - 25))]);
};
export type FakeFile = { sha: string; content: Buffer | string; type?: string; size?: number };
export type FakeComment = { id: number; body: string; author_association: string; created_at: string };
export type Mode = "ok" | "timeout" | "accepted-then-timeout" | number;

let repositories = 0;
export function world(options: { files: Record<string, FakeFile>; sketches?: boolean; comments?: FakeComment[]; body?: string; base?: Record<string, string | Buffer>; proof?: string; pull?: string[] }) {
  // One repository per world: what the app keeps by blob ID never leaks from a test to the next.
  const repository = `acme/parade-${++repositories}`;
  const folder = `docs/captures/${TICKET}${options.sketches === true ? "/sketches" : ""}`;
  const comments = options.comments ?? [];
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const state = { blobFails: new Set<string>(), post: "ok" as Mode, remove: "ok" as Mode, hidden: false };
  const ok = (data: unknown, status = 200): AnswerGitHub => ({ status, data });
  const base: Record<string, string | Buffer> = { ".brigade/kitchen.json": "{}", ...options.base };
  const read = async (path: string): Promise<AnswerGitHub> => {
    calls.push({ method: "GET", path });
    if (path.startsWith(`/repos/${repository}/issues/${TICKET}/comments`)) return ok(state.hidden ? comments.filter((one) => one.id < 0) : comments);
    if (path === `/repos/${repository}/issues/${TICKET}`) return ok({ title: "Saved cards", body: options.body ?? "Intro.\n\n## Acceptance criteria\n- Cards are saved.\n\n## Notes\nnone" });
    if (options.pull !== undefined && path.startsWith(`/repos/${repository}/pulls/12/files?`)) return ok(options.pull.map((filename) => ({ filename })));
    if (options.proof !== undefined && path === `/repos/${repository}/git/ref/brigade/proof/${TICKET}`) return ok({ object: { sha: options.proof } });
    if (path === `/repos/${repository}/contents/${folder}?ref=${options.proof ?? HEAD}`) return ok(Object.entries(options.files).map(([name, file]) => ({ name, type: file.type ?? "file", sha: file.sha, size: file.size ?? Buffer.from(file.content).length })));
    const onBase = Object.entries(base).find(([name]) => path === `/repos/${repository}/contents/${name}`);
    if (onBase !== undefined) return ok({ type: "file", sha: `ba5e${Object.keys(base).indexOf(onBase[0])}`, size: Buffer.from(onBase[1]).length, encoding: "base64", content: Buffer.from(onBase[1]).toString("base64").replace(/(.{60})/g, "$1\n") });
    const blob = /\/git\/blobs\/([0-9a-f]+)$/.exec(path)?.[1];
    const file = Object.values(options.files).find((one) => one.sha === blob) ?? Object.entries(base).map(([, content], at) => ({ sha: `ba5e${at}`, content })).find((one) => one.sha === blob);
    if (path.startsWith(`/repos/${repository}/git/blobs/`) && file !== undefined) {
      if (state.blobFails.has(file.sha)) throw new Error("GitHub gave no answer");
      return ok({ encoding: "base64", content: Buffer.from(file.content).toString("base64").replace(/(.{60})/g, "$1\n") });
    }
    return ok({ message: "Not Found" }, 404);
  };
  const write = async (method: string, path: string, body?: unknown): Promise<AnswerGitHub> => {
    calls.push({ method, path, body });
    const posting = method === "POST";
    const mode = posting ? state.post : state.remove;
    if (posting && (mode === "ok" || mode === "accepted-then-timeout")) comments.push({ id: 900 + comments.length, body: (body as { body: string }).body, author_association: "OWNER", created_at: "2026-11-29T10:00:00Z" });
    if (mode === "timeout" || mode === "accepted-then-timeout") throw new Error("GitHub gave no answer within 30 s");
    if (typeof mode === "number") return ok({ message: "no" }, mode);
    return posting ? ok({ id: comments[comments.length - 1]?.id }, 201) : ok([], 200);
  };
  const client: ClientOfTheAnswer = { lire: read, ecrire: write as ClientOfTheAnswer["ecrire"] };
  return { repository, folder, comments, calls, state, read, client, writes: () => calls.filter((one) => one.method !== "GET") };
}

export const comment = (id: number, body: string, author_association = "OWNER"): FakeComment => ({ id, body, author_association, created_at: "2026-11-29T09:00:00Z" });
// The kitchen's own words open each kind of request (runtime/src/shared/design/decisions.ts): without them, its marker is no request.
export const requestComment = (id: number, request: DesignRequest, reasons = request.kind === "review" ? "Parked for the chef: the pass approved PR #12, but the chef approves screens." : `${SKETCHES_OPENING}Which layout?`) => comment(id, `${reasons}\n\n${requestMarker(request)}`);
