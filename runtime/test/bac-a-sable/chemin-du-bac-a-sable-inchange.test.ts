// Le chemin du bac à sable reste celui d'avant, quand le mode restreint existe.
import assert from "node:assert/strict";
import { test } from "node:test";
import { configure } from "../../src/sandbox/configuration.ts";
import { inLocalSandbox, setUpSandbox, type LocalSandbox } from "../../src/sandbox/local.ts";
import { projectRules } from "../../src/sandbox/network.ts";

// brigade:guard
test("le chemin du bac à sable ne change pas : mêmes arguments que ceux que la configuration pose", () => {
  const args = ["-p", "x", "--permission-mode", "bypassPermissions", "--disallowedTools", "y"];
  const bac: LocalSandbox = { version: "2.1.300", home: "/Users/chef", caches: [], hotes: () => projectRules(["registry.npmjs.org"]) };
  const attendu = setUpSandbox(args, configure({ worktree: "/Users/chef/wt/12", caches: [], hotes: projectRules(["registry.npmjs.org"]), home: "/Users/chef", lit: [], brigade: false, services: undefined }));
  assert.deepEqual(inLocalSandbox(bac, args, "/Users/chef/wt/12"), attendu);
});
