// macOS (#5219): the pass reads its repository and writes nowhere — not in it, not in the cook's folder, not in the clone.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dansLeBacASableLocal, type BacASableLocal } from "../../src/bac-a-sable/local.ts";
import { argumentsClaude } from "../../src/engine/claude/launch.ts";

const BAC: BacASableLocal = { version: "2.1.300", home: "/Users/chef", caches: ["/Users/chef/.cache/projet"], hotes: () => [] };

test("a launch that reads writes in no folder: no folder is writable and no edit is allowed", () => {
  const args = dansLeBacASableLocal(BAC, argumentsClaude({ model: "opus", effort: "medium" }), "/Users/chef/wt/review-1-github", [], false, false);
  const settings = JSON.parse(args[args.indexOf("--settings") + 1] as string);
  assert.deepEqual(settings.sandbox.filesystem.allowWrite, []);
  assert.deepEqual(settings.permissions.allow.filter((rule: string) => rule.startsWith("Edit(")), []);
  // The cook of the same folder, for contrast, writes in it.
  const writing = dansLeBacASableLocal(BAC, argumentsClaude({ model: "sonnet", effort: "low" }), "/Users/chef/wt/1-github");
  const cook = JSON.parse(writing[writing.indexOf("--settings") + 1] as string);
  assert.ok(cook.sandbox.filesystem.allowWrite.includes("/Users/chef/wt/1-github"));
});
