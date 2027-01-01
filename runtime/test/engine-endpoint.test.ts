// The engine on a model reached by a standard API (#6562): Codex's launcher with a custom provider, a fake endpoint, the relay's host, the settings it refuses without.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { endpoint, endpointFor } from "../src/engine/endpoint/endpoint.ts";
import { ENGINES, engineSwitch, missingSafeguard, SAFEGUARDS, startAgent } from "../src/engine/index.ts";
import { launcherOf } from "../src/launch/kitchen-launch.ts";
import { maskCredentials } from "../src/relay/credentials.ts";
import { allows } from "../src/sandbox/network.ts";
import { allowlistPublisher, publishedList } from "../src/station/door-log.ts";
import { endpointHosts } from "../src/shared/index.ts";

const folder = () => mkdtempSync(join(tmpdir(), "endpoint-"));
const noDeclaration = async () => "";
const lines = (...events: object[]) => events.map((one) => JSON.stringify(one)).join("\n") + "\n";

function settingsOf(declared: object): string {
  const file = join(folder(), "settings.json");
  writeFileSync(file, JSON.stringify(declared));
  return file;
}
const request = (settings: string | undefined) => ({ role: "cook", calibration: { model: "claude-model", effort: "high" }, input: "SECRET INSTRUCTION", cwd: "/w", write: true, environment: { PATH: "/bin", ...(settings === undefined ? {} : { BRIGADE_STATION_SETTINGS: settings }) }, privateTemp: folder(), relay: { HTTPS_PROXY: "http://127.0.0.1:9" }, sandbox: (command: string, args: string[]) => ({ commande: command, args }) }) as const;
const withKey = (baseUrl: string) => {
  const keyFile = join(folder(), "key");
  writeFileSync(keyFile, "sk-endpoint-key-12345678\n");
  return { keyFile, settings: settingsOf({ engine: "endpoint", endpoint: { baseUrl, model: "open-model", keyFile } }) };
};

test("a launch runs the Codex launcher on the endpoint's model and sends the key to the fake endpoint only", async () => {
  const seen: string[] = [];
  const server = createServer((incoming, answer) => { seen.push(String(incoming.headers.authorization)); answer.end("{}"); });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  try {
    const baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
    const { settings } = withKey(baseUrl);
    const launch = startAgent(endpoint, "codex", request(settings));
    assert.equal(launch.args[launch.args.indexOf("--model") + 1], "open-model");
    assert.equal(launch.model, "open-model");
    assert.ok(launch.args.includes('model_provider="brigade-endpoint"'));
    assert.ok(launch.args.includes(`model_providers.brigade-endpoint={name="Model endpoint", base_url=${JSON.stringify(baseUrl)}, wire_api="responses", env_key="BRIGADE_ENDPOINT_API_KEY"}`));
    assert.ok(!launch.args.join(" ").includes("sk-endpoint-key"));
    assert.ok(!launch.args.join(" ").includes("SECRET"));
    assert.equal(launch.env.BRIGADE_ENDPOINT_API_KEY, "sk-endpoint-key-12345678");
    assert.equal(launch.env.BRIGADE_STATION_SETTINGS, undefined);
    assert.equal(launch.env.HTTPS_PROXY, "http://127.0.0.1:9");
    const fakeCodex = join(folder(), "codex.mjs");
    writeFileSync(fakeCodex, 'const url = process.argv.join(" ").match(/base_url="([^"]+)"/)[1]; await fetch(url + "/responses", { method: "POST", headers: { authorization: "Bearer " + process.env.BRIGADE_ENDPOINT_API_KEY } });');
    const ran = spawn(process.execPath, [fakeCodex, ...launch.args], { env: { ...launch.env, HTTPS_PROXY: "" }, stdio: "inherit" });
    assert.equal(await new Promise((done) => ran.on("close", done)), 0);
    assert.deepEqual(seen, ["Bearer sk-endpoint-key-12345678"]);
  } finally { server.closeAllConnections(); server.close(); }
});

test("a local endpoint with no key needs no key variable, and the key of the account never reaches the agent", () => {
  const settings = settingsOf({ endpoint: { baseUrl: "http://localhost:11434/v1", model: "local-model" } });
  const launch = startAgent(endpoint, "codex", { ...request(settings), environment: { ...request(settings).environment, OPENAI_API_KEY: "sk-account", CODEX_API_KEY: "sk-account" } });
  assert.ok(launch.args.includes('model_providers.brigade-endpoint={name="Model endpoint", base_url="http://localhost:11434/v1", wire_api="responses"}'));
  assert.deepEqual([launch.env.BRIGADE_ENDPOINT_API_KEY, launch.env.OPENAI_API_KEY, launch.env.CODEX_API_KEY], [undefined, undefined, undefined]);
});

test("the key is masked like the other engines' credentials, and its file is the credential file the sandbox hides", () => {
  const { keyFile, settings } = withKey("https://api.example.fr/v1");
  const env = { BRIGADE_STATION_SETTINGS: settings };
  assert.equal(endpoint.credentialFile(env), keyFile);
  endpoint.retainCredential(env);
  assert.ok(!maskCredentials("log sk-endpoint-key-12345678 end").texte.includes("sk-endpoint-key"));
  assert.equal(endpoint.credentialFile({}), null);
});

async function publishedRules(settings: object, hostOf = (file: string) => endpointHosts(file)) {
  const file = settingsOf(settings), published = join(folder(), "network.json");
  await allowlistPublisher(published, "main", noDeclaration, () => {}, () => undefined, () => hostOf(file))();
  return publishedList({ published })(true);
}

test("the relay lets the agent reach the endpoint's host and port, and nothing more", async () => {
  const rules = await publishedRules({ engine: "endpoint", endpoint: { baseUrl: "https://llm.region.example.fr/v1", model: "m" } });
  assert.equal(allows(rules, "llm.region.example.fr", 443), true);
  assert.equal(allows(rules, "other.example.fr", 443), false);
  assert.equal(allows(rules, "sub.llm.region.example.fr", 443), false);
  assert.equal(allows(rules, "github.com", 443), true);
  const onPort = await publishedRules({ fallbackEngine: "endpoint", endpoint: { baseUrl: "https://llm.region.example.fr:8443/v1", model: "m" } });
  assert.deepEqual([allows(onPort, "llm.region.example.fr", 8443), allows(onPort, "llm.region.example.fr", 443)], [true, false]);
});

test("an endpoint on the station itself, or on an engine the station does not use, opens nothing", async () => {
  const hostsOf = (settings: object) => endpointHosts(settingsOf(settings));
  assert.deepEqual(hostsOf({ engine: "endpoint", endpoint: { baseUrl: "http://localhost:11434/v1", model: "m" } }), ["localhost:11434"]);
  const rules = await publishedRules({ engine: "endpoint", endpoint: { baseUrl: "http://localhost:11434/v1", model: "m" } });
  assert.equal(allows(rules, "localhost", 11434), false);
  assert.deepEqual(hostsOf({ engine: "claude-subscription", endpoint: { baseUrl: "https://llm.example.fr/v1", model: "m" } }), []);
  assert.deepEqual(hostsOf({ engine: "endpoint" }), []);
});

test("an engine whose settings lack the URL, the model or a readable key file refuses to start and says what is missing", () => {
  const empty = join(folder(), "empty-key");
  mkdirSync(empty);
  const refusal = (settings: string | undefined) => assert.throws(() => startAgent(endpoint, "codex", request(settings)), /engine Model endpoint cannot start: (.*)/);
  const message = (settings: string | undefined) => { try { startAgent(endpoint, "codex", request(settings)); return ""; } catch (error) { return (error as Error).message; } };
  refusal(undefined);
  assert.match(message(undefined), /names no settings file/);
  assert.match(message(settingsOf({ endpoint: { model: "m" } })), /no endpoint\.baseUrl/);
  assert.match(message(settingsOf({ endpoint: { baseUrl: "https://x.example.fr" } })), /no endpoint\.model/);
  assert.match(message(settingsOf({ endpoint: { baseUrl: "ftp://x", model: "m" } })), /not an http\(s\) URL/);
  assert.match(message(settingsOf({ endpoint: { baseUrl: "https://x.example.fr", model: "m", keyFile: "/nonexistent/key" } })), /keyFile “\/nonexistent\/key” is unreadable/);
  assert.match(message(settingsOf({})), /no endpoint\.baseUrl.*no endpoint\.model/);
});

test("the engine supplies the three safeguards, and startAgent refuses it when the Codex CLI cannot", () => {
  const station = { version: "codex-cli 0.50.1", platform: "linux", enclosure: true } as const;
  assert.ok(ENGINES.includes(endpoint));
  assert.equal(missingSafeguard(endpoint), null);
  assert.equal(missingSafeguard(endpointFor(station)), null);
  const old = endpointFor({ ...station, version: "codex-cli 0.20.0" });
  assert.equal(missingSafeguard(old), `engine Model endpoint cannot supply the safeguard "network-filter": ${SAFEGUARDS["network-filter"]}`);
  assert.throws(() => startAgent(old, "codex", request(withKey("https://x.example.fr").settings)), /safeguard "network-filter"/);
  const noSandbox = launcherOf({ project: "demo", env: { HOME: "/h" }, binary: "claude", engines: [endpoint], probes: { plateforme: "linux", existe: () => true }, codexVersion: () => station.version, state: "/s", clone: "/c", worktrees: "/w", hosts: () => [], portOf: () => null } as never);
  assert.equal((noSandbox as { refused: string }).refused, `no agent launched: engine Model endpoint cannot supply the safeguard "isolation": ${SAFEGUARDS.isolation}`);
});

test("the engine reads its quota and its stream so that the switch falls back, then comes back", () => {
  const stream = lines(
    { type: "item.completed", item: { type: "agent_message", text: "done" } },
    { type: "turn.completed", usage: { input_tokens: 4, output_tokens: 3 } },
    { type: "turn.failed", error: { message: "rate limit exceeded, please try again in 2 minutes" } },
  );
  assert.deepEqual(endpoint.readAnswers(stream), ["done"]);
  assert.equal(endpoint.readQuota(stream), 7);
  assert.equal(endpoint.readQuotaEnd(stream, 1000), 1000 + 12e4);
  assert.equal(endpoint.readQuotaEnd(lines({ type: "error", message: "connection refused" })), null);
  const quotaDay = lines({ type: "error", message: "You've hit your usage limit, try again at Dec 16th, 2099 3:04 AM." });
  const end = Date.parse("Dec 16, 2099 3:04 AM");
  assert.equal(endpoint.readQuotaEnd(quotaDay), end);
  const dir = folder();
  let clock = 1000;
  const other = { ...endpoint, id: "other", name: "other" };
  const sw = engineSwitch({ engines: [endpoint, other], settings: () => ({ engine: "endpoint", fallbackEngine: "other" }), file: join(dir, "quota.json"), now: () => clock });
  sw.observe("endpoint", quotaDay);
  assert.deepEqual(sw.state(), { id: "other", fallback: true, until: end });
  clock = end + 1;
  assert.equal(sw.state().id, "endpoint");
});
