// The commands an agent is denied come from its project's code host adapter; `git push` is denied on every host.
import assert from "node:assert/strict";
import { test } from "node:test";
import { deniedOn } from "../src/code-host/denied.ts";
import { claude } from "../src/engine/claude/claude.ts";
import { codex } from "../src/engine/codex/codex.ts";
import { startAgent } from "../src/engine/index.ts";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CODE_HOSTS } from "../src/shared/providers.ts";

const REQUEST = { role: "cook", calibration: { model: "m", effort: "e" }, input: "x", cwd: "/w", write: true, environment: {}, relay: {}, sandbox: (command: string, args: string[]) => ({ commande: command, args }) } as const;
const claudeArgs = (host: string) => startAgent(claude, "claude", { ...REQUEST, denied: deniedOn(host) }).args.join(" ");
const codexRules = (host: string) => {
  const launch = startAgent(codex, "codex", { ...REQUEST, privateTemp: mkdtempSync(join(tmpdir(), "denied-")), denied: deniedOn(host) });
  return readFileSync(join(launch.env.CODEX_HOME!, "rules", "brigade.rules"), "utf8");
};

test("a cook is denied its own code host's merge command and not the other's, whatever the engine", () => {
  assert.ok(claudeArgs("github").includes("Bash(gh pr merge:*)") && !claudeArgs("github").includes("Bash(glab mr merge:*)"));
  assert.ok(claudeArgs("gitlab").includes("Bash(glab mr merge:*)") && !claudeArgs("gitlab").includes("Bash(gh pr merge:*)"));
  assert.ok(codexRules("github").includes('pattern=["gh", "pr", "merge"]') && !codexRules("github").includes('"glab"'));
  assert.ok(codexRules("gitlab").includes('pattern=["glab", "mr", "merge"]') && !codexRules("gitlab").includes('"gh"'));
});

test("`git push` is denied on every host, and a cook with no host declared is denied nothing more", () => {
  for (const host of CODE_HOSTS) assert.ok(claudeArgs(host).includes("Bash(git push:*)") && codexRules(host).includes('pattern=["git", "push"]'), host);
  assert.ok(startAgent(claude, "claude", REQUEST).args.join(" ").includes("Bash(git push:*)"));
});
