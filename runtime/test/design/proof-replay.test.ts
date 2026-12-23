// The proof of a review replayed on the station that serves its project, as the pass makes it (#6274): one command, the station's own proof
// chain (proof-run.ts, here in a stand-in enclosure), the base and the delivery drawn again, and what each side produced said.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { serviceProperties, sideLine, stepOf } from "../../commands/proof-replay.ts";
import { ENV_GIT } from "../outils.ts";

const COMMAND = join(import.meta.dirname, "..", "..", "commands", "proof-replay.ts");
const script = (path: string, body: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, `#!/bin/sh\n${body}\n`); chmodSync(path, 0o755); };

// A station serving `sample`: its base `main` draws one screen a line of app/screens.txt; cook/7 adds a screen, cook/8 breaks the tool,
// cook/9 changes no file a review covers. The enclosure and the display are stand-ins that run what they are given.
function station() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "proof-replay-"))), work = join(root, "work"), clone = join(root, "sample", "depot"), bin = join(root, "bin");
  const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, env: ENV_GIT, stdio: "pipe" }).toString().trim();
  script(join(bin, "bwrap"), `while [ "$1" != "--" ]; do shift; done; shift; exec "$@"`);
  script(join(bin, "xvfb-run"), `while [ "$1" != "-s" ]; do shift; done; shift 2; exec "$@"`);
  mkdirSync(join(work, ".brigade"), { recursive: true });
  writeFileSync(join(work, ".brigade", "kitchen.json"), JSON.stringify({ reviews: [{ paths: ["app/"], proof: "capture", judge: "chef" }] }));
  writeFileSync(join(work, ".brigade", "tools.json"), JSON.stringify({ tools: [{ name: "capture", command: "scripts/capture.sh", hosts: [], capability: "navigateur-headless" }] }));
  script(join(work, "scripts", "capture.sh"), `cd "$BRIGADE_WORKTREE" || exit 3\n[ "$1" = "--gallery" ] || exit 2\nmkdir -p "$2"\nwhile read -r screen; do\n  [ "$screen" = broken ] && { echo "the tool broke on purpose" >&2; exit 1; }\n  { printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\001\\0\\0\\0\\001\\0\\0'; printf '%s' "$screen"; } > "$2/$screen.png"\ndone < app/screens.txt`);
  mkdirSync(join(work, "app"));
  writeFileSync(join(work, "app", "screens.txt"), "home\n");
  git(root, "init", "-q", "-b", "main", work);
  git(work, "add", "-A");
  git(work, "commit", "-qm", "base");
  for (const [n, file, text] of [[7, "app/screens.txt", "home\nlist\n"], [8, "app/screens.txt", "home\nbroken\n"], [9, "README.md", "words\n"]] as const) {
    git(work, "checkout", "-qb", `cook/${n}-github`, "main");
    writeFileSync(join(work, file), text);
    git(work, "add", "-A");
    git(work, "commit", "-qm", `#${n}`);
  }
  git(root, "clone", "-q", "--bare", work, join(root, "origin.git"));
  git(root, "clone", "-q", join(root, "origin.git"), clone);
  mkdirSync(join(root, "station", "kitchen"), { recursive: true });
  writeFileSync(join(root, "station", "kitchen", "projects"), `sample acme/sample main CLONE=${clone}\n`);
  const env = { ...ENV_GIT, PATH: `${bin}:${process.env.PATH}`, BRIGADE_STATION_DIR: join(root, "station"), BRIGADE_SANDBOX_BIN: join(bin, "bwrap"), BRIGADE_PROOF_REPLAY: "enclosed" };
  const replay = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) => execFile(process.execPath, [COMMAND, ...args], { env }, (error, out, err) => done({ code: error === null ? 0 : Number(error.code), out, err })));
  return { root, clone, git, replay, commit: (ref: string) => git(clone, "rev-parse", ref).slice(0, 12) };
}

test("one command replays a delivery's proof on the station that serves its project, base and delivery, and says how many screens each side drew (#6274)", { skip: process.platform === "win32" && "the stand-in enclosure is a shell script" }, async (t) => {
  const s = station();
  t.after(() => rmSync(s.root, { recursive: true, force: true }));
  const { code, out, err } = await s.replay("sample", "7");
  assert.equal(code, 0, err);
  assert.deepEqual(out.trim().split("\n"), [
    "The proof of cook/7-github on main, replayed on this station as the pass makes it:",
    `- base ${s.commit("origin/main")}: 1 screen`,
    `- delivery ${s.commit("origin/cook/7-github")}: 2 screens`,
  ]);
  assert.equal(existsSync(join(s.root, "sample", ".brigade-worktrees", "sample", "replay")), false, "its folders, never the pass's, are removed after");
  assert.equal(s.git(s.clone, "worktree", "list").split("\n").length, 1, "and the clone keeps no worktree of it");
});

test("a side that fails is said with the step it broke at and the tool's words, and the command exits 1 (#6274)", { skip: process.platform === "win32" && "the stand-in enclosure is a shell script" }, async (t) => {
  const s = station();
  t.after(() => rmSync(s.root, { recursive: true, force: true }));
  const broken = await s.replay("sample", "8");
  assert.equal(broken.code, 1);
  assert.match(broken.out, new RegExp(`^- base ${s.commit("origin/main")}: 1 screen$`, "m"));
  assert.match(broken.out, new RegExp(`^- delivery ${s.commit("origin/cook/8-github")}: failed at its tool step: it exited with 1: the tool broke on purpose$`, "m"));
});

test("a delivery no review's proof covers, or a call without a ticket, is said, and nothing is drawn (#6274)", { skip: process.platform === "win32" && "the stand-in enclosure is a shell script" }, async (t) => {
  const s = station();
  t.after(() => rmSync(s.root, { recursive: true, force: true }));
  const uncovered = await s.replay("sample", "9");
  assert.deepEqual([uncovered.code, uncovered.out.trim().split("\n").at(-1)], [1, "- the replay failed: no review whose proof names a tool covers what cook/9-github changes on main"]);
  const wrong = await s.replay("sample");
  assert.deepEqual([wrong.code, /^usage: proof-replay\.ts <project> <ticket>/.test(wrong.err)], [2, true]);
});

test("each failure names its step in the pass's own words: the project's setup, the install of its dependencies, the tool, what it wrote (#6274)", () => {
  const line = (drawn: string) => sideLine({ side: "base", commit: "0123456789abcdef", drawn });
  assert.equal(line("preparing the folder failed: the project's worktree setup exited with 1 [it ran 3 s]: no space"), "base 0123456789ab: failed at its setup step: preparing the folder failed: the project's worktree setup exited with 1 [it ran 3 s]: no space");
  assert.equal(stepOf("installing the dependencies of app failed: npm exited with 1: ETIMEDOUT"), "dependencies");
  assert.equal(stepOf("it exited with 1: Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'playwright'"), "modules");
  assert.equal(stepOf("what it wrote: home.png is not a PNG"), "output");
  assert.equal(sideLine({ side: "delivery", commit: "fedcba9876543210", drawn: { screens: 0, noDisplay: "Godot needs a window" } }), "delivery fedcba987654: 0 screens, no display: Godot needs a window");
});

test("run as root, the replay runs again under systemd-run with the station service's user, environment, network rules and folders, never its start or restarts (#6274)", () => {
  const unit = readFileSync(join(import.meta.dirname, "..", "..", "paquet", "systemd", "brigade-station.service"), "utf8");
  const properties = serviceProperties(`# /usr/lib/systemd/system/brigade-station.service\n${unit}\n# /etc/systemd/system/brigade-station.service.d/local.conf\n[Service]\nEnvironment=BRIGADE_STATION_PROVIDES=navigateur-headless\n`);
  const kept = properties.filter((_, i) => i % 2 === 1);
  assert.ok(properties.every((one, i) => i % 2 === 1 || one === "-p"));
  for (const one of ["User=brigade", "WorkingDirectory=/usr/lib/brigade-station/runtime", "Environment=BRIGADE_STATION_DIR=/var/lib/brigade", "Environment=BRIGADE_SANDBOX_BIN=/usr/bin/bwrap", "Environment=BRIGADE_SANDBOX_HIDDEN=/var/lib/brigade:/etc/brigade", "Environment=BRIGADE_STATION_PORTES=/var/lib/brigade/portes.json", "IPAddressDeny=any", "IPAddressAllow=localhost", "BindPaths=/var/cache/brigade-tmp:/tmp", "Environment=BRIGADE_STATION_PROVIDES=navigateur-headless"]) assert.ok(kept.includes(one), `${one} is one of the service's conditions: ${kept.join(" ")}`);
  assert.deepEqual(kept.filter((one) => /^(ExecStart|Restart|KillMode|Type|Description|After|Wants|WantedBy)/.test(one)), []);
});

test("the supervisor's defect about a proof names the ticket whose delivery replays it, and the command that says what each side produced (#6274)", () => {
  const supervisor = readFileSync(join(import.meta.dirname, "..", "..", "..", "agents", "kitchen", "supervisor.md"), "utf8");
  assert.match(supervisor, /Le `body` d'un défaut sur une preuve nomme le ticket dont la livraison la rejoue : [^\n]*`commands\/proof-replay\.ts <projet> <ticket>`[^\n]*ce que la base et la livraison ont produit/);
});
