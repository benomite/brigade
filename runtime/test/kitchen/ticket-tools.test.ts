// A ticket that needs a tool goes to a station that holds the tool's secret and provides its capability; a station lacking one does
// not take it, and the ticket says once what is missing and where. The secret is checked by name, its value never read out.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Tool } from "../../src/shared/tools-declaration.ts";
import { TOOLS_DECLARATION } from "../../src/shared/tools-declaration.ts";
import { capabilitiesOf, checkTool, declaredTools, secretNames, toolsOf, type StationTools } from "../../src/tools/ticket-tools.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { ENV_GIT } from "../outils.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { fakeGh, origin } from "../support/fake-kitchen.ts";

const VOICE: Tool = { name: "voice", command: "tools/voice.sh", hosts: ["api.elevenlabs.io"], secret: "ELEVENLABS_API_KEY" };
const GODOT: Tool = { name: "godot", command: "tools/godot.sh", hosts: ["godotengine.org"], capability: "godot" };
const station = (name: string, secrets: string[] = [], capabilities: string[] = []): StationTools => ({ name, secrets: new Set(secrets), capabilities: new Set(capabilities) });

// One station's kitchen on the shared fake GitHub; `launched` collects its cooks.
function stationKitchen(fake: ReturnType<typeof fakeGh>, has: StationTools, declared: Tool[], lines: string[]) {
  const { root, clone } = origin(), env = { ...ENV_GIT };
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: "true", args: [], input, cwd, env, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line),
    tools: { station: () => has, declared: async () => declared },
  });
  return kitchen;
}

test("a ticket that needs the voice tool is not taken by the station without ELEVENLABS_API_KEY, and goes to the one that holds it", async () => {
  const fake = fakeGh();
  const issue = fake.add("Voice the intro", ["fire"], "Tools: voice");
  const bare: string[] = [], holder: string[] = [];
  const without = stationKitchen(fake, station("bare"), [VOICE], bare), has = stationKitchen(fake, station("holder", ["ELEVENLABS_API_KEY"]), [VOICE], holder);
  await without.turn();
  assert.equal(bare.some((line) => line.includes(`#${issue} taken`)), false, bare.join("\n"));
  await has.turn();
  assert.equal(holder.some((line) => line.includes(`#${issue} taken`)), true, holder.join("\n"));
});

test("with no station holding the secret, the ticket gets one comment naming it and the station, and no second one on the next rounds", async () => {
  const fake = fakeGh();
  const issue = fake.add("Voice the intro", ["fire"], "Tools: voice");
  const lines: string[] = [];
  const kitchen = stationKitchen(fake, station("bare"), [VOICE], lines);
  for (let i = 0; i < 5; i++) await kitchen.turn();
  const said = (fake.issues.get(issue)?.comments ?? []).filter((body) => body.includes("ELEVENLABS_API_KEY"));
  assert.equal(said.length, 1, said.join("\n---\n"));
  assert.match(said[0] ?? "", /needs the secret ELEVENLABS_API_KEY, which station “bare” does not hold/);
  assert.equal(lines.some((line) => line.includes(`#${issue} taken`)), false);
});

test("the same for a missing capability: not taken, one comment naming `godot`, then the station that provides it takes it", async () => {
  const fake = fakeGh();
  const issue = fake.add("Build the scene", ["fire"], "Tools: godot");
  const bare: string[] = [], holder: string[] = [];
  const without = stationKitchen(fake, station("bare"), [GODOT], bare);
  for (let i = 0; i < 4; i++) await without.turn();
  const said = (fake.issues.get(issue)?.comments ?? []).filter((body) => body.includes("godot"));
  assert.equal(said.length, 1, said.join("\n---\n"));
  assert.match(said[0] ?? "", /needs the capability godot, which station “bare” does not provide/);
  await stationKitchen(fake, station("holder", [], ["godot"]), [GODOT], holder).turn();
  assert.equal(holder.some((line) => line.includes(`#${issue} taken`)), true, holder.join("\n"));
});

test("a cook that asks for a tool its station lacks is not run, and gets the same message", () => {
  const check = checkTool("voice", [VOICE], station("bare"));
  assert.deepEqual(check, { ok: false, message: "The tool “voice” needs the secret ELEVENLABS_API_KEY, which station “bare” does not hold." });
  assert.deepEqual(checkTool("godot", [GODOT], station("bare")), { ok: false, message: "The tool “godot” needs the capability godot, which station “bare” does not provide." });
  assert.deepEqual(checkTool("voice", [VOICE], station("holder", ["ELEVENLABS_API_KEY"])), { ok: true });
  assert.equal(checkTool("nope", [VOICE], station("holder")).ok, false);
});

test("a secret is checked by its name: the value is never returned, and an empty value is no secret", () => {
  const dir = mkdtempSync(join(tmpdir(), "secrets-"));
  const file = join(dir, "web.env");
  writeFileSync(file, "# keys\nELEVENLABS_API_KEY=abc-not-to-be-read\nexport GODOT_TOKEN=\"x\"\nEMPTY=\n");
  const names = secretNames(file);
  assert.deepEqual([...names].sort(), ["ELEVENLABS_API_KEY", "GODOT_TOKEN"]);
  assert.equal(JSON.stringify([...names]).includes("not-to-be-read"), false);
  assert.deepEqual([...secretNames(join(dir, "absent"))], []);
});

test("a ticket states its tools on a `Tools:` line; a station states its capabilities in BRIGADE_STATION_PROVIDES", () => {
  assert.deepEqual(toolsOf("Do it.\n\nTools: voice, godot\nMore."), ["voice", "godot"]);
  assert.deepEqual(toolsOf("no tools here"), []);
  assert.deepEqual([...capabilitiesOf({ BRIGADE_STATION_PROVIDES: "godot, macos" })].sort(), ["godot", "macos"]);
});

test("the declaration is read on origin/main, even when the clone's local main lags behind it", async () => {
  const { clone, seed } = origin();
  mkdirSync(join(seed, ".brigade"), { recursive: true });
  writeFileSync(join(seed, TOOLS_DECLARATION), JSON.stringify({ tools: [VOICE] }));
  execFileSync("git", ["-C", seed, "add", "."]);
  execFileSync("git", ["-C", seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "declare"]);
  execFileSync("git", ["-C", seed, "push", "-q", "origin", "HEAD:main"]);
  execFileSync("git", ["-C", clone, "fetch", "-q", "origin"]); // origin/main moves, the local `main` does not
  assert.deepEqual((await declaredTools(gitCli({ ...ENV_GIT }, clone), clone, "main")).map((tool) => tool.name), ["voice"]);
});

test("a cook of a ticket that names a tool is told the command, by a path that exists whatever the project", async () => {
  const fake = fakeGh();
  fake.add("Voice the intro", ["fire"], "Tools: voice");
  const { root, clone } = origin(), env = { ...ENV_GIT }, inputs: string[] = [];
  const kitchen = openKitchen({
    repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh: fake.gh, git: gitCli(env, clone),
    launch: (kind: Kind, cwd, _write, _calibration, input) => { if (kind === "cook") inputs.push(input ?? ""); return { command: "true", args: [], input, cwd, env, secrets: {} }; },
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
    tools: { station: () => station("holder", ["ELEVENLABS_API_KEY"]), declared: async () => [VOICE] },
  });
  await kitchen.turn();
  const command = /`node (\S+) <outil>/.exec(inputs[0] ?? "")?.[1];
  assert.ok(command !== undefined && isAbsolute(command) && existsSync(command), inputs[0] ?? "");
  assert.match(inputs[0] ?? "", /Ce ticket utilise : voice/);
});
