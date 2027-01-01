// A newcomer whose only engine is Codex (#5865): the setup asks nothing of Claude, and a ticket is cooked by a fake `codex`, judged by
// the pass and delivered, on a machine where no `claude` exists. The system's commands (apt, systemd, `gh`, `codex`) are doubles.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { launcherOf } from "../src/launch/kitchen-launch.ts";
import { codex } from "../src/engine/codex/codex.ts";
import { gitCli } from "../src/shared/index.ts";
import type { Kind } from "../src/kitchen/runs.ts";
import { fakeGh, origin, sh, turnsUntil } from "./support/fake-kitchen.ts";
import { openKitchen } from "./support/plain-kitchen.ts";
import { ENV_GIT, FAUX_BWRAP, repertoireTemporaire } from "./outils.ts";

const INSTALLER = join(import.meta.dirname, "../deploy/installer-station.sh");
const CODEX_CLI = "codex-cli 0.50.1";

// A fake `codex`: `--version`, `login status`, and an agent turn (a cook commits, the pass approves) that speaks Codex's JSON stream.
const FAKE_CODEX = `#!/bin/sh
case "$1" in
  --version) echo "${CODEX_CLI}"; exit 0 ;;
  login) exit 0 ;;
esac
input=$(cat)
say() { printf '{"type":"item.completed","item":{"id":"i","type":"agent_message","text":"%s"}}\\n{"type":"turn.completed","usage":{"input_tokens":3,"cached_input_tokens":0,"output_tokens":7}}\\n' "$1"; }
case "$input" in
  *"Tu es un **cook**"*) echo work > feature.txt; git add feature.txt; git -c user.email=c@k -c user.name=cook commit -qm "#1 — work"; say "Done: the work is committed, and this report is long enough to be one" ;;
  *"Tu es le **pass**"*) say "fine\\\\nVERDICT: merge" ;;
  *) say none ;;
esac
`;

function machine(t: TestContext) {
  const bin = repertoireTemporaire(t);
  const calls = join(bin, "appels");
  writeFileSync(calls, "");
  const double = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >>"${calls}"\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  return { bin, double, calls: () => readFileSync(calls, "utf8").trim().split("\n").filter(Boolean) };
}

test("a Codex station's setup signs in to Codex and never asks for Claude: no `claude` is installed, run or signed in", { skip: !existsSync("/run/systemd/system") && "no systemd here" }, (t) => {
  const m = machine(t);
  for (const [name, body] of Object.entries({ uname: "echo Linux", id: "echo 0", dpkg: "echo amd64", "dpkg-query": "printf 1.2.3", "apt-get": "", systemctl: "", curl: 'while [ $# -gt 0 ]; do [ "$1" = -o ] && { echo paquet >"$2"; shift; }; shift; done', getent: "echo brigade:x:999:999::/home/brigade:/bin/bash", sudo: 'exec "$@"', runuser: "exit 0", install: "", tee: "cat >/dev/null" })) m.double(name, body);
  const lib = repertoireTemporaire(t);
  mkdirSync(join(lib, "node/bin"), { recursive: true });
  writeFileSync(join(lib, "node/bin/node"), `#!/bin/sh\necho "node $*" >>"${join(m.bin, "appels")}"\n`);
  chmodSync(join(lib, "node/bin/node"), 0o755);
  for (const step of ["max-connection/connect-cli.ts", "engine/codex/connect-cli.ts"]) {
    mkdirSync(join(lib, "runtime/src", step, ".."), { recursive: true });
    writeFileSync(join(lib, "runtime/src", step), "// a step\n");
  }
  const terminal = join(repertoireTemporaire(t), "tty");
  writeFileSync(terminal, "");
  const env = { ...process.env, PATH: `${m.bin}:/usr/bin:/bin`, BRIGADE_DEPOT: "acme/brigade", BRIGADE_TERMINAL: terminal, BRIGADE_STATION_LIB: lib, BRIGADE_STATION_CODEX: "1" };
  const rendu = spawnSync("sh", [INSTALLER], { encoding: "utf8", env });
  const out = rendu.stdout + rendu.stderr;
  assert.equal(rendu.status, 0, out);
  const calls = m.calls();
  assert.ok(calls.some((call) => call.startsWith("node ") && call.includes("engine/codex/connect-cli.ts")), calls.join("\n"));
  assert.ok(!calls.some((call) => /claude|connexion-max/.test(call)), calls.join("\n"));
  assert.match(out, /la station est connectée à GitHub et à Codex/);
  assert.doesNotMatch(out, /Claude|Max/);
  assert.ok(calls.some((call) => call === "systemctl restart brigade-station.service"), calls.join("\n"));
});

test("on a machine with no `claude`, a ticket is cooked by Codex, judged by the pass and delivered", async (t) => {
  const m = machine(t);
  writeFileSync(join(m.bin, "codex"), FAKE_CODEX.replace("input=$(cat)", `echo "agent turn" >>"${join(m.bin, "turns")}"\ninput=$(cat)`), { mode: 0o755 });
  const { root, clone } = origin();
  const fake = fakeGh();
  const issue = fake.add("Add a feature", ["fire"]);
  const env = { ...ENV_GIT };
  // The station's world: Codex is its engine (settings), its CLI is the double, the sandbox is the no-op one; nothing named `claude` is anywhere.
  const settings = join(root, "station-reglages.json");
  writeFileSync(settings, '{"engine":"codex"}');
  const place = { PATH: `${m.bin}:/usr/bin:/bin`, HOME: repertoireTemporaire(t), BRIGADE_CODEX_BIN: join(m.bin, "codex"), BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: root, TMPDIR: repertoireTemporaire(t) };
  assert.notEqual(spawnSync("/bin/sh", ["-c", "command -v claude"], { env: place }).status, 0, "a claude is on this machine's PATH");
  const launcher = launcherOf({ project: "demo", env: place, binary: "claude", engines: [codex], probes: { plateforme: "linux", existe: () => false, versionDeClaude: () => null, temporaire: () => place.TMPDIR }, codexVersion: () => CODEX_CLI, state: join(root, "state"), clone, worktrees: join(root, "wt"), hosts: () => [], portsFile: join(root, "portes.json"), portOf: () => 9 });
  assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
  const lines: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, write, calibration, input) => ({ ...launcher.launch(kind, cwd, write, calibration, input), env: { ...place, ...ENV_GIT } }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
  });
  await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
  assert.deepEqual(lines.filter((line) => !line.startsWith("network ") && !line.includes("its scenarios writer")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"], lines.join("\n"));
  sh(clone, "fetch", "-q", "origin");
  assert.ok(sh(clone, "ls-tree", "--name-only", "origin/cook/1").includes("feature.txt"));
  assert.equal(fake.prs[0]?.merged, true);
  // Both the cook and the pass were Codex turns.
  assert.ok(readFileSync(join(m.bin, "turns"), "utf8").trim().split("\n").length >= 2);
});
