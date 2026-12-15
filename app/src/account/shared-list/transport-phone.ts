// The phone's transport of the shared list gist: the phone's own GitHub client (`clientGitHub` over Capacitor's native HTTP,
// as `app/src/read-github-phone.ts` sends it), so the quota pause and the ETags apply. The phone only reads in this epic:
// creating and updating throw, so it can never create a gist or mark one `replaced`.
import { refusalOf, type CallGitHub } from "../board/client.ts";
import type { Reading, Transport } from "../../shared-list/gist.ts";

const BY_PAGE = 100;
const PAGES_AT_MOST = 30;

// GitHub's refusal, with its HTTP status: 401 means the phone's sign-in is no longer good.
export class GistRefusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const object = (value: unknown): Record<string, unknown> | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null);

// `call` reads the list's pages conditionally (a 304 costs nothing); a gist is read with the ETag the caller holds.
export function transportOfPhone(call: CallGitHub): Transport {
  const refuse = (what: string, answer: Parameters<typeof refusalOf>[1]) => new GistRefusal(answer.status, refusalOf(what, answer).message);
  return {
    async list() {
      const gists: Array<{ id: string; createdAt: string; fileNames: string[] }> = [];
      for (let page = 1; page <= PAGES_AT_MOST; page++) {
        const answer = await call(`/gists?per_page=${BY_PAGE}&page=${page}`);
        if (answer.status !== 200) throw refuse("the list of your gists, where your stations keep your projects", answer);
        if (!Array.isArray(answer.data)) throw new GistRefusal(200, "GitHub answered the list of your gists with something that is not a list, so the shared list could not be read");
        for (const gist of answer.data) {
          const files = object(object(gist)?.files);
          const id = object(gist)?.id;
          const createdAt = object(gist)?.created_at;
          if (typeof id === "string" && files !== null) gists.push({ id, createdAt: typeof createdAt === "string" ? createdAt : "", fileNames: Object.keys(files) });
        }
        if (answer.data.length < BY_PAGE) break;
      }
      return gists;
    },
    async read(id, etag): Promise<Reading | null> {
      const answer = await call(`/gists/${encodeURIComponent(id)}`, etag === null ? undefined : { "If-None-Match": etag });
      if (answer.status === 304) return { notModified: true };
      if (answer.status === 404) return null;
      if (answer.status !== 200) throw refuse("the shared list gist", answer);
      const files = object(object(answer.data)?.files) ?? {};
      return { files: Object.fromEntries(Object.entries(files).flatMap(([name, file]) => (typeof object(file)?.content === "string" ? [[name, object(file)!.content as string]] : []))), etag: answer.etag ?? null };
    },
    async create() {
      throw new Error("the phone only reads the shared list: it never creates a gist");
    },
    async update() {
      throw new Error("the phone only reads the shared list: it never writes to a gist");
    },
  };
}
