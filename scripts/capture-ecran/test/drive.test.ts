// The command that drives the app: its rules on their own, then the real thing in a real headless browser.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { promisify } from "node:util";
import { ecrans, piloter } from "../capture.ts";
import { broken, calls, click, type Call, type Moment, random, read, seeded } from "../drive.ts";

const run = promisify(execFile);
const COMMAND = join(import.meta.dirname, "..", "drive.ts");
const NO_BROWSER = (process.platform !== "linux" || process.arch !== "x64") && !process.env.BRIGADE_CAPTURE_CHROME ? "no browser here: BRIGADE_CAPTURE_CHROME=<a Chrome>" : false;
const moment = (over: Partial<Moment> = {}): Moment => ({ calls: 0, focus: "Send", target: null, tickets: ["1", "2"], ...over });
const call = (nom: string, ...args: unknown[]): Call => ({ nom, args, issue: "rendu" });

describe("the rules", () => {
  test("a send issued twice by one action is caught, a read asked twice is not, two different sends are not", () => {
    assert.deepEqual(broken("a", moment(), moment(), [call("lireTitre", 1), call("lireTitre", 1), call("answerDesign", "p", 1), call("answerDesign", "p", 2)]), []);
    assert.deepEqual(broken("a", moment(), moment(), [call("answerDesign", "p", 1), call("answerDesign", "p", 1)]), ['an answer is never sent twice: answerDesign(["p",1]) was sent twice by one action']);
  });

  test("a ticket on the board twice is caught", () => {
    assert.deepEqual(broken("a", moment(), moment({ tickets: ["1", "2", "1"] }), []), ["no ticket is counted twice: ticket 1 is on the board twice"]);
  });

  test("focus on nothing is caught when the element the action used is still there, not when it went away", () => {
    assert.equal(broken("a", moment(), moment({ focus: null, target: { name: "Send", connected: true } }), []).length, 1);
    assert.deepEqual(broken("a", moment(), moment({ focus: null, target: { name: "Send", connected: false } }), []), []);
    assert.deepEqual(broken("a", moment(), moment({ focus: "Send", target: { name: "Send", connected: true } }), []), []);
  });

  test("the same seed gives the same numbers, another seed other ones", () => {
    const draw = (seed: number) => Array.from({ length: 5 }, seeded(seed));
    assert.deepEqual(draw(7), draw(7));
    assert.notDeepEqual(draw(7), draw(8));
  });
});

describe("the command, on the real view", () => {
  test("reads the screen, clicks by accessible name, and says the names when a name is not exactly one element", { skip: NO_BROWSER }, async () => {
    const screen = (await ecrans()).get("tous-les-projets");
    assert.ok(screen);
    await piloter(screen, {}, async (session) => {
      const before = await read(session);
      assert.ok(before.elements.some(({ role, name }) => role === "button" && name === "parade — open"));
      await assert.rejects(click(session, "Add a project"), /2 element\(s\) named so.*« parade — open »/);
      await assert.rejects(click(session, "No such button"), /0 element\(s\)/);
      const asked = (await calls(session)).length;
      await click(session, "parade — open");
      assert.ok((await calls(session)).length > asked, "the click reached the fake bridge");
    });
  });

  test("random actions are the same twice for a seed, and a rule that always fails stops them at the first step", { skip: NO_BROWSER }, async () => {
    const screen = (await ecrans()).get("tous-les-projets");
    assert.ok(screen);
    const play = (seed: number, rules?: Parameters<typeof random>[3]) => piloter(screen, {}, (session) => random(session, seed, 10, rules));
    const [one, again] = [await play(1), await play(1)];
    assert.deepEqual(one, again);
    assert.deepEqual(one.broken, []);
    const stopped = await play(1, { "always": () => ["no"] });
    assert.equal(stopped.played.length, 1);
    assert.match(stopped.broken[0] ?? "", /^always: no \(seed 1, step 1: /);
  });

  test("the command line: a click then a shot writes a PNG, an unknown screen or step exits 2 and drives nothing", { skip: NO_BROWSER }, async () => {
    const file = join(mkdtempSync(join(tmpdir(), "drive-test-")), "x.png");
    await run("node", [COMMAND, "tous-les-projets", "click:parade — open", `shot:${file}`]);
    assert.equal(readFileSync(file).subarray(1, 4).toString("ascii"), "PNG");
    for (const args of [["no-such-screen", "read"], ["tous-les-projets", "dance"], ["tous-les-projets"]]) {
      await assert.rejects(run("node", [COMMAND, ...args]), (error: { code?: number }) => error.code === 2);
    }
  });
});
