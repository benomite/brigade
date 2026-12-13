// #5644: on the real first launch (no project, the welcome sheet open) the background line is in front of the newcomer,
// and the app is told it was seen only then — never while it is covered.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ecrans, piloter } from "../capture.ts";
import { calls, click } from "../drive.ts";

const NO_BROWSER = (process.platform !== "linux" || process.arch !== "x64") && !process.env.BRIGADE_CAPTURE_CHROME ? "no browser here: BRIGADE_CAPTURE_CHROME=<a Chrome>" : false;
const seen = async (session: Parameters<typeof calls>[0]) => (await calls(session)).filter((one) => one.nom === "avisDeFondVu").length;
const covered = `(() => { const box = document.getElementById("avis-de-fond").getBoundingClientRect(); const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return !document.getElementById("avis-de-fond").contains(top); })()`;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("the background line on the first launch", () => {
  test("with the welcome open, the line is not covered, and the app is told it was seen", { skip: NO_BROWSER }, async () => {
    const screen = (await ecrans()).get("projet-5644-avis-de-fond-bienvenue");
    assert.ok(screen);
    await piloter(screen, {}, async (session) => {
      assert.equal(await session.evaluer(`!document.getElementById("bienvenue").hidden`), true, "the welcome is open");
      assert.equal(await session.evaluer(`!document.getElementById("avis-de-fond").hidden`), true, "the line is shown");
      assert.equal(await session.evaluer(covered), false, "the line is not under the welcome");
      await wait(600);
      assert.equal(await seen(session), 1);
    });
  });
});
