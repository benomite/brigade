import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { REFUSAL_CODES } from "../../src/shared/index.ts";
import { readSettings } from "../../src/shared/design/review-file.ts";
import { shownKitchenSettings } from "../../src/shared/kitchen-settings-of-project.ts";
import { endpointHosts } from "../../src/shared/index.ts";
import { readTools } from "../../src/shared/tools-declaration.ts";
import { readInService, type InService } from "../../src/update/in-service.ts";
import { DEMO, EXECUTABLE, FIRST_ATTEMPT, FIX, lay, standInCi, TICKET } from "../support/demo-project.ts";
import { fakeGitlab, projectOrigin } from "../support/fake-gitlab.ts";
import { ENV_GIT, FAUX_BWRAP, FAUX_CLAUDE, fauxGh, jusqua, lancementsDuFauxClaude, repertoireTemporaire } from "../outils.ts";

const MAIN = join(import.meta.dirname, "../../src/kitchen/main.ts");
const FETCH_THROUGH_HOST = join(import.meta.dirname, "../aides/fetch-through-host.ts");
const FAKE_CODEX = join(import.meta.dirname, "../aides/fake-codex-endpoint.mjs");
const PAGE = readFileSync(join(import.meta.dirname, "../../../docs/demo-project.md"), "utf8");
const section = PAGE.slice(PAGE.indexOf("## Restrict it: this station only, a model by API only")).replace(/^ {3}/gm, "");
const declaration = JSON.parse(/```json\n([^]*?)\n```/.exec(section)?.[1] ?? "null") as { stations: object; engines: string[] };
const ALLOWED_TRAIT = (declaration.stations as { traits: string[] }).traits[0] as string;

function restrictedProject(t: TestContext) {
  const folder = join(repertoireTemporaire(t), "project");
  cpSync(DEMO, folder, { recursive: true });
  const file = join(folder, ".brigade/kitchen.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ...declaration }));
  return projectOrigin(folder, EXECUTABLE);
}

function modelEndpoint(t: TestContext) {
  const roles: string[] = [];
  const server = createServer((incoming, answer) => { roles.push(String(incoming.headers["x-role"])); answer.end("{}"); });
  t.after(() => void (server.closeAllConnections(), server.close()));
  return new Promise<{ baseUrl: string; roles: string[] }>((done) => server.listen(0, "127.0.0.1", () => done({ baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`, roles })));
}

function codeHost(t: TestContext, host: ReturnType<typeof fakeGitlab>) {
  const server = createServer(async (incoming, answer) => {
    let received = "";
    for await (const chunk of incoming) received += chunk;
    const { url, method, body } = JSON.parse(received) as { url: string; method?: string; body?: string };
    const reply = await host.fetch(url, { method, body });
    if (method !== "GET") console.log("FWD", method, url.slice(30), body?.slice(0, 150), reply.status);
    answer.end(JSON.stringify({ status: reply.status, body: await reply.text() }));
  });
  t.after(() => void (server.closeAllConnections(), server.close()));
  return new Promise<string>((done) => server.listen(0, "127.0.0.1", () => done(`http://127.0.0.1:${(server.address() as { port: number }).port}`)));
}

type Settings = { traits: string[]; engine?: "endpoint"; endpoint?: { baseUrl: string; model: string } };

function station(t: TestContext, clone: string, settings: Settings, hostUrl: string, cookFiles: string) {
  const claudeLaunches = repertoireTemporaire(t);
  const dir = realpathSync.native(repertoireTemporaire(t));
  mkdirSync(join(dir, "kitchen"));
  writeFileSync(join(dir, "kitchen", "projects"), "demo demo/clib main\n");
  cpSync(clone, join(dir, "demo", "depot"), { recursive: true });
  const bin = repertoireTemporaire(t);
  writeFileSync(join(bin, "make"), "#!/bin/sh\necho 'ok test/test_clamp.c'\n", { mode: 0o755 });
  const settingsFile = join(dir, "settings.json");
  writeFileSync(settingsFile, JSON.stringify(settings));
  writeFileSync(join(dir, "doors.json"), JSON.stringify({ projets: { demo: 9 } }));
  const kitchen = spawn(process.execPath, ["--import", FETCH_THROUGH_HOST, MAIN], { env: { ...ENV_GIT, PATH: `${bin}:${process.env.PATH}`, HOME: repertoireTemporaire(t), BRIGADE_STATION_DIR: dir, BRIGADE_STATION_SETTINGS: settingsFile, BRIGADE_KITCHEN_TURN_SECONDS: "0.02", BRIGADE_CLAUDE_BIN: FAUX_CLAUDE, FAUX_CLAUDE_TEMOIN: claudeLaunches, BRIGADE_CODEX_BIN: FAKE_CODEX, BRIGADE_SANDBOX_BIN: FAUX_BWRAP, BRIGADE_SANDBOX_HIDDEN: dir, BRIGADE_STATION_PORTES: join(dir, "doors.json"), BRIGADE_GH_BIN: fauxGh(t).bin, GITLAB_TOKEN: "token", FAKE_HOST_URL: hostUrl, FAKE_COOK_FILES: cookFiles }, stdio: ["ignore", "pipe", "pipe"] });
  t.after(() => void kitchen.kill("SIGKILL"));
  let said = "";
  for (const stream of [kitchen.stdout, kitchen.stderr]) stream.on("data", (chunk: Buffer) => (said += chunk.toString()));
  const stopped = new Promise<void>((done) => kitchen.on("close", () => done()));
  return { stop: () => (kitchen.kill("SIGKILL"), stopped), said: () => said, inService: () => readInService(dir), claudeLaunches: () => lancementsDuFauxClaude(claudeLaunches).length };
}

test("the project's declaration is the one the page shows, and the page's what-leaves row is the one the app shows", () => {
  assert.deepEqual(declaration.engines, ["endpoint"]);
  const settings = readSettings(JSON.stringify({ ...JSON.parse(readFileSync(join(DEMO, ".brigade/kitchen.json"), "utf8")), ...declaration }));
  assert.ok(!("unreadable" in settings), JSON.stringify(settings));
  const rows = (hosts: string[]) => shownKitchenSettings({ settings, tools: { tools: readTools(readFileSync(join(DEMO, ".brigade/tools.json"), "utf8")).tools, legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }, hosts).rows;
  const leaves = (hosts: string[]) => rows(hosts).find((row) => row.key === "what leaves the machine")?.value ?? "";
  assert.ok(section.includes(leaves(["models.example.com"])), leaves(["models.example.com"]));
  assert.ok(section.includes(leaves(["localhost:11434"]).split("\n")[2] as string));
  assert.equal(rows([]).find((row) => row.key === "stations")?.value, JSON.stringify(declaration.stations));
  assert.equal(rows([]).find((row) => row.key === "engines")?.value, "endpoint");
});

test("a ticket of the declared project is cooked from the rail to a merge on the allowed station and engine; another station refuses the project, and a station whose engine is forbidden waits and says why", { skip: process.platform === "win32" && "the kitchen launches no agent on win32" }, async (t) => {
  const { root, bare, clone } = restrictedProject(t);
  const host = fakeGitlab({ project: "demo/clib", bare, ci: standInCi });
  const issue = host.open(TICKET.title, TICKET.body, ["fire"]);
  const cookFiles = join(root, "cook-files");
  lay(cookFiles, { ...FIRST_ATTEMPT, ...FIX });
  const hostUrl = await codeHost(t, host);
  const [model, modelOfOtherStation] = [await modelEndpoint(t), await modelEndpoint(t)];
  const through = (endpoint: { baseUrl: string }, traits: string[]): Settings => ({ engine: "endpoint", endpoint: { baseUrl: endpoint.baseUrl, model: "open-model" }, traits });
  const startStation = (settings: Settings) => station(t, clone, settings, hostUrl, cookFiles);

  const otherStation = startStation(through(modelOfOtherStation, ["eu"]));
  const otherEngine = startStation({ traits: [ALLOWED_TRAIT] });
  const seen: { refused: InService | null; waiting: InService | null } = { refused: null, waiting: null };
  await jusqua(() => {
    [seen.refused, seen.waiting] = [otherStation.inService(), otherEngine.inService()];
    return seen.refused?.causes?.demo !== undefined && /the project allows endpoint$/.test(seen.waiting?.enginesWait?.demo ?? "");
  });
  const { refused, waiting } = seen;
  await Promise.all([otherStation.stop(), otherEngine.stop()]);
  assert.ok((REFUSAL_CODES as readonly string[]).includes("station-not-allowed"));
  assert.equal(refused?.causes?.demo, "station-not-allowed");
  assert.match(refused?.refuses.demo ?? "", /"stations" \{"traits":\["demo-only"\]\} lists no station but ".*" with traits \["eu"\]/);
  assert.match(waiting?.enginesWait?.demo ?? "", /^no agent of the project starts: .*; the project allows endpoint$/);
  assert.deepEqual([issue.labels, issue.notes, host.mrs, host.tip("cook/1")], [["fire"], [], [], null], "neither station took the ticket");
  assert.deepEqual([modelOfOtherStation.roles, otherStation.claudeLaunches(), otherEngine.claudeLaunches()], [[], 0, 0], "no agent of the project ran on a station or an engine the project forbids");

  const allowed = startStation(through(model, [ALLOWED_TRAIT]));
  await jusqua(() => issue.state === "closed");
  const [mr] = host.mrs;
  assert.deepEqual([host.mrs.length, mr?.state, mr?.source_branch, mr?.target_branch], [1, "merged", "cook/1", "main"], allowed.said());
  assert.match(mr?.description ?? "", /^Closes #1\n/);
  assert.ok(host.called.some((call) => call.startsWith("PUT /projects/demo%2Fclib/merge_requests/1/merge")));
  assert.deepEqual([allowed.inService()?.servis, allowed.inService()?.engine?.id, allowed.claudeLaunches()], [["demo"], "endpoint", 0]);
  assert.ok(model.roles.includes("cook") && model.roles.includes("pass"), `the model endpoint was called by ${model.roles.join(", ")}`);
  assert.ok(issue.labels.includes("engine:endpoint:open-model"), `the ticket names the model that cooked it: ${issue.labels.join(", ")}`);
});
