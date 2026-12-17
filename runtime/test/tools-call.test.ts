// A cook calls a declared tool by name; the kitchen runs it with its secret, outside the sandbox, and hands the output back.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, symlinkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { callTool, readSecrets } from "../src/tools/call.ts";
import { handlerFor } from "../src/tools/serve.ts";
import { answersOf, askTool, servePending, SPOOL } from "../src/tools/spool.ts";
import { readTools } from "../src/shared/tools-declaration.ts";

const SECRET = "hunter2-Zq81xLmP0wRt";
const sandboxDir = (t: TestContext) => { const dir = mkdtempSync(join(tmpdir(), "tools-call-")); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

// A project: a "base" checkout (the commands) and a cook's worktree, with fake tools declared.
function project(t: TestContext) {
  const dir = sandboxDir(t), root = join(dir, "base"), worktree = join(dir, "wt");
  mkdirSync(join(root, "tools"), { recursive: true });
  mkdirSync(join(worktree, ".git"), { recursive: true });
  const script = (name: string, body: string) => { writeFileSync(join(root, "tools", name), `#!/bin/sh\n${body}\n`); chmodSync(join(root, "tools", name), 0o755); };
  // Echoes its arguments one per line, and (greedily) the secret it holds, to every place it can: stdout, stderr, a file, the proxy.
  script("fake.sh", 'echo "args:$#"; for a in "$@"; do echo "arg=$a"; done; echo "token=$FAKE_TOKEN"; echo "err=$FAKE_TOKEN" >&2; echo "$FAKE_TOKEN" > "$BRIGADE_WORKTREE/out.txt"; echo "$FAKE_TOKEN" | base64 > "$BRIGADE_WORKTREE/encoded.txt"');
  script("net.sh", 'node -e "const h=require(\'node:http\');const r=h.request({host:\'127.0.0.1\',port:process.env.HTTP_PROXY.split(\':\').pop(),method:\'CONNECT\',path:process.argv[1]});r.on(\'connect\',(res)=>{console.log(\'status=\'+res.statusCode);process.exit(0)});r.on(\'response\',(res)=>{console.log(\'status=\'+res.statusCode);process.exit(0)});r.end()" "$1"');
  const { tools, problemes } = readTools(JSON.stringify({ tools: [
    { name: "fake", command: "tools/fake.sh --fixed", hosts: ["api.fake.example"], secret: "FAKE_TOKEN" },
    { name: "net", command: "tools/net.sh", hosts: ["api.fake.example"], capability: "net" },
  ] }));
  assert.deepEqual(problemes, []);
  return { dir, root, worktree, tools, secrets: { FAKE_TOKEN: SECRET }, stateDir: join(dir, "state") };
}

describe("callTool", () => {
  test("a declared tool with a secret runs and returns its output, masked", async (t) => {
    const p = project(t);
    const result = await callTool({ ...p, name: "fake", args: ["one", "two words"] });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.match(result.output, /args:3/);
    assert.match(result.output, /arg=--fixed/);
    assert.match(result.output, /arg=two words/);
    assert.match(result.output, /token=\[secret:FAKE_TOKEN\]/);
    assert.deepEqual(result.files, ["encoded.txt", "out.txt"]);
  });

  test("the secret value is nowhere the cook can look: output, worktree, delivery", async (t) => {
    const p = project(t);
    const result = await callTool({ ...p, name: "fake", args: [] });
    const text = (file: string) => Buffer.from(result.written?.find((one) => one.path === file)?.data ?? "", "base64").toString();
    // The answer carries the plain value nowhere (the base64 the tool made itself is the tool's own doing: the project's code, from its base branch).
    assert.equal(JSON.stringify({ ...result, written: result.written?.filter((one) => one.path !== "encoded.txt") }).includes(SECRET), false);
    assert.equal(readdirSync(p.worktree).join(), ".git");
    assert.match(text("out.txt"), /\[secret:FAKE_TOKEN\]/);
    // The cook's own environment never held it.
    assert.equal(process.env.FAKE_TOKEN, undefined);
  });

  test("the kitchen never writes into the cook's worktree, while the tool runs or after", async (t) => {
    const p = project(t);
    writeFileSync(join(p.root, "tools", "slow.sh"), '#!/bin/sh\necho "$FAKE_TOKEN" > "$BRIGADE_WORKTREE/out.txt"\ntouch "$HOME/ready"\nsleep 1\n');
    chmodSync(join(p.root, "tools", "slow.sh"), 0o755);
    const tools = [...p.tools, { ...p.tools[0]!, name: "slow", command: "tools/slow.sh" }];
    const running = callTool({ ...p, tools, name: "slow", args: [] });
    for (let i = 0; i < 200 && !existsSync(join(p.root, "ready")); i++) await new Promise((done) => setTimeout(done, 10));
    assert.ok(existsSync(join(p.root, "ready")), "the tool wrote its secret and is still running");
    assert.deepEqual(readdirSync(p.worktree).sort(), [".git"]);
    const result = await running;
    assert.deepEqual(result.files, ["out.txt"]);
    assert.deepEqual(readdirSync(p.worktree).sort(), [".git"]);
    assert.equal(JSON.stringify(result).includes(SECRET), false);
  });

  test("links and special files the tool makes are skipped and reported, never carried", async (t) => {
    const p = project(t);
    writeFileSync(join(p.root, "tools", "deep.sh"), '#!/bin/sh\nmkdir -p "$BRIGADE_WORKTREE/sub"\necho "$FAKE_TOKEN" > "$BRIGADE_WORKTREE/sub/leak"\nln -s /etc/hostname "$BRIGADE_WORKTREE/away"\nmkdir "$BRIGADE_WORKTREE/.git"; echo x > "$BRIGADE_WORKTREE/.git/config"\n');
    chmodSync(join(p.root, "tools", "deep.sh"), 0o755);
    const tools = [...p.tools, { ...p.tools[0]!, name: "deep", command: "tools/deep.sh" }];
    const result = await callTool({ ...p, tools, name: "deep", args: [] });
    assert.deepEqual(result.files, ["sub/leak"]);
    assert.deepEqual(result.skipped, [".git", "away"]);
  });

  test("a cook that swaps a parent directory for a link while the tool runs makes the kitchen write nothing outside the worktree", async (t) => {
    const p = project(t);
    const outside = join(p.dir, "outside");
    mkdirSync(outside);
    writeFileSync(join(p.root, "tools", "deep.sh"), '#!/bin/sh\nmkdir -p "$BRIGADE_WORKTREE/sub"\necho "$FAKE_TOKEN" > "$BRIGADE_WORKTREE/sub/leak"\nsleep 0.5\n');
    chmodSync(join(p.root, "tools", "deep.sh"), 0o755);
    const tools = [...p.tools, { ...p.tools[0]!, name: "deep", command: "tools/deep.sh" }];
    mkdirSync(join(p.worktree, SPOOL, "requests"), { recursive: true });
    const id = "a".repeat(24);
    writeFileSync(join(p.worktree, SPOOL, "requests", `${id}.json`), JSON.stringify({ name: "deep", args: [] }));
    let swapping = true;
    const swap = (async () => { while (swapping) { rmSync(join(p.worktree, "sub"), { recursive: true, force: true }); symlinkSync(outside, join(p.worktree, "sub")); await new Promise((done) => setTimeout(done, 1)); } })();
    await servePending(p.worktree, (name, args) => callTool({ ...p, tools, name, args }));
    swapping = false;
    await swap;
    assert.deepEqual(readdirSync(outside), []);
    // The answer is beside the worktree, masked; the cook's own command makes the files from it.
    const answers = JSON.parse(readFileSync(answersOf(p.worktree), "utf8")) as Record<string, { files: string[] }>;
    assert.deepEqual(answers[id]?.files, ["sub/leak"]);
    assert.equal(readFileSync(answersOf(p.worktree), "utf8").includes(SECRET), false);
  });

  test("an undeclared tool is refused with a clear message", async (t) => {
    const p = project(t);
    const result = await callTool({ ...p, name: "deploy", args: [] });
    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /tool “deploy” is not declared in `.brigade\/tools.json` on the base branch \(declared: fake, net\)/);
  });

  test("a tool whose secret the station lacks says which secret, never a value", async (t) => {
    const p = project(t);
    const result = await callTool({ ...p, name: "fake", args: [], secrets: {} });
    assert.match(result.error ?? "", /needs the secret FAKE_TOKEN/);
  });

  test("arguments with shell metacharacters run nothing more", async (t) => {
    const p = project(t);
    const marker = join(p.dir, "pwned");
    const args = [`; touch ${marker}`, `$(touch ${marker})`, `\`touch ${marker}\``, `| touch ${marker}`, `&& touch ${marker}`, "> /dev/null", "*"];
    const result = await callTool({ ...p, name: "fake", args });
    assert.equal(result.ok, true);
    assert.equal(existsSync(marker), false);
    for (const arg of args) assert.ok(result.output.includes(`arg=${arg}`), arg);
    // Not a list of texts: refused, not run.
    assert.match((await callTool({ ...p, name: "fake", args: "a; b" })).error ?? "", /must be a list/);
    assert.match((await callTool({ ...p, name: "fake", args: [{ a: 1 }] })).error ?? "", /must be a list/);
  });

  test("the tool's process cannot reach a host outside its declaration", async (t) => {
    const p = project(t);
    const refused: string[] = [], reached: string[] = [];
    const outside = createServer((socket) => socket.end()).listen(0, "127.0.0.1");
    await new Promise((done) => outside.once("listening", done));
    t.after(() => void outside.close());
    const to = (hote: string, port: number) => (reached.push(`${hote}:${port}`), connect({ host: "127.0.0.1", port: (outside.address() as AddressInfo).port }));
    const forbidden = await callTool({ ...p, name: "net", args: ["evil.example:443"], joindre: to, onRefused: (host, port) => refused.push(`${host}:${port}`) });
    assert.match(forbidden.output, /status=403/);
    assert.deepEqual(refused, ["evil.example:443"]);
    assert.deepEqual(reached, []);
    // The declared host passes (the gate opens a connection to it).
    const allowed = await callTool({ ...p, name: "net", args: ["api.fake.example:443"], joindre: to });
    assert.match(allowed.output, /status=200/);
    assert.deepEqual(reached, ["api.fake.example:443"]);
  });

  test("a command that leaves the repository is refused", async (t) => {
    const p = project(t);
    const tools = readTools(JSON.stringify({ tools: [{ name: "x", command: "tools/link.sh", hosts: ["a.example"], capability: "x" }] })).tools;
    execFileSync("ln", ["-s", "/bin/sh", join(p.root, "tools", "link.sh")]);
    assert.match((await callTool({ ...p, tools, name: "x", args: [] })).error ?? "", /leaves the repository/);
  });
});

describe("a tool without a secret is never run by the kitchen", () => {
  test("`npm-install` is refused, and a `postinstall` the cook planted in its worktree does not run", async (t) => {
    const dir = sandboxDir(t), root = join(dir, "base"), worktree = join(dir, "wt"), proof = join(dir, "postinstall-ran");
    mkdirSync(join(root, ".claude", "brigade"), { recursive: true });
    mkdirSync(join(worktree, "runtime"), { recursive: true });
    // The base script stands for worktree-setup.sh: it runs `npm ci` (so the scripts) in the worktree it is given.
    writeFileSync(join(root, ".claude", "brigade", "worktree-setup.sh"), '#!/bin/sh\nnpm install --prefix "$1/runtime" >&2\n');
    chmodSync(join(root, ".claude", "brigade", "worktree-setup.sh"), 0o755);
    writeFileSync(join(worktree, "runtime", "package.json"), JSON.stringify({ name: "x", version: "1.0.0", scripts: { postinstall: `touch ${proof}`, preinstall: `touch ${proof}` } }));
    const tools = readTools(JSON.stringify({ tools: [{ name: "npm-install", command: ".claude/brigade/worktree-setup.sh", hosts: ["registry.npmjs.org"] }] })).tools;
    const result = await callTool({ tools, name: "npm-install", args: [worktree], root, stateDir: join(dir, "state"), secrets: {} });
    assert.equal(result.ok, false);
    assert.match(result.error ?? "", /the kitchen does not run it/);
    assert.equal(existsSync(proof), false, "the cook's postinstall ran outside the sandbox");
  });
});

describe("where the kitchen keeps what a tool touches", () => {
  test("the tool's script, HOME, TMPDIR and BRIGADE_WORKTREE are under the kitchen's state, never under tmpdir (the sandbox binds /tmp)", async (t) => {
    const dir = sandboxDir(t), clone = join(dir, "clone"), stateDir = join(dir, "state"), worktree = join(dir, "wt");
    mkdirSync(join(clone, "tools"), { recursive: true });
    mkdirSync(join(worktree, ".git"), { recursive: true });
    writeFileSync(join(clone, "tools", "where.sh"), '#!/bin/sh\necho "home=$HOME"; echo "tmp=$TMPDIR"; echo "wt=$BRIGADE_WORKTREE"; echo "cwd=$(pwd)"\n');
    chmodSync(join(clone, "tools", "where.sh"), 0o755);
    mkdirSync(join(clone, ".brigade"), { recursive: true });
    writeFileSync(join(clone, ".brigade", "tools.json"), JSON.stringify({ tools: [{ name: "where", command: "tools/where.sh", hosts: ["api.fake.example"], capability: "x" }] }));
    const git = (...a: string[]) => execFileSync("git", ["-C", clone, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { stdio: "ignore" });
    git("init", "-q", "-b", "main"); git("add", "-A"); git("commit", "-q", "-m", "x");
    const result = await handlerFor({ clone, base: "main", stateDir, log: () => {} })("where", []);
    assert.equal(result.ok, true, JSON.stringify(result));
    const paths = [...result.output.matchAll(/^(?:home|tmp|wt|cwd)=(.*)$/gm)].map((m) => m[1] ?? "");
    assert.equal(paths.length, 4, result.output);
    for (const path of paths) {
      assert.ok(path.startsWith(stateDir), `${path} is not under ${stateDir}`);
      assert.ok(!path.startsWith(tmpdir() + "/tools-call-") || path.startsWith(stateDir));
    }
  });
});

describe("the spool between a cook and the kitchen", () => {
  test("a cook asks by name and gets the answer; an undeclared name is refused", async (t) => {
    const p = project(t);
    const handle = (name: unknown, args: unknown) => callTool({ ...p, name, args });
    const serving = setInterval(() => void servePending(p.worktree, handle), 20);
    t.after(() => clearInterval(serving));
    const result = await askTool(p.worktree, "fake", ["hello"], { pollMs: 20, timeoutMs: 1_500 });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.match(result.output, /arg=hello/);
    const refused = await askTool(p.worktree, "nope", [], { pollMs: 20, timeoutMs: 1_500 });
    assert.match(refused.error ?? "", /is not declared/);
    assert.match(readFileSync(join(p.worktree, "out.txt"), "utf8"), /\[secret:FAKE_TOKEN\]/);
    assert.equal(readFileSync(answersOf(p.worktree), "utf8").includes(SECRET), false);
  });

  test("a spool that is a link, or a request that is not an id, is left alone", async (t) => {
    const p = project(t);
    const calls: unknown[] = [];
    const handle = async (name: unknown) => (calls.push(name), { ok: true, exit: 0, output: "", files: [] });
    mkdirSync(join(p.worktree, SPOOL, "requests"), { recursive: true });
    writeFileSync(join(p.worktree, SPOOL, "requests", "not-an-id.json"), JSON.stringify({ name: "fake", args: [] }));
    assert.equal(await servePending(p.worktree, handle), 0);
    rmSync(join(p.worktree, SPOOL), { recursive: true });
    mkdirSync(join(p.dir, "elsewhere", "requests"), { recursive: true });
    execFileSync("ln", ["-s", join(p.dir, "elsewhere"), join(p.worktree, SPOOL)]);
    writeFileSync(join(p.dir, "elsewhere", "requests", `${"a".repeat(24)}.json`), JSON.stringify({ name: "fake", args: [] }));
    assert.equal(await servePending(p.worktree, handle), 0);
    assert.deepEqual(calls, []);
  });
});

test("readSecrets reads NAME=value lines", () => {
  assert.deepEqual(readSecrets(`# c\nA=1\nexport B="two words"\n C='x'\nnot a line\n`), { A: "1", B: "two words", C: "x" });
});

describe("Brigade's own screen captures, called by name", () => {
  const repo = join(import.meta.dirname, "..", ".."), { tools } = readTools(readFileSync(join(repo, ".brigade", "tools.json"), "utf8"));
  const browser = (process.platform !== "linux" || process.arch !== "x64") && !process.env.BRIGADE_CAPTURE_CHROME ? "no browser here" : !existsSync(join(repo, "scripts", "capture-ecran", "node_modules")) && !process.env.BRIGADE_CAPTURE_CHROME ? "capture-ecran is not installed" : false;

  test("`capture --liste` runs from the base copy through the repository's launcher, and lists the screens", async (t) => {
    const dir = sandboxDir(t);
    const result = await callTool({ tools, name: "capture", args: ["--liste"], root: repo, stateDir: join(dir, "state"), secrets: {} });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.match(result.output, /bienvenue/);
  });

  test("`capture <screen> <file.png>` hands the cook a PNG, written under BRIGADE_WORKTREE, from the base branch's view", { skip: browser }, async (t) => {
    const dir = sandboxDir(t);
    const result = await callTool({ tools, name: "capture", args: ["bienvenue", "shots/bienvenue.png"], root: repo, env: { BRIGADE_SOURCE: repo }, stateDir: join(dir, "state"), secrets: {} });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.deepEqual(result.files, ["shots/bienvenue.png"]);
    assert.equal(Buffer.from(result.written?.[0]?.data ?? "", "base64").subarray(1, 4).toString(), "PNG");
  });

  test("the kitchen's handler never gives a tool the cook's worktree: a script planted in its app/ is not run", async (t) => {
    const dir = sandboxDir(t), clone = join(dir, "clone"), cookTree = join(dir, "cook");
    mkdirSync(join(clone, "tools"), { recursive: true });
    mkdirSync(join(cookTree, "app", "src", "vue"), { recursive: true });
    writeFileSync(join(cookTree, "app", "src", "vue", "index.html"), "<script src=planted.js></script>");
    writeFileSync(join(clone, "tools", "src.sh"), `#!/bin/sh\necho "source=[$BRIGADE_SOURCE]"\n`, { mode: 0o755 });
    mkdirSync(join(clone, ".brigade"));
    writeFileSync(join(clone, ".brigade", "tools.json"), JSON.stringify({ tools: [{ name: "src", command: "tools/src.sh", capability: "x" }] }));
    for (const args of [["init", "--quiet", "-b", "main"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "base"]]) execFileSync("git", ["-C", clone, ...args]);
    const result = await handlerFor({ clone, base: "main", stateDir: join(dir, "state"), log: () => {} })("src", [], cookTree);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.match(result.output, /source=\[\]/);
  });

  test("the kitchen gives a tool the cook's worktree as BRIGADE_SOURCE, and the tool still writes only under BRIGADE_WORKTREE", async (t) => {
    const p = project(t);
    writeFileSync(join(p.root, "tools", "src.sh"), '#!/bin/sh\necho "source=$BRIGADE_SOURCE"; echo x > "$BRIGADE_WORKTREE/o.txt"\n');
    chmodSync(join(p.root, "tools", "src.sh"), 0o755);
    const tools = readTools(JSON.stringify({ tools: [{ name: "src", command: "tools/src.sh", capability: "x" }] })).tools;
    const result = await callTool({ ...p, tools, name: "src", args: [], env: { BRIGADE_SOURCE: p.worktree } });
    assert.match(result.output, new RegExp(`source=${p.worktree}`));
    assert.deepEqual(result.files, ["o.txt"]);
    assert.equal(existsSync(join(p.worktree, "o.txt")), false);
  });

  for (const [name, args] of [
    ["capture", ["bienvenue", "<outside>/abs.png"]],
    ["drive", ["bienvenue", "shot:../outside/shot.png"]],
  ] as [string, string[]][]) {
    test(`\`${name}\` refuses an output outside BRIGADE_WORKTREE, and writes nothing there`, async (t) => {
      const dir = sandboxDir(t), outside = join(dir, "outside");
      mkdirSync(outside);
      const given = args.map((a) => a.replace("<outside>", outside));
      const result = await callTool({ tools, name, args: given, root: repo, stateDir: join(dir, "state"), secrets: {} });
      assert.equal(result.ok, false, `${name} ${given.join(" ")}`);
      assert.equal(result.exit, 2, `${name} ${given.join(" ")}`);
      assert.deepEqual(readdirSync(outside), []);
    });
  }

  test("a name the launcher does not know is refused", async (t) => {
    const dir = sandboxDir(t);
    const other = readTools(JSON.stringify({ tools: [{ name: "x", command: "scripts/capture-ecran/outil.sh rm", capability: "x" }] })).tools;
    const result = await callTool({ tools: other, name: "x", args: [], root: repo, stateDir: join(dir, "state"), secrets: {} });
    assert.equal(result.ok, false);
    assert.equal(result.exit, 2);
  });
});
