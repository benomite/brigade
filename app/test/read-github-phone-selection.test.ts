// The phone reads a station's selection from its gist (#4510).
import assert from "node:assert/strict";
import { test } from "node:test";
import { readTheProjectsOfAccount } from "../src/account/read-github-phone.ts";
import type { AnswerGitHub } from "../src/account/board/client.ts";

test("the phone reads a station's selection from its gist: a well-formed one names its repositories, a malformed one none", async () => {
  const gists: Record<string, Record<string, string>> = {
    a1: { "brigade-selection.json": JSON.stringify({ brigade: "station-selection", format: 1, repositories: ["chef/parade"], updatedAt: "2026-11-02T00:00:00Z" }) },
    b2: { "brigade-selection.json": "{ not json" },
    c3: { "brigade-selection.json": JSON.stringify({ brigade: "station-selection", format: 1, repositories: ["chef/cantine", "not a repository"] }) },
  };
  const call = async (path: string): Promise<AnswerGitHub> => {
    if (path.startsWith("/gists?")) return { status: 200, data: Object.entries(gists).map(([id, files]) => ({ id, files })) };
    const files = gists[path.slice("/gists/".length)] ?? {};
    return { status: 200, data: { files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, { content }])) } };
  };
  assert.deepEqual(await readTheProjectsOfAccount(call), [{ nom: "parade", depot: "chef/parade" }]);
});
