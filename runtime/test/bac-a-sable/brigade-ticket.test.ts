// A ticket that names a `.claude/brigade/` file authorizes its cook to write it (#6057); the cook's sandbox is then the setup one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { authorizesBrigade } from "../../src/bac-a-sable/brigade-ticket.ts";
import { configurer } from "../../src/bac-a-sable/configuration.ts";
import { dansLeBacASableLocal } from "../../src/bac-a-sable/local.ts";
import { argumentsClaude } from "../../src/engine/claude/launch.ts";

test("a ticket naming a file of .claude/brigade/ authorizes it, any other ticket does not", () => {
  assert.equal(authorizesBrigade("Edit `.claude/brigade/worktree-setup.sh`."), true);
  assert.equal(authorizesBrigade("the chef authorized .claude/brigade/gates.sh for this ticket"), true);
  for (const ticket of ["Edit `runtime/src/x.ts`.", "Edit .claude/settings.json", "the folder .claude/brigade/ alone", "x.claude/brigade/gates.sh", ""]) assert.equal(authorizesBrigade(ticket), false, ticket);
});

test("the sandbox of a cook whose ticket authorizes it opens .claude/brigade/ through the hook, in default mode; otherwise dontAsk", () => {
  const bac = { version: "2.1.300", home: "/Users/chef", caches: [], hotes: () => [] };
  const args = argumentsClaude({ model: "sonnet", effort: "low" });
  const mode = (a: string[]) => a[a.indexOf("--permission-mode") + 1];
  assert.equal(mode(dansLeBacASableLocal(bac, args, "/w/t", [], true)), "default");
  assert.equal(mode(dansLeBacASableLocal(bac, args, "/w/t", [], false)), "dontAsk");
  assert.ok(configurer({ worktree: "/w/t", caches: [], hotes: [], home: "/Users/chef", brigade: true }).reglages.hooks.PermissionRequest);
});
