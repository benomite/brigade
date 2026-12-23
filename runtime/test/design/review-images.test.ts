// The share of a project's reviews that reach the chef with their images (#6276): counted over the last day from the kitchen's own requests,
// and, when most come without, one defect of the kitchen on Brigade with the reasons, never one per review.
import assert from "node:assert/strict";
import { test } from "node:test";
import { imagesShare, requestBody } from "../../src/shared/design/decisions.ts";
import { requestMarker } from "../../src/shared/design/review-file.ts";
import { reviewImagesWatch } from "../../src/review-images.ts";

const NOW = Date.parse("2026-12-23T08:00:00Z"), HOUR = 3_600_000;
const NO_DISPLAY = "No display to render this delivery, so no screenshot was taken; the chef checks it on screen: no X server";
const NOT_MADE = "The proof was not made, so no screenshot was taken; the chef checks it on screen: the proof tool “capture” fails on the base: Cannot find module 'x'";
// A request exactly as the kitchen posts it (chef-approval.ts `mergeOrAsk`): with `images`, its screens; else why none, or a risk zone alone.
function asked(pr: number, hoursAgo: number, shown: number | string, risky: string[] = []) {
  const request = { kind: "review", pr, head: "a".repeat(40), images: typeof shown === "number" && shown > 0 ? "f".repeat(64) : "none", change: "c1", judge: "chef" } as const;
  return { body: `${requestBody(request, { screens: shown, risky, release: false })}\n\n${requestMarker(request)}`, at: NOW - hoursAgo * HOUR };
}

test("the requests of the last day are counted with their images or without, with why; a risk zone alone and an older request are not", () => {
  const share = imagesShare([
    asked(1, 2, 3), asked(2, 3, NO_DISPLAY), asked(3, 4, NOT_MADE, ["runtime/src/x.ts"]), asked(4, 5, 0, ["runtime/src/x.ts"]), asked(5, 30, NO_DISPLAY),
    { body: "Parked for the chef: which text?", at: NOW - HOUR }, { body: "it changes screens: a word of the chef", at: NOW - HOUR },
  ], NOW);
  assert.deepEqual(share, { shown: 1, unseen: 2, reasons: [NO_DISPLAY, NOT_MADE] });
});

function rail(defects: Array<{ number: number; title: string; open: boolean; closed?: string }> = []) {
  const opened: Array<{ title: string; body: string; labels?: string[] }> = [];
  let reads = 0;
  const tickets = { labelled: async () => defects, ensureLabels: async () => undefined, open: async (title: string, body: string, labels?: string[]) => (opened.push({ title, body, labels }), 900 + opened.length) };
  return { opened, reads: () => reads, count: () => reads++, tickets };
}
function watch(comments: Array<{ body: string; at: number }>, project: string | null, defects?: Parameters<typeof rail>[0], clock = { t: NOW }) {
  const brigade = rail(defects), lines: string[] = [];
  const run = reviewImagesWatch({ proved: () => true, said: async (since) => (brigade.count(), comments.filter((one) => one.at >= since)), brigade: { tickets: brigade.tickets, repo: "benomite/brigade", project: async () => project }, now: () => clock.t, log: (line) => lines.push(line) });
  return { run, brigade, lines, clock };
}

test("most reviews of the day without images: one defect on Brigade with the reasons, not one per review nor one per turn", async () => {
  const { run, brigade, lines, clock } = watch([asked(1, 1, NO_DISPLAY), asked(2, 2, NO_DISPLAY), asked(3, 3, NOT_MADE), asked(4, 4, 2)], "chef/espace");
  await run();
  assert.equal(brigade.opened.length, 1);
  const [defect] = brigade.opened;
  assert.equal(defect?.title, "Most reviews of chef/espace reach the chef without images");
  assert.deepEqual(defect?.labels, ["fire", "prio:0", "kitchen-defect"]);
  assert.match(defect?.body ?? "", /3 of the 4 reviews of chef\/espace/);
  assert.ok(defect?.body.includes(`- 2 × ${NO_DISPLAY}`) && defect.body.includes(`- 1 × ${NOT_MADE}`), defect?.body);
  assert.match(lines.join("\n"), /kitchen defect filed as benomite\/brigade#901: 3 of 4 reviews/);
  clock.t += 10 * 60_000;
  await run();
  assert.equal(brigade.reads(), 1, "read at most every half hour");
});

test("a defect already open is not filed again, and after its repair only the reviews asked since count", async () => {
  const title = "Most reviews of chef/espace reach the chef without images", comments = [asked(1, 5, NO_DISPLAY), asked(2, 4, NO_DISPLAY), asked(3, 1, 1)];
  const open = watch(comments, "chef/espace", [{ number: 7, title, open: true }]);
  await open.run();
  assert.equal(open.brigade.opened.length, 0);
  const repaired = watch(comments, "chef/espace", [{ number: 7, title, open: false, closed: new Date(NOW - 3 * HOUR).toISOString() }]);
  await repaired.run();
  assert.equal(repaired.brigade.opened.length, 0, "since the repair, the one review came with its images");
});

test("most with images, or a lone review without, files nothing; a private project's defect writes nothing it said", async () => {
  for (const comments of [[asked(1, 1, NO_DISPLAY), asked(2, 2, 1), asked(3, 3, 4)], [asked(1, 1, NO_DISPLAY)]]) {
    const { run, brigade } = watch(comments, "chef/espace");
    await run();
    assert.equal(brigade.opened.length, 0);
  }
  const hidden = watch([asked(1, 1, NO_DISPLAY), asked(2, 2, NOT_MADE)], null);
  await hidden.run();
  assert.equal(hidden.brigade.opened[0]?.title, "Most reviews of a private project reach the chef without images");
  assert.ok(!hidden.brigade.opened[0]?.body.includes("no X server") && !hidden.brigade.opened[0]?.body.includes("Cannot find module"), hidden.brigade.opened[0]?.body);
});
