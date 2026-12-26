// Every timer of app/src and runtime/src was reviewed: a file may hold only the timers listed here, each with its reason.
// A call to the shared `sleep` counts as a timer: the helper only hides its setTimeout (its own file is the one place not counted).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { test } from "node:test";

const ROOT = resolve(import.meta.dirname, "../..");

const GUARD = "a deadline on a child process or a network call: without it a hung peer hangs the caller";
const POLL = "waits for an outside state (a process, a file, a launchd agent) that sends no event";
const WATCH = "re-reads a state the outside changes without telling us";

const REVIEWED: Record<string, [number, string]> = {
  "app/src/account/local-copy.ts": [1, GUARD],
  "app/src/terminals.ts": [1, GUARD],
  "app/src/account/connection-github.ts": [2, GUARD],
  "app/src/account/connection-gitlab.ts": [2, GUARD],
  "app/src/main.ts": [4, `${WATCH}; the end of the first-launch quiet period sends no event`],
  "app/src/station-background/background.ts": [1, POLL],
  "app/src/station-background/launchd.ts": [1, POLL],
  "app/src/station-background/registration.ts": [3, POLL],
  "app/src/station-background/replacement.ts": [6, POLL],
  "app/src/tray-background/system.ts": [1, POLL],
  "app/src/update-background/survival.ts": [1, POLL],
  "runtime/src/kitchen/main.ts": [1, "the pace of the kitchen's turns"],
  "runtime/src/shared/conversation-channel.ts": [1, "the settle wait of a claim (SETTLE_MS): another station's claim lands in the gist, which sends no event, then every claim is read back"],
  "runtime/src/station-pause.ts": [1, "a limit counted in the station's awake time: the deadline that stops a proof tool that never ends (a child keeping its pipe open emits no event), the one after which a step of the turn that never answers is left behind (a step that hangs sends no event)"],
  "runtime/src/mise-a-jour/mettre-a-jour.ts": [1, POLL],
  "app/src/priority.ts": [1, GUARD],
  "app/src/prerequisites.ts": [1, GUARD],
  "app/src/update/state.ts": [3, `${GUARD}; ${WATCH}`],
  "app/src/account/board/client.ts": [1, GUARD],
  "app/src/second/conversation.ts": [1, "the claim of a message settles for a moment before the turn runs: a claim written on GitHub sends no event"],
  "app/src/second/relay.ts": [1, `${POLL}; a message of the phone sends no event to the computer`],
  "app/src/account/read-github-phone.ts": [1, "debounces the reads of the phone"],
  "app/src/station-background/host.ts": [2, "the heartbeat that keeps the station held, and the line the icon reads"],
  "app/src/station-process/supervisor.ts": [3, `${WATCH}; ${POLL}`],
  "app/src/station-background/attached.ts": [1, WATCH],
  "app/src/vue/vue.js": [3, "the rail and the stations tab age without a read arriving; the icon is re-read each minute"],
  "app/src/vue/update/banner.js": [1, "the update banner returns when the first-launch quiet period ends, which sends no event"],
  "app/src/vue/demo/demo.js": [1, `${WATCH}; the demo ticket on GitHub (its cook, its pull request) sends no event to the app`],
  "app/src/workstation/station.ts": [3, `${GUARD}; debounce`],
  "app/src/stations/stations.ts": [1, WATCH],
  "runtime/src/ticket-quiet.ts": [1, "the quiet delay of a ticket is a wait by definition"],
  "runtime/src/mise-a-jour/en-service.ts": [1, "announces progress while an update runs"],
  "runtime/src/connexion-max/connecter-cli.ts": [1, GUARD],
  "runtime/src/bac-a-sable/ticket-git.ts": [1, GUARD],
  "runtime/src/relais.ts": [2, "SIGKILL after the grace period of a stop"],
  "runtime/src/station/portes.ts": [1, WATCH],
  "runtime/src/worktree-git.ts": [2, GUARD],
  "runtime/src/tools/call.ts": [1, GUARD],
  "runtime/src/tools/serve.ts": [1, `${WATCH}; a cook's request sends no event to the kitchen`],
  "runtime/src/shared/conversation-channel.ts": [1, "the settle wait of a claim: a claim another station writes at the same moment lands only with time, and sends no event"],
  "runtime/src/tools/spool.ts": [1, "waits for the kitchen's answer file, which sends no event to the cook's command"],
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : /\.(ts|js)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

test("no timer outside the reviewed list", () => {
  const found: Record<string, number> = {};
  for (const dir of ["app/src", "runtime/src"]) {
    for (const file of files(join(ROOT, dir))) {
      if (/(^|[\\/])sleep\.ts$/.test(file)) continue;
      const code = readFileSync(file, "utf8").split("\n").filter((l) => !l.startsWith("import ")).join("\n");
      const n = (code.match(/\bset(Timeout|Interval)\(|\bsleep\(|[=?]\s*sleep\b/g) ?? []).length;
      if (n > 0) found[relative(ROOT, file).replaceAll("\\", "/")] = n;
    }
  }
  const drift = Object.keys({ ...found, ...REVIEWED }).filter((f) => (found[f] ?? 0) !== (REVIEWED[f]?.[0] ?? 0));
  assert.deepEqual(
    drift,
    [],
    `timers changed in: ${drift.join(", ")}. Fix: wait for the event instead of a timer or a sleep (a process exit, a file watch, a callback); if a timer is the only way, ` +
      "add its count and its real reason to REVIEWED in runtime/test/timers.test.ts (a timer that stands in for a missing event is a workaround: do not copy it).",
  );
});
