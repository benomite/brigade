// The phone's transport of the channel: its reads and writes of the secret gist go through the board's GitHub client, so the quota
// pause and the ETags apply. Only the chef's messages are ever written from here (the channel's `post`).
import { object, refusalOf, type AnswerGitHub, type CallGitHub } from "../board/client.ts";
import type { Reading, Transport } from "../../../../runtime/src/shared/conversation-channel.ts";
import type { MethodOfWriting } from "../../priority.ts";
const BY_PAGE = 100;
const PAGES_AT_MOST = 30;

// GitHub's refusal, with its HTTP status: 401 means the phone's sign-in is no longer good.
export class ChannelRefusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Write = (method: MethodOfWriting, path: string, body: unknown) => Promise<AnswerGitHub>;

export type ReadRaw = (url: string) => Promise<string>;

export function transportOfPhoneChannel(call: CallGitHub, write: Write, readRaw: ReadRaw): Transport {
  const rawKept = new Map<string, string>();
  async function contentOf(file: unknown): Promise<string | undefined> {
    const raw = object(file)?.raw_url;
    if (object(file)?.truncated !== true || typeof raw !== "string") return typeof object(file)?.content === "string" ? (object(file)!.content as string) : undefined;
    if (!rawKept.has(raw)) {
      const text = await readRaw(raw).catch(() => undefined);
      if (text !== undefined) rawKept.set(raw, text);
    }
    return rawKept.get(raw);
  }
  const refuse = (what: string, answer: AnswerGitHub) => new ChannelRefusal(answer.status, refusalOf(what, answer).message);
  return {
    async list() {
      const gists: Array<{ id: string; createdAt: string; fileNames: string[] }> = [];
      for (let page = 1; page <= PAGES_AT_MOST; page++) {
        const answer = await call(`/gists?per_page=${BY_PAGE}&page=${page}`);
        if (answer.status !== 200) throw refuse("the list of your gists, where the conversation with the second is kept", answer);
        if (!Array.isArray(answer.data)) throw new ChannelRefusal(200, "GitHub answered the list of your gists with something that is not a list, so the conversation could not be read");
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
      if (answer.status !== 200) throw refuse("the conversation gist", answer);
      const data = object(answer.data);
      const files = object(data?.files) ?? {};
      const contents = await Promise.all(Object.entries(files).map(async ([name, file]) => [name, await contentOf(file)] as const));
      return {
        files: Object.fromEntries(contents.filter((one): one is readonly [string, string] => one[1] !== undefined)),
        etag: answer.etag ?? null,
        truncated: data?.truncated === true,
      };
    },
    async create(files) {
      const answer = await write("POST", "/gists", { public: false, files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      if (answer.status !== 201 && answer.status !== 200) throw refuse("the creation of the conversation gist", answer);
      const id = object(answer.data)?.id;
      if (typeof id !== "string") throw new Error("GitHub did not return the new gist's ID");
      return id;
    },
    async update(id, files) {
      const answer = await write("PATCH", `/gists/${encodeURIComponent(id)}`, { files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      if (answer.status === 404) throw new Error("the conversation gist is no longer on GitHub");
      if (answer.status !== 200) throw refuse("the message to the second", answer);
    },
  };
}
