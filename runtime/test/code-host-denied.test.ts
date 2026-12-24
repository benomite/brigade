// The commands an agent is denied come from its project's code host adapter; `git push` is denied on every host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deniedOn } from "../src/code-host/denied.ts";
import { argumentsClaude } from "../src/engine/claude/launch.ts";
import { rulesFile } from "../src/engine/codex/launch.ts";
import { CODE_HOSTS } from "../src/shared/providers.ts";

test("a cook is denied its own code host's merge command, and `git push` on every host", () => {
  const github = argumentsClaude({ model: "m", effort: "e" }, undefined, deniedOn("github"));
  assert.ok(github.includes("Bash(gh pr merge:*)") && !github.includes("Bash(glab mr merge:*)"));
  const gitlab = argumentsClaude({ model: "m", effort: "e" }, undefined, deniedOn("gitlab"));
  assert.ok(gitlab.includes("Bash(glab mr merge:*)") && !gitlab.includes("Bash(gh pr merge:*)"));
  assert.ok(rulesFile(deniedOn("gitlab")).includes('pattern=["glab", "mr", "merge"]'));
  for (const host of CODE_HOSTS) assert.ok(deniedOn(host).includes("git push"), host);
});
