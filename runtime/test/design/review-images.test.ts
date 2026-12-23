// The share of a project's reviews that reach the chef with their images (#6276): counted over the last day from the kitchen's own requests,
// and, when most come without, one defect of the kitchen on Brigade with the reasons, never one per review.
import assert from "node:assert/strict";
import { test } from "node:test";
import { imagesOf, requestBody } from "../../src/shared/design/decisions.ts";
import { requestMarker } from "../../src/shared/design/review-file.ts";
import { watchReviewImages } from "../../src/ticket-store/github/kitchen-defect.ts";

const NOW = Date.parse("2026-12-23T08:00:00Z"), HOUR = 3_600_000;
const NO_DISPLAY = "No display to render this delivery, so no screenshot was taken; the chef checks it on screen: no X server";
const NOT_MADE = "The proof was not made, so no screenshot was taken; the chef checks it on screen: the proof tool “capture” fails on the base: Cannot find module 'x'";
// A request exactly as the kitchen posts it (chef-approval.ts `mergeOrAsk`): with `images`, its screens; else why none, or a risk zone alone.
function asked(pr: number, hoursAgo: number, shown: number | string, risky: string[] = []) {
  const request = { kind: "review", pr, head: "a".repeat(40), images: typeof shown === "number" && shown > 0 ? "f".repeat(64) : "none", change: "c1", judge: "chef" } as const;
  return { body: `${requestBody(request, { screens: shown, risky, release: false })}\n\n${requestMarker(request)}`, at: NOW - hoursAgo * HOUR };
}

test("what each request showed: its images, or none and why; a risk zone alone, or any other comment, is no review of screens", () => {
  assert.deepEqual([asked(1, 2, 3), asked(2, 3, NO_DISPLAY), asked(3, 4, NOT_MADE, ["runtime/src/x.ts"]), asked(4, 5, 0, ["runtime/src/x.ts"])].map((one) => imagesOf(one.body)), [true, NO_DISPLAY, NOT_MADE, null]);
  assert.deepEqual(["Parked for the chef: which text?", "it changes screens: a word of the chef"].map(imagesOf), [null, null]);
});

let projects = 0;
// A fake `gh`: the project's comments of the day (`api --paginate --slurp`), whether it is private, the defects already filed, and what is opened.
function watch(comments: Array<{ body: string; at: number }>, named: string | null, defects: Array<{ title: string; state: string; closedAt?: string }> = [], clock = { t: NOW }) {
  const opened: Array<{ title: string; body: string; labels: string }> = [], reads: string[] = [], lines: string[] = [], project = named === null ? null : `${named}-${++projects}`;
  const gh = async (args: string[], input?: string): Promise<string> => {
    if (args[0] === "api" && args[1] === "--paginate") {
      reads.push(args[3] as string);
      const since = Date.parse(/since=([^&]+)/.exec(args[3] as string)?.[1] ?? "");
      return JSON.stringify([comments.filter((one) => one.at >= since).map((one) => ({ body: one.body, created_at: new Date(one.at).toISOString(), author_association: "MEMBER" })).concat([{ body: comments[0]?.body ?? "", created_at: new Date(NOW).toISOString(), author_association: "NONE" }])]);
    }
    if (args[0] === "api") return project === null ? "true" : "false";
    if (args[0] === "issue" && args[1] === "list") return JSON.stringify(defects);
    if (args[0] === "issue" && args[1] === "create") return (opened.push({ title: args[args.indexOf("--title") + 1] as string, body: input ?? "", labels: args[args.indexOf("--label") + 1] as string }), `https://github.com/benomite/brigade/issues/${900 + opened.length}`);
    return "";
  };
  const repo = project ?? `chef/hidden-${++projects}`; // the count is kept by project, for the whole kitchen
  const run = () => watchReviewImages({ gh, repo, settings: () => ({ reviews: [{ paths: ["app/"], proof: "capture", judge: "chef" }] }), now: () => clock.t, log: (line: string) => lines.push(line) });
  return { run, opened, reads, lines, clock, repo };
}

test("most reviews of the day without images: one defect on Brigade with the reasons, not one per review nor one per turn", async () => {
  const { run, opened, reads, lines, clock, repo } = watch([asked(1, 1, NO_DISPLAY), asked(2, 2, NO_DISPLAY), asked(3, 3, NOT_MADE), asked(4, 4, 2)], "chef/espace");
  await run();
  assert.equal(opened.length, 1);
  const [defect] = opened;
  assert.equal(defect?.title, `Most reviews of ${repo} reach the chef without images`);
  assert.equal(defect?.labels, "fire,prio:0,kitchen-defect");
  assert.ok(defect?.body.startsWith(`In the last day, 3 of the 4 reviews of ${repo} that change screens`), defect?.body);
  assert.ok(defect?.body.includes(`- 2 × ${NO_DISPLAY}`) && defect.body.includes(`- 1 × ${NOT_MADE}`), defect?.body);
  assert.match(lines.join("\n"), /kitchen defect filed as benomite\/brigade#901: 3 of 4 reviews/);
  assert.deepEqual(reads, [`repos/${repo}/issues/comments?since=${new Date(NOW - 24 * HOUR).toISOString()}&per_page=100`]);
  clock.t += 10 * 60_000;
  await run();
  assert.equal(reads.length, 1, "read at most every half hour");
});

test("a defect already open is not filed again, and after its repair only the reviews asked since count", async () => {
  const comments = [asked(1, 5, NO_DISPLAY), asked(2, 4, NO_DISPLAY), asked(3, 1, 1)];
  const filed = async (state: string, closedHoursAgo?: number) => {
    const one = watch(comments, "chef/espace", [{ title: `Most reviews of chef/espace-${projects + 1} reach the chef without images`, state, ...(closedHoursAgo === undefined ? {} : { closedAt: new Date(NOW - closedHoursAgo * HOUR).toISOString() }) }]);
    await one.run();
    return one.opened.length;
  };
  assert.equal(await filed("OPEN"), 0);
  assert.equal(await filed("CLOSED", 3), 0, "since the repair, the one review came with its images");
  assert.equal(await filed("CLOSED", 6), 1, "the reviews asked after the repair still come without images");
});

test("most with images, or a lone review without, files nothing; a private project's defect writes nothing it said", async () => {
  for (const comments of [[asked(1, 1, NO_DISPLAY), asked(2, 2, 1), asked(3, 3, 4)], [asked(1, 1, NO_DISPLAY)]]) {
    const { run, opened } = watch(comments, "chef/espace");
    await run();
    assert.equal(opened.length, 0);
  }
  const hidden = watch([asked(1, 1, NO_DISPLAY), asked(2, 2, NOT_MADE)], null);
  await hidden.run();
  assert.equal(hidden.opened[0]?.title, "Most reviews of a private project reach the chef without images");
  assert.ok(!/no X server|Cannot find module|chef\/hidden/.test(`${hidden.opened[0]?.body}${hidden.lines.join("")}`), hidden.opened[0]?.body);
});

test("a project whose reviews name no proof tool is not read", async () => {
  const reads: string[] = [];
  await watchReviewImages({ gh: async (args: string[]) => (reads.push(args.join(" ")), "[]"), repo: "chef/zones", settings: () => ({ reviews: [{ paths: ["runtime/"], proof: null, judge: "chef" }] }), now: () => NOW, log: () => undefined });
  assert.deepEqual(reads, []);
});
