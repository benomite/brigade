// The first 15 minutes of a fresh install: no update banner, no "not up to date".
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { QUIET_MS, quietUntil, withoutLateWhenQuiet } from "../src/first-launch-quiet.ts";
import { holdBanner, waitForQuiet } from "../src/vue/update/banner.js";

const T0 = Date.parse("2026-12-10T10:00:00Z");
const folder = () => mkdtempSync(join(tmpdir(), "quiet-"));

function fakeDoc() {
  const make = (): any => ({ className: "", children: [] as unknown[], append(...c: unknown[]) { this.children.push(...c); }, addEventListener() {}, set textContent(v: string) { this.children.push(v); } });
  return { createElement: make } as any;
}
function shown(clock: { at: number }, end: number | null) {
  const place: any = { hidden: true, replaceChildren(...c: unknown[]) { this.count = c.length; }, count: 0 };
  const banner = holdBanner(place, fakeDoc(), { telecharger() {}, installer: () => undefined }, () => clock.at);
  banner.taire(end);
  banner.recevoir({ version: "1.17.26", courante: "1.17.0", url: "https://x/Brigade.dmg" } as never);
  return () => !place.hidden;
}

describe("quiet first launch", () => {
  test("a fresh install is quiet 15 minutes, then the banner shows as today", () => {
    const dir = folder();
    const end = quietUntil({ record: join(dir, "first-launch.json"), projectsFile: join(dir, "app.json"), now: T0 });
    assert.equal(end, T0 + QUIET_MS);
    const clock = { at: T0 + 60_000 };
    const isShown = shown(clock, end);
    assert.equal(isShown(), false);
    // 16 minutes after, the same record gives the same end, and a fresh reading shows the banner.
    clock.at = T0 + 16 * 60_000;
    assert.equal(quietUntil({ record: join(dir, "first-launch.json"), projectsFile: join(dir, "app.json"), now: clock.at }), end);
    assert.equal(shown(clock, end)(), true);
  });

  test("a version notice that arrives before the quiet answer does not flash the banner", () => {
    const place: any = { hidden: true, replaceChildren() {} };
    const banner = holdBanner(place, fakeDoc(), { telecharger() {}, installer: () => undefined }, () => T0 + 60_000);
    banner.recevoir({ version: "1.18.4", courante: "1.18.3", url: "https://x/Brigade.dmg" } as never);
    assert.equal(place.hidden, true);
    banner.taire(T0 + QUIET_MS);
    assert.equal(place.hidden, true);
    banner.taire(null);
    assert.equal(place.hidden, false);
  });

  test("a failed quiet answer means no quiet: the banner shows", async () => {
    const place: any = { hidden: true, replaceChildren() {} };
    const banner = holdBanner(place, fakeDoc(), { telecharger() {}, installer: () => undefined }, () => T0 + 60_000);
    banner.recevoir({ version: "1.18.4", courante: "1.18.3", url: "https://x/Brigade.dmg" } as never);
    assert.equal(place.hidden, true);
    await waitForQuiet(banner, Promise.reject(new Error("bridge failed")));
    assert.equal(place.hidden, false);
  });

  test("the second launch keeps the first moment, even once the projects file exists", () => {
    const dir = folder();
    const record = join(dir, "first-launch.json");
    quietUntil({ record, projectsFile: join(dir, "app.json"), now: T0 });
    writeFileSync(join(dir, "app.json"), "{}");
    assert.equal(quietUntil({ record, projectsFile: join(dir, "app.json"), now: T0 + 60_000 }), T0 + QUIET_MS);
  });

  test("an existing install (a projects file, no record) is not quiet, and the banner shows", () => {
    const dir = folder();
    writeFileSync(join(dir, "app.json"), "{}");
    const end = quietUntil({ record: join(dir, "first-launch.json"), projectsFile: join(dir, "app.json"), now: T0 });
    assert.equal(end, null);
    assert.equal(shown({ at: T0 + 60_000 }, end)(), true);
  });

  test("an existing install, second launch → not quiet either", () => {
    const dir = folder();
    const record = join(dir, "first-launch.json");
    writeFileSync(join(dir, "app.json"), "{}");
    assert.equal(quietUntil({ record, projectsFile: join(dir, "app.json"), now: T0 }), null);
    assert.equal(quietUntil({ record, projectsFile: join(dir, "app.json"), now: T0 + 60_000 }), null);
  });

  test("no \"not up to date\" mark in the quiet minutes, then as today", () => {
    const followed = { partages: [], listePasAJour: { lueLe: null } };
    assert.equal("listePasAJour" in withoutLateWhenQuiet(followed, T0 + QUIET_MS, T0 + 60_000), false);
    assert.deepEqual(withoutLateWhenQuiet(followed, T0 + QUIET_MS, T0 + 16 * 60_000), followed);
    assert.deepEqual(withoutLateWhenQuiet(followed, null, T0 + 60_000), followed);
  });
});
