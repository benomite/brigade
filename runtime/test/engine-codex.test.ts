// The Codex adapter (engine/codex/): its stream, its command line, its credential; and the quota's end for Claude too.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { codex, codexFor, versionOf } from "../src/engine/codex/codex.ts";
import { claude } from "../src/engine/claude/claude.ts";
import { ENGINES, missingSafeguard, SAFEGUARDS, startAgent } from "../src/engine/index.ts";
import { deniedOn } from "../src/code-host/denied.ts";
import { launcherOf } from "../src/launch/kitchen-launch.ts";
import { masquerIdentifiants } from "../src/relay/identifiants.ts";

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
  const launch = startAgent(codex, "codex", { ...REQUEST, denied: deniedOn("github") });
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

const station = { version: "codex-cli 0.50.1", platform: "linux", enclosure: true } as const;
const launchOf = () => startAgent(codexFor(station), "codex", { ...REQUEST, relay: { HTTPS_PROXY: "http://127.0.0.1:9" }, environment: { HOME: "/home/chef", PATH: "/bin", OPENAI_API_KEY: "sk-account" } });

test("Codex is offered, and supplies the three safeguards", () => {
  assert.ok(ENGINES.includes(codex));
  assert.equal(missingSafeguard(codex), null);
  assert.equal(missingSafeguard(codexFor(station)), null);
});

test("isolation: Codex runs inside the sandbox it is handed and loads nothing of the machine's account", () => {
  const launch = startAgent(codex, "codex", { ...REQUEST, sandbox: (command, args) => ({ commande: "bwrap", args: [command, ...args] }), environment: { HOME: "/home/chef", CODEX_HOME: "/home/chef/.codex" } });
  assert.equal(launch.command, "bwrap");
  assert.equal(launch.args[0], "codex");
  assert.notEqual(launch.env.CODEX_HOME, "/home/chef/.codex");
  assert.ok(launch.env.CODEX_HOME!.startsWith(REQUEST.privateTemp));
  assert.deepEqual(readdirSync(launch.env.CODEX_HOME!).sort(), ["rules"]);
  assert.throws(() => startAgent(codex, "codex", { ...REQUEST, privateTemp: undefined }), /private temporary root/);
});

test("network-filter: Codex's traffic leaves through the relay only, and no key of another account reaches it", () => {
  const launch = launchOf();
  assert.equal(launch.env.HTTPS_PROXY, "http://127.0.0.1:9");
  assert.equal(launch.env.OPENAI_API_KEY, undefined);
  assert.ok(!launch.args.some((one) => /network_access=true/.test(one)));
});

test("trusted-text: Codex reads nothing but its input (no AGENTS.md, MCP server, hook, plugin, memory or skill)", () => {
  const launch = launchOf();
  for (const one of ["project_doc_max_bytes=0", "mcp_servers={}", "features.codex_hooks=false", "features.plugins=false", "features.memories=false", "skills.bundled.enabled=false", "skills.include_instructions=false"]) assert.ok(launch.args.includes(one), one);
  assert.equal(launch.args.at(-1), "-");
  assert.ok(!launch.args.join(" ").includes("SECRET"));
});

test("a station whose Codex setup cannot supply a safeguard cooks nothing: the real launch probes it and refuses in missingSafeguard's words", () => {
  const mac = { plateforme: "darwin", existe: () => true, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => "/private/var/folders/xy/T" };
  const place = (probes: object, version: string | null) => ({ project: "demo", env: { HOME: "/Users/chef" }, binary: "claude", engines: [codex], probes, codexVersion: () => version, state: "/s", clone: "/c", worktrees: "/w", hosts: () => [], portOf: () => null });
  const refused = (probes: object, version: string | null) => (launcherOf(place(probes, version) as never) as { refused?: string }).refused;
  const why = (setup: Parameters<typeof codexFor>[0], safeguard: "isolation" | "network-filter") => `no agent launched: engine Codex cannot supply the safeguard "${safeguard}": ${SAFEGUARDS[safeguard]}`;
  // Linux without a sandbox to enter (BRIGADE_SANDBOX_BIN unset): isolation is missing.
  assert.equal(refused({ plateforme: "linux" }, "codex-cli 0.50.1"), why(station, "isolation"));
  // macOS: Codex's own Seatbelt profile is not written, so isolation is missing even with a usable sandbox.
  assert.equal(refused(mac, "codex-cli 0.50.1"), why(station, "isolation"));
  // A CLI too old or mute on `--version` loses the network filter (isolation is checked first, so give it a sandbox: on macOS it is still lost,
  // so the refusal names isolation; the codexFor unit below names the rest).
  for (const version of ["codex-cli 0.20.0", null]) {
    const engine = codexFor({ ...station, version });
    assert.equal(missingSafeguard(engine), why(station, "network-filter").slice("no agent launched: ".length));
    assert.throws(() => startAgent(engine, "codex", REQUEST), /safeguard "network-filter"/);
  }
  assert.equal(versionOf("/nonexistent/codex"), null);
});

test("Codex's credential is read from its file at each launch, handed to that agent only, and masked", () => {
  const dir = mkdtempSync(join(tmpdir(), "codex-"));
  const file = join(dir, "key");
  const env = { BRIGADE_CODEX_CREDENTIAL_FILE: file, OPENAI_API_KEY: "sk-other-account-key", PATH: "/bin" };
  const start = () => startAgent(codex, "codex", { ...REQUEST, environment: env, privateTemp: dir });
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
