import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ownGistFile } from "../../src/account/github/own-gist-file.ts";

const FILE = "brigade-wanted.json";

function aGist(content: string | undefined) {
  const root = mkdtempSync(join(tmpdir(), "own-gist-file-"));
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "abc123" }));
  const calls: string[][] = [];
  const gist = { content, etag: 'W/"one"' };
  const gh = async (args: string[]) => {
    calls.push(args);
    if (args.includes(`If-None-Match: ${gist.etag}`)) throw new Error("gh api -i: gh: HTTP 304");
    const files = gist.content === undefined ? {} : { [FILE]: { content: gist.content } };
    return `HTTP/2.0 200 OK\r\nEtag: ${gist.etag}\r\n\r\n${JSON.stringify({ files })}`;
  };
  return { root, calls, gist, read: ownGistFile(root, gh, FILE) };
}

test("the station reads what the app asks of it in its own gist, again only under the gist's ETag, so an unchanged gist costs no counted call (#6707)", async () => {
  const one = aGist("asked");
  assert.equal(await one.read(), "asked");
  assert.deepEqual(one.calls[0], ["api", "-i", "/gists/abc123"]);
  assert.equal(await one.read(), "asked");
  assert.deepEqual(one.calls[1], ["api", "-i", "-H", 'If-None-Match: W/"one"', "/gists/abc123"]);
  Object.assign(one.gist, { content: "asked again", etag: 'W/"two"' });
  assert.equal(await one.read(), "asked again");
});

test("a station with no gist, or a gist with nothing asked, has nothing to take; a failed reading is said, not taken for an empty one (#6707)", async () => {
  const none = ownGistFile(mkdtempSync(join(tmpdir(), "own-gist-file-")), async () => assert.fail("no gist, no call"), FILE);
  assert.equal(await none(), undefined);
  assert.equal(await aGist(undefined).read(), undefined);
  const root = mkdtempSync(join(tmpdir(), "own-gist-file-"));
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "abc123" }));
  await assert.rejects(ownGistFile(root, async () => { throw new Error("gh api: HTTP 502"); }, FILE)(), /HTTP 502/);
});
