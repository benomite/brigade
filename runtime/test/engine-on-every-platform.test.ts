import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { ENGINES, runsOnCodexCli, SAFEGUARDS, type Engine } from "../src/engine/index.ts";
import { launcherOf } from "../src/launch/kitchen-launch.ts";
import type { Probes } from "../src/sandbox/detection.ts";
import { SEATBELT, gitCli } from "../src/shared/index.ts";
import type { Kind } from "../src/kitchen/runs.ts";
import { fakeGh, origin, sh, turnsUntil } from "./support/fake-kitchen.ts";
import { openKitchen } from "./support/plain-kitchen.ts";
import { posixOnly } from "./support/plateforme.ts";
import { ENV_GIT, FAUX_BWRAP, repertoireTemporaire } from "./outils.ts";

const PLATFORMS = ["linux", "darwin"] as const;
type Platform = (typeof PLATFORMS)[number];
const CALIBRATION = { model: "a-model", effort: "low" };
const DOOR = 4000;

const AGENT = `#!/bin/sh
input=$(cat)
codex=; case " $* " in *" exec "*) codex=1 ;; esac
say() {
  if [ -n "$codex" ]; then printf '{"type":"item.completed","item":{"id":"i","type":"agent_message","text":"%s"}}\\n{"type":"turn.completed","usage":{"input_tokens":3,"output_tokens":7}}\\n' "$1"
  else printf '{"type":"result","result":"%s"}\\n' "$1"; fi
}
case "$input" in
  *"Tu es un **cook**"*) echo work > feature.txt; git add feature.txt; git commit -qm "#1 — work"; say "Done: the work is committed, and this report is long enough to be one" ;;
  *"Tu es le **pass**"*) say "fine\\\\nVERDICT: merge" ;;
  *) say none ;;
esac
`;
const SEATBELT_DOUBLE = `#!/bin/sh
while [ "$#" -gt 0 ]; do case "$1" in -D|-p) shift 2 ;; *) break ;; esac; done
exec "$@"
`;

const executable = (file: string, text: string) => (writeFileSync(file, text), chmodSync(file, 0o755), file);

function stationOn(t: TestContext, platform: Platform, engine: Engine, seatbelt = true) {
  const { root, clone } = origin();
  const temporary = repertoireTemporaire(t), agent = executable(join(root, "agent"), AGENT);
  const settings = join(root, "settings.json"), key = join(root, "anthropic-key");
  writeFileSync(settings, JSON.stringify({ engine: engine.id, endpoint: { baseUrl: "http://127.0.0.1:9/v1", model: "open-model" } }));
  writeFileSync(key, "sk-ant-api03-test-key-12345678\n");
  const enclosure = platform === "linux" ? { BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: root } : {};
  const env = { HOME: repertoireTemporaire(t), PATH: process.env.PATH, TMPDIR: temporary, BRIGADE_CODEX_BIN: agent, BRIGADE_STATION_SETTINGS: settings, BRIGADE_ANTHROPIC_API_KEY_FILE: key, ...enclosure };
  const probes: Probes = { plateforme: platform, existe: (path) => seatbelt && path === SEATBELT, versionDeClaude: () => "2.1.300 (Claude Code)", temporaire: () => temporary };
  const place = { project: "demo", env, binary: agent, engines: [engine], probes, codexVersion: () => "codex-cli 0.50.1", state: join(root, "state"), clone, worktrees: join(root, "wt"), hosts: () => [], portOf: () => DOOR };
  return { root, clone, agent, place, worktree: join(root, "wt", "1") };
}

const afterDashes = (args: string[]) => args.slice(args.indexOf("--") + 1);

for (const platform of PLATFORMS) {
  for (const engine of ENGINES) {
    test(`on ${platform}, ${engine.name} is offered and launches inside the platform's enclosure, behind its project's network filter`, { skip: posixOnly("the enclosures are POSIX paths and shell doubles") }, (t) => {
      const station = stationOn(t, platform, engine);
      const launcher = launcherOf(station.place);
      assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
      const cook = launcher.launch("cook", station.worktree, true, CALIBRATION, "the ticket");
      const pass = launcher.launch("pass", station.worktree, false, CALIBRATION, "the review");
      if (platform === "linux") {
        for (const launch of [cook, pass]) {
          assert.ok(launch.args.includes(FAUX_BWRAP) && launch.args.includes("--unshare-pid"), launch.args.join(" "));
          assert.ok(afterDashes(launch.args).includes(station.agent));
          assert.equal(launch.env.HTTPS_PROXY, `http://127.0.0.1:${DOOR}`);
        }
      } else if (runsOnCodexCli(engine)) {
        for (const launch of [cook, pass]) {
          assert.equal(launch.command, SEATBELT);
          const profile = launch.args[launch.args.indexOf("-p") + 1] ?? "";
          assert.match(profile, /\(deny network\*\)\n\(allow network\* \(remote ip "localhost:\*"\)\)/);
          assert.equal(launch.args[launch.args.indexOf("-p") + 2], station.agent);
          assert.ok(launch.args.includes("danger-full-access"), "Codex's own sandbox would nest inside Seatbelt, which macOS refuses");
          assert.equal(launch.env.HTTPS_PROXY, `http://127.0.0.1:${DOOR}`);
        }
        assert.ok(cook.args.includes(`WRITE0=${station.worktree}`), cook.args.join(" "));
        assert.ok(cook.args.some((one) => /^HIDDEN\d+=/.test(one) && one.endsWith(`=${station.place.env.HOME}/.codex`)), "the account's Codex sign-in and memory stay out of reach");
        assert.ok(!pass.args.some((one) => one.startsWith("WRITE") && one.endsWith(station.worktree)), "a read-only launch writes nothing in the worktree");
      } else {
        for (const launch of [cook, pass]) {
          assert.equal(launch.command, station.agent);
          assert.equal((JSON.parse(launch.args[launch.args.indexOf("--settings") + 1] ?? "{}") as { sandbox: { enabled: boolean } }).sandbox.enabled, true);
          assert.equal(launch.env.HTTPS_PROXY, undefined, "Claude Code's sandbox filters its own network");
        }
      }
    });

    test(`on ${platform}, a ticket is cooked by ${engine.name}, judged by the pass and merged`, { skip: posixOnly("the agent and the enclosures are shell doubles") }, async (t) => {
      const station = stationOn(t, platform, engine);
      const seatbelt = executable(join(station.root, "sandbox-exec"), SEATBELT_DOUBLE);
      const launcher = launcherOf(station.place);
      assert.ok("launch" in launcher, "refused" in launcher ? launcher.refused : "");
      const fake = fakeGh();
      const issue = fake.add("Add a feature", ["fire"]);
      const lines: string[] = [];
      const kitchen = openKitchen({
        repo: "o/r", base: "main", clone: station.clone, worktrees: station.place.worktrees, state: station.place.state, gh: fake.gh, git: gitCli(ENV_GIT, station.clone),
        launch: (kind: Kind, cwd, write, calibration, input) => {
          const launched = launcher.launch(kind, cwd, write, calibration, input);
          return { ...launched, command: launched.command === SEATBELT ? seatbelt : launched.command, env: { ...launched.env, ...ENV_GIT } };
        },
        places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
      });
      await turnsUntil(() => fake.issues.get(issue)?.closed === true, kitchen.turn);
      assert.deepEqual(lines.filter((line) => !line.startsWith("network ")), ["#1 taken", "#1 delivered", "#1 in review (PR #100)", "#1 merged (PR #100)"], lines.join("\n"));
      sh(station.clone, "fetch", "-q", "origin");
      assert.ok(sh(station.clone, "ls-tree", "--name-only", "origin/cook/1").includes("feature.txt"));
      assert.equal(fake.prs[0]?.merged, true);
    });
  }
}

test("a station that cannot build its platform's enclosure offers no engine: each refusal names what is missing", { skip: posixOnly("the stations are POSIX paths") }, (t) => {
  const isolation = (engine: Engine) => `no agent launched: engine ${engine.name} cannot supply the safeguard "isolation": ${SAFEGUARDS.isolation}`;
  const refusalOf = (platform: NodeJS.Platform, engine: Engine, change: (place: ReturnType<typeof stationOn>["place"]) => void) => {
    const station = stationOn(t, "darwin", engine, platform !== "darwin");
    station.place.probes.plateforme = platform;
    change(station.place);
    const launcher = launcherOf(station.place);
    return "refused" in launcher ? launcher.refused : "launched";
  };
  for (const engine of ENGINES) {
    const onCodex = runsOnCodexCli(engine);
    const windows = refusalOf("win32", engine, () => {});
    const linux = refusalOf("linux", engine, () => {});
    const mac = refusalOf("darwin", engine, (place) => (place.probes.existe = () => false));
    assert.equal(windows, onCodex ? isolation(engine) : "no agent launched: on win32 every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set", engine.id);
    assert.equal(linux, onCodex ? isolation(engine) : "no agent launched: on linux every agent runs inside the bwrap partition, and BRIGADE_SANDBOX_BIN is not set", engine.id);
    if (onCodex) assert.equal(mac, isolation(engine), engine.id);
    else assert.match(mac, /^no agent launched: on macOS every agent runs inside Claude Code's sandbox, and it is not usable — Seatbelt est introuvable/, engine.id);
  }
});

test("a Mac with Seatbelt and no Claude Code offers the engines on the Codex CLI only", { skip: posixOnly("the stations are POSIX paths") }, (t) => {
  for (const engine of ENGINES) {
    const station = stationOn(t, "darwin", engine);
    station.place.probes.versionDeClaude = () => null;
    const launcher = launcherOf(station.place);
    assert.equal("launch" in launcher, runsOnCodexCli(engine), engine.id);
  }
});
