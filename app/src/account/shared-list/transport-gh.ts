// The desktop transport of the shared list gist: the device's own `gh`, as `app/src/stations/github.ts` does.
import { execFile } from "node:child_process";
import type { Reading, Transport } from "../../shared-list/gist.ts";

const BY_PAGE = 100;
const PAGES_MAX = 30;

type Answer = { status: number; head: string; body: string };

export function transportOfGh(settings: { gh: string; delayMs: number }): Transport & { repositoryId(repository: string): Promise<string | null> } {
  // `gh api -i` writes the status and headers; it exits non-zero on a 304 or an error, and the status is read in its output.
  const call = (args: string[], entry?: unknown): Promise<Answer> =>
    new Promise((resolve, reject) => {
      const child = execFile(settings.gh, ["api", "-i", ...args], { windowsHide: true, timeout: settings.delayMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } }, (error, output, errors) => {
        const end = output.search(/\r?\n\r?\n/);
        const head = end === -1 ? output : output.slice(0, end);
        const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(head)?.[1]);
        if (status === 304 || status === 404 || error === null) return resolve({ status, head, body: end === -1 ? "" : output.slice(end).replace(/^\r?\n\r?\n/, "") });
        reject(new Error(errors.trim().split("\n").at(-1) || error.message));
      });
      child.stdin?.on("error", () => {});
      child.stdin?.end(entry === undefined ? "" : JSON.stringify(entry));
    });

  return {
    // GitHub's numeric ID of `<owner>/<name>`, or `null` when GitHub does not say (no access, not found).
    async repositoryId(repository) {
      if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) return null;
      const answer = await call([`/repos/${repository}`]);
      const id = answer.status === 404 ? undefined : (JSON.parse(answer.body) as { id?: unknown }).id;
      return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
    },
    async list() {
      const gists: Array<{ id: string; createdAt: string; fileNames: string[] }> = [];
      for (let page = 1; page <= PAGES_MAX; page++) {
        const found = JSON.parse((await call([`/gists?per_page=${BY_PAGE}&page=${page}`])).body) as Array<{ id?: unknown; created_at?: unknown; files?: Record<string, unknown> }>;
        if (!Array.isArray(found)) throw new Error("the list of your gists is not what GitHub returns");
        for (const { id, created_at, files } of found) {
          if (typeof id === "string" && files !== undefined) gists.push({ id, createdAt: typeof created_at === "string" ? created_at : "", fileNames: Object.keys(files) });
        }
        if (found.length < BY_PAGE) break;
      }
      return gists;
    },
    async read(id, etag): Promise<Reading | null> {
      const answer = await call([...(etag === null ? [] : ["-H", `If-None-Match: ${etag}`]), `/gists/${encodeURIComponent(id)}`]);
      if (answer.status === 304) return { notModified: true };
      if (answer.status === 404) return null;
      const files = (JSON.parse(answer.body) as { files?: Record<string, { content?: unknown } | null> }).files ?? {};
      return {
        files: Object.fromEntries(Object.entries(files).flatMap(([name, file]) => (typeof file?.content === "string" ? [[name, file.content]] : []))),
        etag: /^etag:\s*(.+?)\s*$/im.exec(answer.head)?.[1] ?? null,
      };
    },
    async create(files) {
      const answer = await call(["-X", "POST", "/gists", "--input", "-"], { public: false, files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      const id = (JSON.parse(answer.body) as { id?: unknown }).id;
      if (typeof id !== "string") throw new Error("GitHub did not return the new gist's ID");
      return id;
    },
    async update(id, files) {
      const answer = await call(["-X", "PATCH", `/gists/${encodeURIComponent(id)}`, "--input", "-"], { files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) });
      if (answer.status === 404) throw new Error("the shared list gist is no longer on GitHub");
    },
  };
}
