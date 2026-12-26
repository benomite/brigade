// The station's transport of the conversation channel (shared/conversation-channel.ts): the station's own `gh` against the gists API,
// the same calls the computer's transport makes, and the contract the channel asks for — every file's whole content (a file GitHub cuts
// is read from its `raw_url`) and GitHub's `truncated` flag for a gist of more than 300 files.
import { execFile } from "../../shared/sans-invite.ts";
import type { GistSummary, Reading, Transport } from "../../shared/conversation-channel.ts";

const BY_PAGE = 100;
const PAGES_MAX = 30;
export type Answer = { status: number; head: string; body: string };
// One call of `gh api -i`: the status, the headers and the body. `entry` goes to the standard input as JSON.
export type Call = (args: string[], entry?: unknown) => Promise<Answer>;

export function callOfGh(gh: string, env: NodeJS.ProcessEnv, delayMs = 60_000): Call {
  return (args, entry) =>
    new Promise((resolve, reject) => {
      // `gh api -i` writes the status and headers; it exits non-zero on a 304 or an error, and the status is read in its output.
      const child = execFile(gh, ["api", "-i", ...args], { timeout: delayMs, maxBuffer: 64 * 1024 * 1024, env: { ...env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } }, (error, output, errors) => {
        const end = output.search(/\r?\n\r?\n/);
        const head = end === -1 ? output : output.slice(0, end);
        const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1]);
        if (status === 304 || status === 404 || error === null) return resolve({ status, head, body: end === -1 ? "" : output.slice(end).replace(/^\r?\n\r?\n/, "") });
        reject(new Error(errors.trim().split("\n").at(-1) || error.message));
      });
      child.stdin?.on("error", () => {});
      child.stdin?.end(entry === undefined ? "" : JSON.stringify(entry));
    });
}

type RawFile = { content?: unknown; truncated?: unknown; raw_url?: unknown } | null;
const json = (text: string): unknown => JSON.parse(text);

export function gistTransport(call: Call, rawText: (url: string) => Promise<string>): Transport & { repositoryId(repository: string): Promise<string | null> } {
  return {
    // GitHub's numeric ID of `<owner>/<name>`, or `null` when GitHub does not say.
    async repositoryId(repository) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) return null;
      const answer = await call([`/repos/${repository}`]);
      const id = answer.status === 404 ? undefined : (json(answer.body) as { id?: unknown }).id;
      return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
    },
    async list() {
      const gists: GistSummary[] = [];
      for (let page = 1; page <= PAGES_MAX; page++) {
        const found = json((await call([`/gists?per_page=${BY_PAGE}&page=${page}`])).body) as Array<{ id?: unknown; created_at?: unknown; files?: Record<string, unknown> }>;
        if (!Array.isArray(found)) throw new Error("the list of your gists is not what GitHub returns");
        for (const { id, created_at, files } of found) if (typeof id === "string" && files !== undefined) gists.push({ id, createdAt: typeof created_at === "string" ? created_at : "", fileNames: Object.keys(files) });
        if (found.length < BY_PAGE) break;
      }
      return gists;
    },
    async read(id, etag): Promise<Reading | null> {
      const answer = await call([...(etag === null ? [] : ["-H", `If-None-Match: ${etag}`]), `/gists/${encodeURIComponent(id)}`]);
      if (answer.status === 304) return { notModified: true };
      if (answer.status === 404) return null;
      const gist = json(answer.body) as { files?: Record<string, RawFile>; truncated?: unknown };
      const files: Record<string, string> = {};
      for (const [name, file] of Object.entries(gist.files ?? {})) {
        if (file === null) continue;
        if (file.truncated === true && typeof file.raw_url === "string") files[name] = await rawText(file.raw_url);
        else if (typeof file.content === "string") files[name] = file.content;
      }
      return { files, etag: /^etag:\s*(.+?)\s*$/im.exec(answer.head)?.[1] ?? null, truncated: gist.truncated === true };
    },
    async create(files) {
      const answer = await call(["-X", "POST", "/gists", "--input", "-"], { public: false, files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      const id = (json(answer.body) as { id?: unknown }).id;
      if (typeof id !== "string") throw new Error("GitHub did not return the new gist's ID");
      return id;
    },
    async update(id, files) {
      const answer = await call(["-X", "PATCH", `/gists/${encodeURIComponent(id)}`, "--input", "-"], { files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      if (answer.status === 404) throw new Error("the conversation gist is no longer on GitHub");
    },
  };
}

// A file GitHub cut, read whole from its address: the gist is secret, its address is the key.
export async function rawByFetch(url: string): Promise<string> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!answer.ok) throw new Error(`GitHub gave no content for ${new URL(url).pathname.split("/").at(-1)}: HTTP ${answer.status}`);
  return answer.text();
}
