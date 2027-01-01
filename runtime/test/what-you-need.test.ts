import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINES, engineOf, missingSafeguard } from "../src/engine/index.ts";
import { MINIMUM_VERSION } from "../src/shared/index.ts";
import { ENGINES_SHOWN } from "../src/shared/engines-shown.ts";

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const STATION_PLATFORMS: { platform: NodeJS.Platform; enclosure: boolean }[] = [{ platform: "darwin", enclosure: false }, { platform: "linux", enclosure: true }];
const ONE_ENGINE = /one engine among those Brigade supports, remote or local/;

const readmeLines = read("README.md").split("\n").filter((line) => line.startsWith("**What you need:**"));
const home = read("site/index.html");
const homeLines = [...home.matchAll(/<p class="lead what-you-need">([\s\S]*?)<\/p>/g)].map((one) => one[1]!);

test("the README and the site home say in one line what you need: one engine among those Brigade supports, each one named", () => {
  for (const [where, lines] of [["README.md", readmeLines], ["site/index.html", homeLines]] as const) {
    assert.equal(lines.length, 1, `${where} says what you need in one line: « **What you need:** » in the README, <p class="lead what-you-need"> on the home`);
    assert.match(lines[0]!, ONE_ENGINE, `${where}: what you need is one engine among those Brigade supports, remote or local`);
    for (const one of ENGINES_SHOWN) assert.ok(lines[0]!.includes(one.name), `${where} names ${one.name}, an engine of runtime/src/shared/engines-shown.ts: name every engine the station offers`);
  }
  assert.ok(home.indexOf('class="lead what-you-need"') < home.indexOf('class="rail"'), "the home says it on its first screen");
});

test("every engine Brigade names is offered by a station on at least one supported platform", () => {
  for (const one of ENGINES) {
    const offeredOn = STATION_PLATFORMS.filter((station) => missingSafeguard(engineOf(one, { binary: "engine", ...station, version: () => MINIMUM_VERSION })) === null);
    assert.ok(offeredOn.length > 0, `${one.name} is named as supported, yet no station platform supplies its three safeguards: offer it on one, or take it out of runtime/src/shared/engines-shown.ts and the texts`);
  }
  assert.deepEqual(ENGINES_SHOWN.map((one) => one.id), ENGINES.map((one) => one.id));
});

test("no sentence of the README or the site ties Brigade to one engine vendor", () => {
  const site = readdirSync(join(ROOT, "site"), { recursive: true, encoding: "utf8" }).filter((f) => /\.(html|txt|json)$/.test(f)).map((f) => `site/${f}`);
  const tied = /Claude Code agents|your (own )?Claude (Max )?subscription|Claude (Max )?subscription is required|Claude only|an API key does not fit|Runs on your Claude|is a Claude( Code)? session|Agents run on Claude Code today|other engines are the next step/i;
  for (const path of ["README.md", ...site]) assert.doesNotMatch(read(path), tied, `${path} says Brigade needs one vendor's engine: say « one engine among those Brigade supports » and name them (runtime/src/shared/engines-shown.ts)`);
});
