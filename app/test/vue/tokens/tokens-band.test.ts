import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { holdTheTokensBand } from "../../../src/vue/tokens/tokens-band.js";
import { source } from "../../../src/vue/tokens/source.js";
import { Fake, repos } from "../../helpers/false-vue.ts";

const THE_REAL = { ...source };
afterEach(() => void Object.assign(source, THE_REAL));

const period = (roles: Record<string, number>, work: Record<string, number>, noTicket: Record<string, number> = { cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 }) => ({ roles, noTicket, total: Object.values(roles).reduce((sum, one) => sum + one, 0), work });
const DAY = period({ cook: 120_000, pass: 30_000, manager: 4_000, supervisor: 0, closer: 1_500_000 }, { merged: 3, sentBack: 1, reworked: 2 }, { cook: 0, pass: 0, manager: 4_000, supervisor: 0, closer: 0 });
const WEEK = period({ cook: 900_000, pass: 200_000, manager: 50_000, supervisor: 10_000, closer: 0 }, { merged: 12, sentBack: 4, reworked: 5 }, { cook: 0, pass: 0, manager: 50_000, supervisor: 10_000, closer: 0 });

async function shown(reading: unknown, { rejects = false }: { rejects?: boolean } = {}) {
  Object.assign(source, { lire: async () => (rejects ? Promise.reject(new Error("boom")) : reading) });
  const band = holdTheTokensBand({ createElement: (tag: string) => new Fake(tag) });
  band.lire("parade");
  for (let i = 0; i < 3; i++) await repos();
  return band.element as unknown as Fake;
}
const block = (band: Fake, title: string): Fake => band.descendants().find((one) => one.dataset.periode === title) ?? assert.fail(`no block for ${title}`);

test("the project shows the day and the week, each with the command's total and its tokens by role", async () => {
  const band = await shown({ day: DAY, week: WEEK });
  const day = block(band, "Today");
  assert.match(day.textContent, /1\.7M tokens/);
  assert.deepEqual(
    day.descendants().filter((one) => one.className === "tokens-roles").flatMap((list) => list.descendants().filter((one) => one.className === "tokens-role")).map((one) => `${one.dataset.role}:${one.textContent}`),
    ["manager:4k", "cook:120k", "pass:30k", "supervisor:0", "closer:1.5M"],
  );
  assert.match(block(band, "This week").textContent, /1\.2M tokens/);
});

test("the role bar splits the total, so what is spent on no ticket stays under its role", async () => {
  const day = block(await shown({ day: DAY, week: WEEK }), "Today");
  const widths = day.descendants().filter((one) => one.className === "tokens-part").map((one) => Number.parseFloat(one.style.getPropertyValue("width")));
  assert.equal(widths.length, 5);
  assert.ok(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 100) < 1e-9);
});

test("the project shows, for the day and the week, the tokens spent on no ticket with each role's mark", async () => {
  const band = await shown({ day: DAY, week: WEEK });
  const lines = (title: string) => block(band, title).descendants().filter((one) => one.className === "tokens-sans-ticket").flatMap((list) => list.descendants().filter((one) => one.className === "tokens-role")).map((one) => `${one.dataset.role}:${one.textContent}`);
  assert.deepEqual(lines("Today"), ["manager:4k", "cook:0", "pass:0", "supervisor:0", "closer:0"]);
  assert.deepEqual(lines("This week"), ["manager:50k", "cook:0", "pass:0", "supervisor:10k", "closer:0"]);
});

test("the band keeps the rail's margin, like the other blocks of the project view", () => {
  const css = readFileSync(new URL("../../../src/vue/tokens/tokens-band.css", import.meta.url), "utf8");
  assert.match(css, /\.tokens-du-projet \{[^}]*margin: var\(--pas-3\) var\(--pas-4\) 0;/);
});

test("next to the tokens, the project shows the work bought: tickets merged, sent back, reworked", async () => {
  const band = await shown({ day: DAY, week: WEEK });
  const words = (title: string) => block(band, title).descendants().filter((one) => one.className === "tokens-travail-ligne").map((one) => one.textContent);
  assert.deepEqual(words("Today"), ["3 merged", "1 sent back", "2 reworked"]);
  assert.deepEqual(words("This week"), ["12 merged", "4 sent back", "5 reworked"]);
});

test("a period with no tokens shows zeros and an empty bar, never a NaN", async () => {
  const none = period({ cook: 0, pass: 0, manager: 0, supervisor: 0, closer: 0 }, { merged: 0, sentBack: 0, reworked: 0 });
  const band = await shown({ day: none, week: none });
  assert.doesNotMatch(band.descendants().map((one) => `${one.textContent}${one.style.getPropertyValue("width")}`).join(" "), /NaN/);
  assert.match(block(band, "Today").textContent, /0 tokens/);
});

test("when the command cannot be read, the project says so and shows no number", async () => {
  for (const band of [await shown({ sans: "the tokens command failed (exit 2)" }), await shown(null, { rejects: true }), await shown({ day: DAY }), await shown("nonsense")]) {
    assert.match(band.textContent, /not (readable|reached)/);
    assert.doesNotMatch(band.textContent, /\d/);
    assert.equal(band.descendants().filter((one) => one.className === "tokens-periode").length, 0);
  }
  assert.match((await shown({ sans: "the tokens command failed (exit 2)" })).descendants().map(({ ariaLabel }) => ariaLabel).join(" "), /exit 2/);
});

test("the band reads a project again only after a minute, and shows the new project at once", async () => {
  let now = 0;
  const asked: string[] = [];
  Object.assign(source, { lire: async (project: string) => (asked.push(project), { day: DAY, week: WEEK }) });
  const band = holdTheTokensBand({ createElement: (tag: string) => new Fake(tag) }, { maintenant: () => now });
  band.lire("parade");
  band.lire("parade");
  now = 61_000;
  band.lire("parade");
  band.lire("autre");
  assert.deepEqual(asked.length, 0);
  for (let i = 0; i < 3; i++) await repos();
  assert.deepEqual(asked, ["parade", "parade", "autre"]);
});
