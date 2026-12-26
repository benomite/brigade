import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { AGENTS_LIST, agentsAt, unnamedRemovedAgents } from "../src/repositories/removed-agents.ts";
import { gitCli as makeGit } from "../src/shared/worktree-git.ts";

const gitCli = makeGit(process.env, "");
const root = join(import.meta.dirname, "..", "..");
// A repository whose `main` has the given agents (the list and their prompts); `after` rewrites it on a `pr` branch.
function repo(before: string[], after: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "removed-agents-"));
  const sh = (...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" });
  const write = (names: string[]) => {
    rmSync(join(dir, "agents"), { recursive: true, force: true });
    mkdirSync(join(dir, "agents", "kitchen"), { recursive: true });
    writeFileSync(join(dir, AGENTS_LIST), JSON.stringify({ agents: names.map((name) => ({ name, prompt: `agents/kitchen/${name}.md` })) }));
    for (const name of names) writeFileSync(join(dir, "agents", "kitchen", `${name}.md`), name);
  };
  sh("init", "-b", "main"); write(before); sh("add", "-A"); sh("commit", "-m", "base");
  sh("checkout", "-b", "pr"); write(after); sh("add", "-A"); sh("commit", "-m", "pr", "--allow-empty");
  return { dir, check: (description: string) => unnamedRemovedAgents(gitCli, dir, "main", "pr", async () => description) };
}

test("a PR that removes an agent and does not name it is refused, naming the agent: the #4499 case, the closer gone (#5673)", async () => {
  const { dir, check } = repo(["cook", "pass", "closer"], ["cook", "pass"]);
  assert.deepEqual(await check("Delete the old runtime. The cook and the pass keep working."), ["closer"]);
  rmSync(dir, { recursive: true });
});

test("a PR that removes an agent and names it in its description is not refused (#5673)", async () => {
  const { dir, check } = repo(["cook", "closer"], ["cook"]);
  assert.deepEqual(await check("Removes the `closer`: its work moved to the pass."), []);
  rmSync(dir, { recursive: true });
});

test("a PR that removes no agent is unaffected, even when it adds one (#5673)", async () => {
  const { dir, check } = repo(["cook", "pass"], ["cook", "pass", "closer"]);
  assert.deepEqual(await check(""), []);
  assert.deepEqual(await agentsAt(gitCli, dir, "pr"), ["cook", "pass", "closer"]);
  rmSync(dir, { recursive: true });
});

test("an agent whose prompt is deleted but still listed counts as gone, and a name inside another word does not name it (#5673)", async () => {
  const { dir, check } = repo(["cook", "pass"], ["cook", "pass"]);
  execFileSync("git", ["rm", "-q", "agents/kitchen/pass.md"], { cwd: dir });
  execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "rm"], { cwd: dir });
  assert.deepEqual(await check("Removes bypassed code"), ["pass"]);
  rmSync(dir, { recursive: true });
});

test("the list names every role prompt of agents/kitchen, and each listed prompt exists (#5673)", () => {
  const list = JSON.parse(readFileSync(join(root, AGENTS_LIST), "utf8")) as { agents: Array<{ name: string; prompt?: string; module?: string }>; fragments: string[] };
  const known = new Set([...list.agents.flatMap((agent) => (agent.prompt ? [agent.prompt] : [])), ...list.fragments]);
  for (const file of readdirSync(join(root, "agents", "kitchen"))) assert.ok(known.has(`agents/kitchen/${file}`), `agents/kitchen/${file} is neither an agent nor a fragment: add it to ${AGENTS_LIST}`);
  for (const path of known) assert.ok(readdirSync(dirname(join(root, path))).includes(path.split("/").pop() as string), `${path} is listed in ${AGENTS_LIST} but missing`);
  for (const agent of list.agents) if (agent.module) assert.ok(existsSync(join(root, agent.module)), `${agent.module} is listed in ${AGENTS_LIST} but missing`);
  for (const kind of ["cook", "pass", "manager", "supervisor", "closer"]) assert.ok(list.agents.some((agent) => agent.name === kind), `the kitchen launches ${kind}: list it`);
});

test("the description is read only when an agent is gone: a PR that removes none makes no GitHub call (#5673)", async () => {
  const { dir } = repo(["cook", "pass"], ["cook", "pass", "closer"]);
  let reads = 0;
  assert.deepEqual(await unnamedRemovedAgents(gitCli, dir, "main", "pr", async () => (reads++, "")), []);
  assert.equal(reads, 0);
  rmSync(dir, { recursive: true });
});

test("deleting the real runtime/src/closing/closer.ts without naming the closer is refused; naming it passes (#5696)", async () => {
  const dir = mkdtempSync(join(tmpdir(), "removed-agents-"));
  const sh = (...args: string[]) => execFileSync("git", ["-c", "user.email=s@s", "-c", "user.name=s", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "pipe" });
  mkdirSync(join(dir, "agents"), { recursive: true });
  mkdirSync(join(dir, "runtime", "src", "closing"), { recursive: true });
  writeFileSync(join(dir, AGENTS_LIST), readFileSync(join(root, AGENTS_LIST)));
  writeFileSync(join(dir, "runtime", "src", "closing", "closer.ts"), readFileSync(join(root, "runtime", "src", "closing", "closer.ts")));
  const list = JSON.parse(readFileSync(join(root, AGENTS_LIST), "utf8")) as { agents: Array<{ prompt?: string }> };
  for (const { prompt } of list.agents) if (prompt) { mkdirSync(join(dir, dirname(prompt)), { recursive: true }); writeFileSync(join(dir, prompt), "x"); }
  sh("init", "-b", "main"); sh("add", "-A"); sh("commit", "-m", "base");
  sh("checkout", "-b", "pr"); sh("rm", "-q", "runtime/src/closing/closer.ts"); sh("commit", "-m", "rm closer");
  const check = (description: string) => unnamedRemovedAgents(gitCli, dir, "main", "pr", async () => description);
  assert.deepEqual(await check("Delete the old runtime."), ["closer"]);
  assert.deepEqual(await check("Removes the closer."), []);
  rmSync(dir, { recursive: true });
});
