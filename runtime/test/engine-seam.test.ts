// gates: compte runtime/src/ app/src/
// The engine is a replaceable service (#5760): Claude is started, and its token read, from the engine seam only
// (`runtime/src/engine/`, `app/src/engine/`). Any other file that names Claude's token or Claude Code's command line fails here,
// with the rule. `docs/seams.md` lists the gestures of the interface.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { engine, ENGINES, missingSafeguard, SAFEGUARDS, startAgent, type Engine, type Safeguard } from "../src/engine/index.ts";
import { launcherOf } from "../src/bac-a-sable/kitchen-launch.ts";
import { masquerIdentifiants } from "../src/identifiants.ts";
import { hiddenOf } from "../src/bac-a-sable/ticket-git.ts";

const RULES = [
  { what: "reads the engine's token", pattern: /CLAUDE_CODE_OAUTH_TOKEN|BRIGADE_CLAUDE_TOKEN_FILE|BRIGADE_ANTHROPIC_API_KEY_FILE|ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|engine\/claude\// },
  { what: "starts Claude", pattern: /--permission-mode|--setting-sources|--disallowedTools|--output-format|--append-system-prompt-file|--settings\b|--continue|--resume|BRIGADE_CLAUDE_BIN|\bclaude\b\s*,\s*\[\s*"(?:auth|setup-token|--version)"|\["--version"\]|\["setup-token"\]/ },
  { what: "reads Codex's credential", pattern: /CODEX_API_KEY|OPENAI_API_KEY|BRIGADE_CODEX_CREDENTIAL_FILE|engine\/codex\// },
  { what: "starts Codex", pattern: /--skip-git-repo-check|BRIGADE_CODEX_BIN|model_reasoning_effort|model_instructions_file|features\.codex_hooks|project_doc_max_bytes|"resume"\s*,\s*"--last"|\bexec\b\s*,\s*(?:\.\.\.[^,]*,\s*)?"--json"/ },
];
// Files that still start Claude or read its token themselves, to move behind the engine: the list only shrinks (a file that no
// longer matches must leave it). They are the sandbox's Claude settings (`bac-a-sable/`), the Max login of the station
// (`connexion-max/`, whose path the installer runs), and the app's own `claude` calls (sign-in, setup, first launch).
const LEGACY: string[] = [
  "reads the engine's token:runtime/src/connexion-max/connecter-cli.ts",
  "starts Claude:runtime/src/connexion-max/connecter.ts",
  "starts Claude:runtime/src/bac-a-sable/local.ts",
  "starts Claude:runtime/src/bac-a-sable/configuration.ts",
  "starts Claude:runtime/src/bac-a-sable/echappement.ts",
  "starts Claude:runtime/src/bac-a-sable/detection.ts",
  "starts Claude:app/src/serve-here.ts",
  "starts Claude:app/src/account/local-copy.ts",
  "starts Claude:app/src/prerequisites.ts",
  "starts Claude:app/src/first-launch.ts",
];

const comment = /^\s*(?:\/\/|\/\*|\*|#)/;
function sources(dir: string): string[] {
  try {
    return readdirSync(dir, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && /\.(?:ts|js|mjs|sh)$/.test(one.name)).map((one) => join(one.parentPath, one.name));
  } catch { return []; }
}

// The rule each file breaks, with its line; the files are named from `root`.
export function breaches(root: string, zones: string[], legacy: readonly string[] = []): string[] {
  const found: string[] = [];
  for (const file of zones.flatMap((zone) => sources(join(root, zone, "src")))) {
    const name = relative(root, file).split(sep).join("/");
    if (name.split("/").includes("engine")) continue;
    const lines = readFileSync(file, "utf8").split("\n");
    for (const rule of RULES) {
      if (legacy.includes(`${rule.what}:${name}`)) continue;
      const at = lines.findIndex((line) => !comment.test(line) && rule.pattern.test(line));
      if (at >= 0) found.push(`the engine seam is the one place that ${rule.what}: ${name}:${at + 1} — make it a gesture of the engine (engine/) and call that (docs/seams.md)`);
    }
  }
  return found;
}

const ZONES = ["runtime", "app"];
test("no file outside the engine seam starts Claude or reads its token", () => {
  const root = join(import.meta.dirname, "../..");
  assert.deepEqual(breaches(root, ZONES, LEGACY), []);
  const all = breaches(root, ZONES);
  for (const entry of LEGACY) assert.ok(all.some((one) => one.startsWith(`the engine seam is the one place that ${entry.split(":")[0]}: ${entry.split(":")[1]}:`)), `${entry} no longer matches: remove it from LEGACY`);
});

test("a new file outside the engine seam that starts Claude or reads its token fails, naming the rule; the same line inside the seam passes", () => {
  const dir = mkdtempSync(join(tmpdir(), "engine-seam-"));
  for (const [path, text] of [
    ["runtime/src/engine/claude/launch.ts", 'const a = ["--permission-mode"]; env.CLAUDE_CODE_OAUTH_TOKEN;\n'],
    ["runtime/src/new-feature.ts", '// --permission-mode is only a comment here\nconst token = env.CLAUDE_CODE_OAUTH_TOKEN;\n'],
    ["runtime/src/api-key.ts", 'const file = env.BRIGADE_ANTHROPIC_API_KEY_FILE;\n'],
    ["runtime/src/starts.ts", 'spawn(bin, ["-p", "--output-format", "stream-json"]);\n'],
    ["app/src/other.ts", 'const bin = process.env.BRIGADE_CLAUDE_BIN || "claude";\n'],
    ["app/src/second-start.ts", 'const args = ["--append-system-prompt-file", role, "--settings", json];\n'],
    ["runtime/src/engine/codex/launch.ts", 'const a = ["--skip-git-repo-check"]; env.CODEX_API_KEY;\n'],
    ["runtime/src/codex-start.ts", 'spawn(bin, ["exec", "--skip-git-repo-check"]);\n'],
    ["app/src/codex-key.ts", 'const key = env.OPENAI_API_KEY;\n'],
    ["app/src/codex-second.ts", 'const args = ["resume", "--last", "-c", "model_instructions_file=role.md"];\n'],
    ["app/src/clean.ts", 'await gh(["api", "user"]);\n'],
  ] as const) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  const rule = (one: string) => one.replace(/ — make it a gesture of the engine \(engine\/\) and call that \(docs\/seams\.md\)$/, "");
  assert.deepEqual(breaches(dir, ZONES).map(rule).sort(), [
    "the engine seam is the one place that reads Codex's credential: app/src/codex-key.ts:1",
    "the engine seam is the one place that reads the engine's token: runtime/src/api-key.ts:1",
    "the engine seam is the one place that reads the engine's token: runtime/src/new-feature.ts:2",
    "the engine seam is the one place that starts Claude: app/src/other.ts:1",
    "the engine seam is the one place that starts Claude: app/src/second-start.ts:1",
    "the engine seam is the one place that starts Claude: runtime/src/starts.ts:1",
    "the engine seam is the one place that starts Codex: app/src/codex-second.ts:1",
    "the engine seam is the one place that starts Codex: runtime/src/codex-start.ts:1",
  ]);
});

const without = (missing: Safeguard): Engine => ({ ...engine, name: "Fake", safeguards: Object.fromEntries(Object.entries(engine.safeguards).filter(([one]) => one !== missing)) });
const REQUEST = { role: "cook", calibration: { model: "sonnet", effort: "low" }, input: "x", cwd: "/w", write: true, environment: {}, relay: {}, sandbox: (command: string, args: string[]) => ({ commande: command, args }) } as const;

test("the engines that really run supply every safeguard; one that cannot supply one is refused, naming it", () => {
  for (const one of ENGINES) assert.equal(missingSafeguard(one), null, one.name);
  for (const safeguard of Object.keys(SAFEGUARDS) as Safeguard[]) {
    assert.match(missingSafeguard(without(safeguard)) as string, new RegExp(`^engine Fake cannot supply the safeguard "${safeguard}": `));
    assert.throws(() => startAgent(without(safeguard), "claude", REQUEST), new RegExp(`safeguard "${safeguard}"`));
    const launcher = launcherOf({ project: "demo", env: {}, binary: "claude", engines: [without(safeguard)] } as never);
    assert.match((launcher as { refused: string }).refused, new RegExp(`^no agent launched: engine Fake cannot supply the safeguard "${safeguard}"`));
  }
});

test("an agent starts through the interface: its command line is the adapter's, its sandbox wraps it, and its token never leaves its adapter", () => {
  const launch = startAgent(engine, "claude", { ...REQUEST, environment: { ANTHROPIC_API_KEY: "k", BRIGADE_X: "1", PATH: "/bin" }, relay: { HTTPS_PROXY: "http://127.0.0.1:1" }, sandbox: (command, args) => ({ commande: "wrap", args: [command, ...args] }) });
  assert.equal(launch.command, "wrap");
  assert.equal(launch.args[0], "claude");
  assert.ok(launch.args.includes("--setting-sources"));
  assert.equal(launch.input, "x");
  assert.deepEqual([launch.env.ANTHROPIC_API_KEY, launch.env.BRIGADE_X, launch.env.PATH, launch.env.HTTPS_PROXY], [undefined, undefined, "/bin", "http://127.0.0.1:1"]);
});

test("the engine reads an agent's answer and its quota from its stream", () => {
  const stream = [{ type: "result", result: "one", usage: { input_tokens: 5, output_tokens: 7 } }, { type: "result", result: "two", usage: { input_tokens: 1, cache_creation_input_tokens: 2 } }].map((one) => JSON.stringify(one)).join("\n") + "\n{cut";
  assert.deepEqual(engine.readAnswers(stream), ["one", "two"]);
  assert.equal(engine.readQuota(stream), 15);
});

test("an agent on Claude with the API key gets the key and never the subscription token, and the other way round; the key is masked and not on a command line", () => {
  const dir = mkdtempSync(join(tmpdir(), "engine-api-"));
  const keyFile = join(dir, "api-key"), tokenFile = join(dir, "token");
  const KEY = "sk-ant-api03-the-machines-key-0123456789", TOKEN = "sk-ant-oat01-the-subscription-token-0123456789";
  writeFileSync(keyFile, `${KEY}\n`, { mode: 0o600 });
  writeFileSync(tokenFile, `${TOKEN}\n`, { mode: 0o600 });
  const environment = { PATH: "/bin", ANTHROPIC_API_KEY: "ambient", CLAUDE_CODE_OAUTH_TOKEN: "ambient-token", BRIGADE_ANTHROPIC_API_KEY_FILE: keyFile, BRIGADE_CLAUDE_TOKEN_FILE: tokenFile };
  const api = ENGINES.find((one) => one.id === "claude-api-key") as Engine;
  const withKey = startAgent(api, "claude", { ...REQUEST, environment });
  assert.equal(withKey.env.ANTHROPIC_API_KEY, KEY);
  assert.equal(withKey.env.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(withKey.args.some((one) => one.includes(KEY)), false);
  assert.equal(withKey.args.includes("--setting-sources"), true);
  assert.equal(masquerIdentifiants(`stream ${KEY} end`).texte.includes(KEY), false);
  const withToken = startAgent(engine, "claude", { ...REQUEST, environment });
  assert.equal(withToken.env.CLAUDE_CODE_OAUTH_TOKEN, TOKEN);
  assert.equal(withToken.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(api.credentialFile(environment), keyFile);
  assert.throws(() => startAgent(api, "claude", { ...REQUEST, environment: { PATH: "/bin" } }), /no key/);
  assert.deepEqual(hiddenOf({ ...environment, BRIGADE_SANDBOX_HIDDEN: "" }).filter((one) => one.endsWith("api-key")), [realpathSync.native(keyFile)]);
});
