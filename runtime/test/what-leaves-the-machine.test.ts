import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { allows } from "../src/sandbox/index.ts";
import { whatLeavesTheMachine } from "../src/what-leaves/index.ts";
import { publishedList } from "../src/station/door-log.ts";
import { readSettings } from "../src/shared/design/review-file.ts";
import { readTools } from "../src/shared/tools-declaration.ts";
import { shownKitchenSettings } from "../src/shared/kitchen-settings-of-project.ts";
import { endpointHosts } from "../src/engine/index.ts";
import { repertoireTemporaire } from "./outils.ts";

const TOOLS = '{"tools":[{"name":"npm-install","command":"x.sh","hosts":["registry.npmjs.org"]},{"name":"capture","command":"y.sh","hosts":["*.cdn.example.org:8443"]}]}';

function project(dir: string, kitchen: string, tools: string, endpoint?: string) {
  const { tools: declared } = readTools(tools);
  const settingsFile = join(dir, "station.json");
  writeFileSync(settingsFile, JSON.stringify(endpoint === undefined ? {} : { engine: "endpoint", endpoint: { baseUrl: endpoint, model: "m" } }));
  const station = { endpointHosts: endpointHosts(settingsFile) };
  const settings = readSettings(kitchen);
  const published = join(dir, "network.json");
  writeFileSync(published, JSON.stringify({ hosts: declared.flatMap((tool) => tool.hosts), services: { ticketStore: "github", codeHost: "github" }, engineHosts: station.endpointHosts }));
  const shown = shownKitchenSettings({ settings, tools: { tools: declared, legacyHosts: [], problems: [] }, closer: { calibration: null, maxRemovedLines: null }, branche: null }, whatLeavesTheMachine(station.endpointHosts));
  const value = shown.rows.find((one) => one.key === "what leaves the machine")?.value ?? "";
  const listed = value.split("\n").flatMap((line) => line.slice(line.indexOf(": ") + 2).split(", ")).filter((host) => host !== "nothing" && host !== "the station itself").map((host) => /^(\*\.)?([^:]+)(?::(\d+))?$/.exec(host) as RegExpExecArray);
  return { value, relay: publishedList({ published })(true), listed };
}

function assertMatchesTheRelay(seen: ReturnType<typeof project>) {
  const named = seen.listed.map(([, star, host, port]) => `${star ?? ""}${host}:${port ?? ""}`);
  const relayed = seen.relay.map((rule) => `${rule.sousDomaines ? "*." : ""}${rule.hote}:${rule.port ?? ""}`);
  assert.deepEqual([...named].sort(), [...relayed].sort());
  for (const [, , host, port] of seen.listed) assert.ok(allows(seen.relay, host as string, port === undefined ? 443 : Number(port)), `${host} is listed but the relay refuses it`);
}

test("a project with a remote engine: the row lists the code host, the Claude API and the engine's host, exactly what the relay lets through", (t) => {
  const seen = project(repertoireTemporaire(t), '{"engines":["endpoint"]}', '{"tools":[]}', "https://models.example.com/v1");
  assert.match(seen.value, /model endpoint: models\.example\.com/);
  assert.match(seen.value, /code host: \*\.github\.com, \*\.githubusercontent\.com/);
  assertMatchesTheRelay(seen);
});

test("a project with a local engine: the row says the station itself, and the relay lets through no host for it", (t) => {
  const seen = project(repertoireTemporaire(t), '{"engines":["endpoint"]}', '{"tools":[]}', "http://localhost:11434/v1");
  assert.match(seen.value, /model endpoint: the station itself/);
  assertMatchesTheRelay(seen);
});

test("a project with tools: each tool's hosts are listed, and they match the relay", (t) => {
  const seen = project(repertoireTemporaire(t), '{"engines":["claude-subscription"]}', TOOLS);
  assert.match(seen.value, /project hosts: .*registry\.npmjs\.org/);
  assert.match(seen.value, /project hosts: .*\*\.cdn\.example\.org:8443/);
  assertMatchesTheRelay(seen);
});

test("a project that declares no engines shows no such row", (t) => {
  assert.equal(project(repertoireTemporaire(t), "{}", TOOLS).value, "");
});
