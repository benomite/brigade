// The Codex adapter (engine/codex/): its stream, its command line, its credential; and the quota's end for Claude too.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { codex } from "../src/engine/codex/codex.ts";
import { claude } from "../src/engine/claude/claude.ts";
import { ENGINES, startAgent } from "../src/engine/index.ts";
import { masquerIdentifiants } from "../src/identifiants.ts";

const lines = (...events: object[]) => events.map((one) => JSON.stringify(one)).join("\n") + "\n";
const message = (text: string) => ({ type: "item.completed", item: { id: "i", type: "agent_message", text } });
const turn = (input: number, output: number) => ({ type: "turn.completed", usage: { input_tokens: input, cached_input_tokens: 1, output_tokens: output } });
const REQUEST = { role: "cook", calibration: { model: "gpt-5-codex", effort: "high" }, input: "SECRET INSTRUCTION", cwd: "/w", write: true, environment: {}, privateTemp: mkdtempSync(join(tmpdir(), "codex-req-")), relay: {}, sandbox: (command: string, args: string[]) => ({ commande: command, args }) } as const;

test("Codex's turns are read oldest first, a line cut in half is skipped, and the tokens are counted", () => {
  const stream = lines({ type: "thread.started", thread_id: "t" }, message("draft"), message("one"), turn(10, 5), message("two"), turn(3, 2)) + '{"type":"item.comp';
  assert.deepEqual(codex.readAnswers(stream), ["one", "two"]);
  assert.equal(codex.readQuota(stream), 20);
  assert.deepEqual(codex.readAnswers(lines(message("cut"))), ["cut"]);
});

test("a Codex stream that says its quota used up gives its end, as a date or as a wait", () => {
  const at = lines({ type: "turn.started" }, { type: "error", message: "You've hit your usage limit. Upgrade to Pro, or try again at Dec 16th, 2026 3:04 AM." });
  assert.equal(codex.readQuotaEnd(at), Date.parse("Dec 16, 2026 3:04 AM"));
  const wait = lines({ type: "turn.failed", error: { message: "You've hit your usage limit. Please try again in 2 hours 30 minutes." } });
  assert.equal(codex.readQuotaEnd(wait, 1000), 1000 + 9e6);
  assert.equal(codex.readQuotaEnd(lines(message("fine"), turn(1, 1))), null);
  assert.equal(codex.readQuotaEnd(lines({ type: "error", message: "network down" })), null);
});

test("a Claude stream that says its quota used up gives its end", () => {
  assert.equal(claude.readQuotaEnd(lines({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1800000000 } })), 1800000000000);
  assert.equal(claude.readQuotaEnd(lines({ type: "result", is_error: true, result: "Claude AI usage limit reached|1800000100" })), 1800000100000);
  assert.equal(claude.readQuotaEnd(lines({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1800000000 } })), null);
  assert.equal(claude.readQuotaEnd(lines({ type: "result", result: "ok" })), null);
});

test("Codex's input never reaches its command line, and both denied commands are refused", () => {
  const launch = startAgent({ ...codex, safeguards: claude.safeguards }, "codex", REQUEST);
  assert.equal(launch.input, "SECRET INSTRUCTION");
  assert.ok(!launch.args.join(" ").includes("SECRET"));
  assert.equal(launch.args.at(-1), "-");
  assert.ok(!launch.args.some((one) => one.includes("prefix_rule")));
  // The refusal is a `.rules` file of the agent's private CODEX_HOME, the place Codex loads its rules from.
  const file = join(launch.env.CODEX_HOME!, "rules", "brigade.rules");
  const rules = readFileSync(file, "utf8");
  assert.ok(rules.includes('prefix_rule(pattern=["gh", "pr", "merge"], decision="forbidden"'), rules);
  assert.ok(rules.includes('prefix_rule(pattern=["git", "push"], decision="forbidden"'), rules);
  // Where the Codex CLI is installed, it judges the file itself.
  if (spawnSync("codex", ["--version"]).status === 0) {
    for (const command of [["gh", "pr", "merge", "1"], ["git", "push"]]) {
      const out = spawnSync("codex", ["execpolicy", "check", "--rules", file, ...command], { encoding: "utf8" }).stdout;
      assert.equal(JSON.parse(out).decision, "forbidden", out);
    }
    assert.notEqual(JSON.parse(spawnSync("codex", ["execpolicy", "check", "--rules", file, "git", "status"], { encoding: "utf8" }).stdout).decision, "forbidden");
  }
  assert.ok(launch.args.includes("model_reasoning_effort=\"high\""));
  assert.equal(launch.args[launch.args.indexOf("--model") + 1], "gpt-5-codex");
});

test("Codex is not offered while its safeguards are missing", () => {
  assert.ok(!ENGINES.includes(codex));
  assert.throws(() => startAgent(codex, "codex", REQUEST), /cannot supply the safeguard/);
});

test("Codex's credential is read from its file at each launch, handed to that agent only, and masked", () => {
  const dir = mkdtempSync(join(tmpdir(), "codex-"));
  const file = join(dir, "key");
  const env = { BRIGADE_CODEX_CREDENTIAL_FILE: file, OPENAI_API_KEY: "sk-other-account-key", PATH: "/bin" };
  const start = () => startAgent({ ...codex, safeguards: claude.safeguards }, "codex", { ...REQUEST, environment: env, privateTemp: dir });
  assert.equal(codex.credentialVariable, "BRIGADE_CODEX_CREDENTIAL_FILE");
  assert.equal(codex.credentialFile(env), file);
  writeFileSync(file, "sk-first-key-12345678\n");
  assert.equal(start().env.CODEX_API_KEY, "sk-first-key-12345678");
  writeFileSync(file, "sk-second-key-12345678\n");
  const launch = start();
  assert.equal(launch.env.CODEX_API_KEY, "sk-second-key-12345678");
  assert.deepEqual([launch.env.OPENAI_API_KEY, launch.env.BRIGADE_CODEX_CREDENTIAL_FILE, launch.env.PATH], [undefined, undefined, "/bin"]);
  codex.retainCredential(env);
  assert.ok(!masquerIdentifiants("log sk-second-key-12345678 end").texte.includes("sk-second-key"));
  // A ChatGPT login goes to a private home, not to the environment.
  writeFileSync(file, '{"tokens":{"access_token":"access-token-abcdef"}}');
  const login = start();
  assert.equal(login.env.CODEX_API_KEY, undefined);
  assert.equal(readFileSync(join(login.env.CODEX_HOME!, "auth.json"), "utf8"), '{"tokens":{"access_token":"access-token-abcdef"}}');
  assert.ok(!masquerIdentifiants("x access-token-abcdef y").texte.includes("access-token-abcdef"));
  assert.ok(!existsSync(join(dir, "auth.json")));
});
