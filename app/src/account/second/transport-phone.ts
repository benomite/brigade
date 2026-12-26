// The phone's transport of a project's conversation gist (runtime/src/shared/conversation-channel.ts): the phone's own GitHub
// client, so the quota pause and the ETags apply, and the phone's writes (a secret gist created, files updated). Only the chef's
// messages are ever written from here (the channel's `post`).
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

export function transportOfPhoneChannel(call: CallGitHub, write: Write): Transport {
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
      // GitHub cuts a file over 1 MB (an attachment); the phone shows no attachment, and every text file is under 16 KiB.
      return {
        files: Object.fromEntries(Object.entries(files).flatMap(([name, file]) => (typeof object(file)?.content === "string" ? [[name, object(file)!.content as string]] : []))),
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
