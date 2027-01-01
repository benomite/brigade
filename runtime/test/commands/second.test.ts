import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { CONTEXT_WITHOUT_VUE } from "../../../app/src/second/blockage-of-second.ts";
import { ROLE_OF_SECOND, type Hooks } from "../../../app/src/second/launch.ts";
import { startTheSecond, type Start } from "../../commands/second.ts";
import { repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

const SKIP = posixOnly("the doubles of `gh`, `claude` and `codex` are #!/bin/sh scripts");
const REPOSITORY = "acme/mirrorlab";

type Launched = { command: string; args: string[]; folder: string; env: NodeJS.ProcessEnv };
type Station = { dir: string; clone: string; bin: string; env: NodeJS.ProcessEnv; said: string[]; start: (project: string) => Promise<{ code: number; launched: Launched[] }> };

const script = (path: string, body: string) => {
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
};

function station(t: TestContext, options: { engine?: "codex"; loggedIn?: boolean; withoutGh?: boolean; allowed?: string[] } = {}): Station {
  const dir = repertoireTemporaire(t);
  const clone = join(dir, "mirrorlab", "depot");
  const bin = join(dir, "bin");
  mkdirSync(clone, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(dir, "kitchen"), { recursive: true });
  writeFileSync(join(dir, "kitchen", "projects"), `mirrorlab ${REPOSITORY} main\n`);
  if (options.allowed !== undefined) {
    mkdirSync(join(clone, ".brigade"), { recursive: true });
    writeFileSync(join(clone, ".brigade", "kitchen.json"), JSON.stringify({ engines: options.allowed }));
  }
  script(join(bin, "gh"), 'case "$1 $2" in "api user") echo acme-chef ;; *) echo "[]" ;; esac');
  script(join(bin, "claude"), `[ "$1" = auth ] && { echo '{"loggedIn": ${options.loggedIn ?? true}}'; exit 0; }\nexit 0`);
  script(join(bin, "codex"), `[ "$1 $2" = "login status" ] && exit ${options.loggedIn === false ? 1 : 0}\nexit 0`);
  const settings = join(dir, "station-settings.json");
  writeFileSync(settings, JSON.stringify(options.engine === undefined ? {} : { engine: "codex" }));
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    BRIGADE_STATION_DIR: dir,
    BRIGADE_STATION_SETTINGS: settings,
    BRIGADE_GH_BIN: options.withoutGh === true ? join(bin, "gh-absent") : join(bin, "gh"),
    BRIGADE_CLAUDE_BIN: join(bin, "claude"),
    BRIGADE_CODEX_BIN: join(bin, "codex"),
    HOME: dir,
  };
  const said: string[] = [];
  const start = async (project: string) => {
    const launched: Launched[] = [];
    const code = await startTheSecond({ stationDir: dir, project, env, home: dir, node: process.execPath, say: (line) => said.push(line), run: async (command, args, folder, runEnv) => (launched.push({ command, args, folder, env: runEnv }), 0) } satisfies Start);
    return { code, launched };
  };
  return { dir, clone, bin, env, said, start };
}

const hooksOf = (args: string[]): Hooks => (JSON.parse(args[args.indexOf("--settings") + 1] ?? "{}") as { hooks: Hooks }).hooks;
const commandsOf = (hooks: Hooks, event: string): string[] => (hooks[event] ?? []).flatMap((hook) => hook.hooks.map((one) => one.command));
const play = (command: string, cwd: string, env: NodeJS.ProcessEnv, input = "") => spawnSync("sh", ["-c", command], { cwd, env, input, encoding: "utf8" });
const contextOf = (output: string): string => (JSON.parse(output) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext;

describe("a station runs the second of a project it serves", { skip: SKIP }, () => {
  test("the engine starts in the project's checkout with the computer's role in its system prompt", async (t) => {
    const { start, clone, bin } = station(t);
    const { code, launched } = await start("mirrorlab");
    assert.equal(code, 0);
    assert.equal(launched.length, 1);
    const [run] = launched as [Launched];
    assert.equal(run.command, join(bin, "claude"));
    assert.equal(run.folder, clone);
    const role = run.args[run.args.indexOf("--append-system-prompt-file") + 1];
    assert.equal(role, ROLE_OF_SECOND);
    assert.match(readFileSync(role ?? "", "utf8"), /^You are \*\*the second\*\*/);
    assert.deepEqual(run.args.slice(0, 1), ["--continue"]);
  });

  test("its first context holds the project's queue as the computer's second reads it, and its parking command", async (t) => {
    const { start, clone, env } = station(t);
    const { launched } = await start("mirrorlab");
    const hooks = hooksOf(launched[0]?.args ?? []);
    const commands = commandsOf(hooks, "SessionStart");
    assert.equal(commands.length, 3, "the queue, the parking command, the gestures command");
    const contexts = commands.map((command) => contextOf(play(command, clone, env).stdout));
    assert.match(contexts[0] ?? "", /^The project's queue, read by the app at the start of this session/);
    assert.match(contexts[0] ?? "", new RegExp(`on ${REPOSITORY}\\.`));
    assert.match(contexts[0] ?? "", /nothing awaits the chef/i);
    assert.match(contexts[1] ?? "", new RegExp(`parking\\.ts' park ${REPOSITORY}#<n>`));
  });

  test("in that session, the parking command parks a ticket of the project as the computer's second does", async (t) => {
    const { start, clone, env, dir } = station(t);
    const { launched } = await start("mirrorlab");
    const [, parking] = commandsOf(hooksOf(launched[0]?.args ?? []), "SessionStart");
    const given = contextOf(play(parking ?? "", clone, env).stdout);
    const command = /^ {2}(.*) park acme\/mirrorlab#<n> /m.exec(given)?.[1] ?? assert.fail(given);
    const requests = join(dir, "requests");
    const github = join(dir, "github.mjs");
    writeFileSync(github, `import { appendFileSync } from "node:fs";\nglobalThis.fetch = async (url, init = {}) => {\n  appendFileSync(${JSON.stringify(requests)}, \`\${init.method ?? "GET"} \${new URL(url).pathname}\\n\`);\n  const answer = init.method === undefined || init.method === "GET" ? { status: 404, body: { message: "Not Found" } } : { status: url.endsWith("/labels") ? 200 : 201, body: { html_url: "https://github.com/acme/mirrorlab/issues/614#issuecomment-1" } };\n  return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } });\n};\n`);
    const day = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const parked = play(`${command} park ${REPOSITORY}#614 --who 'the client' --what 'the signed quote' --until ${day}`, clone, { ...env, NODE_OPTIONS: `--import=${github}` });
    assert.deepEqual([parked.status, parked.stderr], [0, ""]);
    assert.match(parked.stdout, /614/);
    const written = readFileSync(requests, "utf8");
    assert.match(written, new RegExp(`POST /repos/${REPOSITORY}/issues/614/comments`));
    assert.match(written, new RegExp(`/repos/${REPOSITORY}/issues/614/labels`));
  });

  test("a question of blockage says that the project's view is not on the station, and the session goes on", async (t) => {
    const { start, clone, env } = station(t);
    const { launched } = await start("mirrorlab");
    const [command] = commandsOf(hooksOf(launched[0]?.args ?? []), "UserPromptSubmit");
    const asked = play(command ?? "", clone, { ...env, TMPDIR: clone }, JSON.stringify({ prompt: "why are we blocked?" }));
    assert.equal(asked.status, 0);
    assert.equal(contextOf(asked.stdout), CONTEXT_WITHOUT_VUE);
    const other = play(command ?? "", clone, { ...env, TMPDIR: clone }, JSON.stringify({ prompt: "hello" }));
    assert.deepEqual([other.status, other.stdout], [0, ""]);
  });

  test("a project the station does not serve is refused with a sentence that names it", async (t) => {
    const { start, said } = station(t);
    const { code, launched } = await start("elsewhere");
    assert.deepEqual([code, launched], [2, []]);
    assert.deepEqual(said, ["second: elsewhere is not a project this station serves — it serves mirrorlab"]);
  });

  test("a station directory that is not set is refused with a sentence that names it", async () => {
    const said: string[] = [];
    const code = await startTheSecond({ stationDir: "", project: "mirrorlab", env: {}, home: "/nowhere", node: process.execPath, say: (line) => said.push(line) });
    assert.equal(code, 2);
    assert.match(said.join("\n"), /BRIGADE_STATION_DIR is not set/);
  });

  test("a project on Codex gets its second on Codex, with the same role", async (t) => {
    const { start, bin } = station(t, { engine: "codex" });
    const { code, launched } = await start("mirrorlab");
    assert.equal(code, 0);
    const [run] = launched as [Launched];
    assert.equal(run.command, join(bin, "codex"));
    assert.deepEqual(run.args.slice(0, 2), ["resume", "--last"]);
    assert.ok(run.args.includes(`model_instructions_file=${JSON.stringify(ROLE_OF_SECOND)}`));
    assert.ok(run.args.some((one) => one.startsWith("hooks=") && one.includes("SessionStart") && one.includes("UserPromptSubmit")));
  });

  test("a project whose engines exclude the station's engine is refused before anything starts", async (t) => {
    const { start, said } = station(t, { allowed: ["codex"] });
    const { code, launched } = await start("mirrorlab");
    assert.deepEqual([code, launched], [1, []]);
    assert.match(said[0] ?? "", /this project allows the engines codex, and the station's app engine is claude-subscription/);
  });
});

describe("a station that lacks a tool the second needs", { skip: SKIP }, () => {
  test("an engine that is not logged in is named, with how to log in, and nothing starts", async (t) => {
    const { start, said } = station(t, { loggedIn: false });
    const { code, launched } = await start("mirrorlab");
    assert.deepEqual([code, launched], [1, []]);
    assert.deepEqual(said, ["second: the second of mirrorlab cannot start on this station:", "- Claude (subscription): Claude (subscription) is not logged in on this computer. Log in to Claude: run `claude auth login`"]);
  });

  test("a Codex that is not logged in says so in the words of the computer's prerequisites", async (t) => {
    const { start, said } = station(t, { engine: "codex", loggedIn: false });
    const { code } = await start("mirrorlab");
    assert.equal(code, 1);
    assert.deepEqual(said.slice(1), ["- Codex: Codex is not logged in on this computer. Run `codex login` in a terminal, with your ChatGPT account."]);
  });

  test("a missing `gh` is named, with the page that installs it", async (t) => {
    const { start, said } = station(t, { withoutGh: true });
    const { code, launched } = await start("mirrorlab");
    assert.deepEqual([code, launched], [1, []]);
    assert.match(said.join("\n"), /- GitHub: GitHub is not installed on this computer\. get the GitHub CLI \(https:\/\/cli\.github\.com\)/);
  });
});
