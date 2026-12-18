import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stationDocument, stationPublisher, STATION_FILE } from "../../src/account/github/publication.ts";
import { posixOnly } from "../support/plateforme.ts";

const held = { brigade: "station", nom: "box", machine: "Linux 6.1", version: "1.0", projets: ["brigade"], signeDeVie: "2026-01-01T00:00:00.000Z", cadenceMs: 60000, arreteeLe: null, appairage: null, echus: [], miseAJour: null, connexionMax: null };

function fake(engine: { id: string; fallback: boolean; until: number | null }, document: unknown = held) {
  const root = mkdtempSync(join(tmpdir(), "publication-"));
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "abc123" }));
  const patched: Array<{ files: Record<string, { content: string }> }> = [];
  const gh = async (args: string[], input?: string) => {
    if (args.includes("PATCH")) { patched.push(JSON.parse(input ?? "{}")); return "{}"; }
    return JSON.stringify({ files: { [STATION_FILE]: { content: JSON.stringify(document) } } });
  };
  let clock = 1_000_000;
  const state = { engine };
  const publish = stationPublisher({ root, gh, engine: () => state.engine, now: () => clock });
  return { publish, patched, state, advance: (ms: number) => { clock += ms; } };
}

test("the station publishes the engine in service as `moteur` in its gist's brigade-station.json", async () => {
  const one = fake({ id: "codex", fallback: false, until: null });
  assert.equal(await one.publish(), true);
  const written = JSON.parse(one.patched[0]!.files[STATION_FILE]!.content);
  assert.deepEqual(written.moteur, { id: "codex", fallback: false, until: null });
  assert.equal(written.nom, "box");
  assert.deepEqual(written.projets, ["brigade"]);
});

test("while the main engine's quota is spent, `moteur` names the fallback and when the main engine comes back", async () => {
  const one = fake({ id: "claude", fallback: true, until: 1_700_000_000_000 });
  await one.publish();
  assert.deepEqual(JSON.parse(one.patched[0]!.files[STATION_FILE]!.content).moteur, { id: "claude", fallback: true, until: 1_700_000_000_000 });
});

test("it writes again when the engine changes, not before a beat otherwise", async () => {
  const one = fake({ id: "codex", fallback: false, until: null });
  await one.publish();
  assert.equal(await one.publish(), false);
  one.state.engine = { id: "claude", fallback: true, until: 5 };
  assert.equal(await one.publish(), true);
  one.advance(300_000);
  assert.equal(await one.publish(), true);
  assert.equal(one.patched.length, 3);
});

test("it writes nothing into a gist that is not a station's, and a document keeps no stale `moteur`", async () => {
  const other = fake({ id: "codex", fallback: false, until: null }, { brigade: "other" });
  assert.equal(await other.publish(), false);
  assert.equal(other.patched.length, 0);
  assert.equal("moteur" in stationDocument({ ...held, moteur: { id: "old" } }, undefined, 0), false);
});

const identity = { nom: "box", machine: "Linux 6.1", version: "1.0", coeurs: 4 };

test("a station with no gist creates a secret one holding its engine, keeps it, shows a code, and learns its pairing", async () => {
  const root = mkdtempSync(join(tmpdir(), "publication-"));
  const calls: Array<{ args: string[]; body: Record<string, any> }> = [];
  let gist: Record<string, { content: string }> = {};
  const gh = async (args: string[], input?: string) => {
    const body = input ? JSON.parse(input) : {};
    calls.push({ args, body });
    if (args.includes("POST")) { gist = body.files; return JSON.stringify({ id: "abc123" }); }
    if (args.includes("PATCH")) { gist = { ...gist, ...body.files }; return "{}"; }
    return JSON.stringify({ files: gist });
  };
  const said: string[] = [];
  let clock = 1_000_000;
  const publish = stationPublisher({ root, gh, engine: () => ({ id: "codex", fallback: false, until: null }), identity, projects: () => ["brigade"], now: () => clock, say: (line) => said.push(line) });
  assert.equal(await publish(), true);
  assert.equal(calls[0]!.body.public, false);
  const created = JSON.parse(gist[STATION_FILE]!.content);
  assert.equal(created.brigade, "station");
  assert.deepEqual(created.moteur, { id: "codex", fallback: false, until: null });
  assert.deepEqual(created.projets, ["brigade"]);
  assert.equal(JSON.parse(readFileSync(join(root, "appairage.json"), "utf8")).gist, "abc123");
  const code = /tape ce code dans l'app : ([0-9A-Z]{4}-[0-9A-Z]{4})/.exec(said.join("\n"))?.[1];
  assert.ok(code, "the code is in the log");
  const { createHash } = await import("node:crypto");
  assert.equal(created.appairage.empreinte, createHash("sha256").update(code.replace("-", "")).digest("hex"));
  // the app pairs the gist; the next beat sees it and publishes no code any more
  gist["brigade-appairage.json"] = { content: JSON.stringify({ appaireeLe: "2026-01-01T00:00:00.000Z", empreinte: created.appairage.empreinte }) };
  clock += 300_000;
  assert.equal(await publish(), true);
  assert.equal(calls.at(-1)!.args.includes("PATCH"), true);
  assert.equal(JSON.parse(gist[STATION_FILE]!.content).appairage, null);
  assert.equal(JSON.parse(readFileSync(join(root, "appairage.json"), "utf8")).appairee, true);
});

test("a gist that is gone from GitHub makes the station create another", async () => {
  const root = mkdtempSync(join(tmpdir(), "publication-"));
  writeFileSync(join(root, "appairage.json"), JSON.stringify({ gist: "dead", appairee: true }));
  const calls: string[][] = [];
  const gh = async (args: string[]) => { calls.push(args); if (args.includes("POST")) return JSON.stringify({ id: "beef" }); throw new Error("gh api /gists/dead: HTTP 404 Not Found"); };
  assert.equal(await stationPublisher({ root, gh, engine: () => undefined, identity })(), true);
  assert.equal(JSON.parse(readFileSync(join(root, "appairage.json"), "utf8")).gist, "beef");
});

test("the kitchen's main.ts, started with nothing paired, creates the gist with `moteur` through gh and keeps it in appairage.json", { skip: posixOnly("the fake gh is a /bin/sh script") }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "publication-main-"));
  const log = join(dir, "gh.log");
  const fakeGh = join(dir, "gh");
  writeFileSync(fakeGh, `#!/bin/sh\necho "$@" >> ${log}\ncat >> ${log}\ncase "$*" in *POST*) echo '{"id":"abc123"}';; *) echo '{}';; esac\n`);
  chmodSync(fakeGh, 0o755);
  const station = join(dir, "station");
  mkdirSync(station);
  const child = spawn(process.execPath, [join(import.meta.dirname, "../../src/kitchen/main.ts")], { env: { ...process.env, BRIGADE_GH_BIN: fakeGh, BRIGADE_STATION_DIR: station, BRIGADE_STATION_NOM: "box" }, stdio: "ignore" });
  try {
    for (let i = 0; i < 100 && !(existsSync(join(station, "appairage.json")) && readFileSync(join(station, "appairage.json"), "utf8").includes("abc123")); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  } finally { child.kill(); }
  assert.equal(JSON.parse(readFileSync(join(station, "appairage.json"), "utf8")).gist, "abc123");
  const sent = readFileSync(log, "utf8");
  assert.match(sent, /api -X POST \/gists/);
  assert.match(sent, /brigade-station\.json/);
  assert.match(sent, /moteur/);
});
