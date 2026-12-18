import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFilesOnBranch, type ClientOfTheFiles } from "../src/board-actions/write-files.ts";

type Commit = { sha: string; message: string; parent: string; paths: string[] };
// A fake code host: refs, commits, blobs; `breakOn` makes the Nth write of a kind answer a 5xx (after writing, or not).
function fakeHost(branches: Record<string, string>, options: { breakOn?: string; afterWriting?: boolean } = {}) {
  const commits = new Map<string, Commit>([["base0", { sha: "base0", message: "base", parent: "", paths: [] }]]);
  const blobs = new Map<string, string>();
  const refs = new Map(Object.entries(branches));
  let broken = options.breakOn;
  const writes: string[] = [];
  const client: ClientOfTheFiles = {
    lire: async (path) => {
      const ref = path.match(/\/git\/ref\/heads\/(.+)$/);
      if (ref) return refs.has(ref[1]!) ? { status: 200, data: { object: { sha: refs.get(ref[1]!) } } } : { status: 404, data: {} };
      const commit = commits.get(path.split("/commits/")[1]!);
      return commit ? { status: 200, data: { sha: commit.sha, message: commit.message, tree: { sha: `tree-${commit.sha}` } } } : { status: 404, data: {} };
    },
    ecrire: async (method, path, body) => {
      const kind = path.split("/git/")[1]!.split("/")[0]!;
      writes.push(`${method} ${kind}`);
      const b = body as Record<string, any>;
      const result = (): { status: number; data: unknown } => {
        if (kind === "blobs") { const sha = `blob${blobs.size}`; blobs.set(sha, b.content); return { status: 201, data: { sha } }; }
        if (kind === "trees") return { status: 201, data: { sha: JSON.stringify(b.tree.map((t: any) => t.path)) } };
        if (kind === "commits") { const sha = `c${commits.size}`; commits.set(sha, { sha, message: b.message, parent: b.parents[0], paths: JSON.parse(b.tree) }); return { status: 201, data: { sha } }; }
        if (method === "POST") { refs.set(b.ref.replace("refs/heads/", ""), b.sha); return { status: 201, data: {} }; }
        refs.set(path.split("/refs/heads/")[1]!, b.sha);
        return { status: 200, data: {} };
      };
      if (broken === kind) {
        broken = undefined;
        if (options.afterWriting) result();
        return { status: 502, data: {} };
      }
      return result();
    },
  };
  return { client, commits, refs, writes };
}
const file = (path: string, size = 3) => ({ path, bytes: new Uint8Array(size) });
const run = (host: ReturnType<typeof fakeHost>, files = [file("a.png"), file("b.png"), file("c.png")], epic?: number) => writeFilesOnBranch({ repository: "o/r", branch: "cook/1", ticket: 6011, epic, files, client: host.client });

test("3 files make one commit on the branch with exactly those 3 paths", async () => {
  const host = fakeHost({ "cook/1": "base0" });
  const done = await run(host);
  assert.ok("written" in done);
  const commit = host.commits.get(host.refs.get("cook/1")!)!;
  assert.deepEqual(commit.paths, ["a.png", "b.png", "c.png"]);
  assert.equal(commit.parent, "base0");
  assert.match(commit.message, /^#6011 — /);
  assert.equal(host.commits.size, 2);
});

test("a missing branch is created from main, or from epic/<n>, then written", async () => {
  const host = fakeHost({ main: "base0" });
  assert.ok("written" in (await run(host)));
  assert.equal(host.commits.get(host.refs.get("cook/1")!)!.parent, "base0");
  assert.equal(host.writes[0], "POST refs");
  const epic = fakeHost({ "epic/9": "base0" });
  assert.ok("written" in (await run(epic, undefined, 9)));
  assert.ok(epic.refs.has("cook/1"));
});

test("a 101 MB file is refused before any call and the message says 100 MB", async () => {
  const host = fakeHost({ "cook/1": "base0" });
  const calls: string[] = [];
  const client: ClientOfTheFiles = { lire: async (p) => (calls.push(p), host.client.lire(p)), ecrire: async (...a) => (calls.push("w"), host.client.ecrire(...a)) };
  const done = await writeFilesOnBranch({ repository: "o/r", branch: "cook/1", ticket: 6011, files: [file("big.png", 101 * 1024 * 1024)], client });
  assert.ok("refus" in done);
  assert.match(done.refus, /100 MB/);
  assert.equal(calls.length, 0);
});

test("a retry after a 5xx on the ref update does not create a second commit when the first landed", async () => {
  const host = fakeHost({ "cook/1": "base0" }, { breakOn: "refs", afterWriting: true });
  const first = await run(host);
  assert.ok("written" in first && first.already);
  const again = await run(host);
  assert.ok("written" in again && again.already);
  assert.equal(host.commits.size, 2);
});

test("after a 5xx where nothing landed, the answer says nothing was written and a retry writes once", async () => {
  const host = fakeHost({ "cook/1": "base0" }, { breakOn: "commits" });
  const first = await run(host);
  assert.ok("refus" in first && !first.uncertain);
  assert.equal(host.refs.get("cook/1"), "base0");
  assert.ok("written" in (await run(host)));
  assert.equal(host.commits.size, 2);
});
