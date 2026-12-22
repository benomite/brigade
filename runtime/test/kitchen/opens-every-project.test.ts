// The kitchen opens every project before any turn runs: a first turn that takes long never hides the next projects from
// `en-service`, which the station's update waits for after a restart (#6149).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { lireEnService } from "../../src/mise-a-jour/en-service.ts";
import { depotGit, ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, jusqua, repertoireTemporaire } from "../outils.ts";
import { posixOnly } from "../support/plateforme.ts";

test("every project is served from the start, while the first one's turn still waits on GitHub (#6149)", { skip: posixOnly("the kitchen launches no agent on win32") }, async (t) => {
  const { clone } = depotGit(t);
  const station = realpathSync.native(repertoireTemporaire(t));
  mkdirSync(join(station, "kitchen"));
  writeFileSync(join(station, "kitchen", "projects"), "first acme/first v2\nsecond acme/second v2\n");
  for (const name of ["first", "second"]) cpSync(clone, join(station, name, "depot"), { recursive: true });
  // A GitHub that answers nothing for longer than the test: the first project's turn never ends while it runs; a short turn rewrites `en-service` every 200 ms.
  const gh = join(repertoireTemporaire(t), "gh");
  writeFileSync(gh, "#!/bin/sh\nexec sleep 3\n", { mode: 0o755 });
  const kitchen = spawn(process.execPath, [join(import.meta.dirname, "../../src/kitchen/main.ts")], { env: { ...ENV_GIT, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: station, BRIGADE_STATION_PORTES: join(station, "no-gates"), BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: station, BRIGADE_GH_BIN: gh, BRIGADE_KITCHEN_TURN_SECONDS: "0.2" }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  kitchen.stdout.on("data", (chunk: Buffer) => (said += chunk.toString()));
  kitchen.stderr.on("data", (chunk: Buffer) => (said += chunk.toString()));
  await jusqua(() => (lireEnService(station)?.servis.length ?? 0) === 2).catch(() => assert.fail(`en-service: ${JSON.stringify(lireEnService(station))}\n${said}`));
  assert.deepEqual(lireEnService(station)?.servis, ["first", "second"]);
  assert.doesNotMatch(said, /first: turn failed/, "the first project's turn has not ended yet");
});
