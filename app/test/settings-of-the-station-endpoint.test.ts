import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readSettingsOfTheStation, shownSettings, tryThenWrite } from "../src/settings-of-the-station.ts";
import type { EndpointTried, TryAnswer } from "../src/engine/endpoint.ts";
import { readEndpoint } from "../../runtime/src/shared/endpoint-settings.ts";
import { engineSettings } from "../../runtime/src/engine/switch.ts";
import { FILE_MODES } from "./helpers/posix.ts";

const COMPUTED = { clone: "/st/clones", worktrees: "/st/worktrees" };
const KEY = "sk-endpoint-secret-12345678";
const inFolder = async (run: (file: string) => Promise<void>) => {
  const root = mkdtempSync(join(tmpdir(), "endpoint-setting-"));
  try { await run(join(root, "station-reglages.json")); } finally { rmSync(root, { recursive: true, force: true }); }
};
function endpointSaying(answer: TryAnswer) {
  const tried: EndpointTried[] = [];
  return { tried, tryOne: async (one: EndpointTried) => (tried.push(one), answer) };
}
const answering = () => endpointSaying({ answers: true, line: "open-model answers at models.example.com" });

test("a model endpoint saved as this computer's engine keeps its key in its own file, never in the settings file nor in what the app reads back; the kitchen reads the model and the key", async () => {
  await inFolder(async (file) => {
    const endpoint = answering();
    const done = await tryThenWrite(file, { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: ` ${KEY}\n` } }, endpoint.tryOne);
    assert.deepEqual(done, { fait: "open-model answers at models.example.com · saved on this computer" });
    assert.deepEqual(endpoint.tried, [{ baseUrl: "https://models.example.com/v1", model: "open-model", key: KEY }]);
    const written = readFileSync(file, "utf8");
    assert.ok(!written.includes(KEY), written);
    const keyFile = join(file, "..", "endpoint-key");
    assert.deepEqual(JSON.parse(written), { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", keyFile } });
    assert.equal(readFileSync(keyFile, "utf8"), KEY);
    const shown = shownSettings(readSettingsOfTheStation(file, COMPUTED), join(file, ".."));
    assert.ok(!JSON.stringify(shown).includes(KEY));
    assert.deepEqual("refus" in shown ? null : [shown.engine, shown.endpoint], ["endpoint", { baseUrl: "https://models.example.com/v1", host: "models.example.com", model: "open-model", key: true }]);
    const kitchen = readEndpoint(file);
    assert.deepEqual("endpoint" in kitchen ? [engineSettings(file)().engine, kitchen.endpoint.model, kitchen.endpoint.key, kitchen.endpoint.host] : kitchen.missing, ["endpoint", "open-model", KEY, "models.example.com"]);
  });
});

test("the key file is readable by its owner only", { skip: FILE_MODES }, async () => {
  await inFolder(async (file) => {
    await tryThenWrite(file, { fallbackEngine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: KEY } }, answering().tryOne);
    assert.equal(statSync(join(file, "..", "endpoint-key")).mode & 0o777, 0o600);
  });
});

test("an endpoint that does not answer is not saved: the line says why, and nothing is written", async () => {
  await inFolder(async (file) => {
    writeFileSync(file, JSON.stringify({ engine: "claude-subscription" }));
    const before = readFileSync(file, "utf8");
    const done = await tryThenWrite(file, { engine: "endpoint", endpoint: { baseUrl: "http://localhost:11434/v1", model: "local", key: KEY } }, endpointSaying({ answers: false, line: "localhost:11434 does not answer: ECONNREFUSED" }).tryOne);
    assert.deepEqual(done, { refus: "nothing was saved: localhost:11434 does not answer: ECONNREFUSED" });
    assert.equal(readFileSync(file, "utf8"), before);
    assert.equal(existsSync(join(file, "..", "endpoint-key")), false);
  });
});

test("an address that is not http(s) or a missing model is refused before anything is tried", async () => {
  await inFolder(async (file) => {
    const endpoint = answering();
    for (const asked of [{ baseUrl: "models.example.com", model: "m" }, { baseUrl: "ftp://models.example.com", model: "m" }, { baseUrl: "https://models.example.com/v1", model: " " }]) {
      assert.ok("refus" in (await tryThenWrite(file, { engine: "endpoint", endpoint: asked }, endpoint.tryOne)), JSON.stringify(asked));
    }
    assert.deepEqual(endpoint.tried, []);
    assert.equal(existsSync(file), false);
  });
});

test("choosing the model endpoint before it has an address and a model is refused: nothing cooks on an endpoint no one gave", async () => {
  await inFolder(async (file) => {
    for (const change of [{ engine: "endpoint" }, { fallbackEngine: "endpoint" }]) {
      assert.deepEqual(await tryThenWrite(file, change), { refus: "nothing was changed: the model endpoint has no address and model yet", detail: "give them, then try and save" });
    }
    assert.equal(existsSync(file), false);
  });
});

test("saved again with no key, the endpoint keeps its key for the same host and is tried with it; a new host gets no key, and the old key file goes", async () => {
  await inFolder(async (file) => {
    const keyFile = join(file, "..", "endpoint-key");
    await tryThenWrite(file, { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: KEY } }, answering().tryOne);
    const same = answering();
    assert.ok("fait" in (await tryThenWrite(file, { endpoint: { baseUrl: "https://models.example.com/v2", model: "other-model" } }, same.tryOne)));
    assert.deepEqual(same.tried.map(({ key }) => key), [KEY]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).endpoint, { baseUrl: "https://models.example.com/v2", model: "other-model", keyFile });
    const moved = answering();
    assert.ok("fait" in (await tryThenWrite(file, { endpoint: { baseUrl: "http://localhost:11434/v1", model: "local" } }, moved.tryOne)));
    assert.deepEqual(moved.tried.map(({ key }) => key), [null]);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).endpoint, { baseUrl: "http://localhost:11434/v1", model: "local" });
    assert.equal(existsSync(keyFile), false);
  });
});

test("a change of the folders, hosts or engines with no endpoint keeps the saved endpoint and its key as they are", async () => {
  await inFolder(async (file) => {
    await tryThenWrite(file, { engine: "endpoint", endpoint: { baseUrl: "https://models.example.com/v1", model: "open-model", key: KEY } }, answering().tryOne);
    const endpoint = answering();
    assert.ok("fait" in (await tryThenWrite(file, { hotes: ["registry.npmjs.org"], fallbackEngine: "claude-subscription" }, endpoint.tryOne)));
    assert.deepEqual(endpoint.tried, []);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).endpoint, { baseUrl: "https://models.example.com/v1", model: "open-model", keyFile: join(file, "..", "endpoint-key") });
  });
});
