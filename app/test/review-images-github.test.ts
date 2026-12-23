// The chef sees, in the project view, the share of the day's reviews that reached them with their images (#6276): read from the trusted
// comments of the day by the kitchen's own rule, for the open project only, at most every ten minutes, and said in the state line.
import assert from "node:assert/strict";
import { test } from "node:test";
import { holdTheReviewImages } from "../src/review-images-github.ts";
import { holdFacts } from "../src/facts.ts";
import { setTheStateLine } from "../src/vue/project/top/top.js";
import type { StateLine } from "../src/board/epic-groups.ts";
import type { CallGitHub } from "../src/account/board/client.ts";
import { requestBody } from "../../runtime/src/shared/design/decisions.ts";
import { requestMarker } from "../../runtime/src/shared/design/review-file.ts";
import { Fake } from "./helpers/false-vue.ts";

const NOW = Date.parse("2026-12-23T08:00:00Z");
const NO_DISPLAY = "No display to render this delivery, so no screenshot was taken; the chef checks it on screen: no X server";
// A request as the kitchen posts it (runtime/src/chef-approval.ts): with images, or none and why.
function asked(pr: number, shown: number | string, author_association = "MEMBER") {
  const request = { kind: "review", pr, head: "a".repeat(40), images: typeof shown === "number" ? "f".repeat(64) : "none", change: "c1", judge: "chef" } as const;
  return { body: `${requestBody(request, { screens: shown, risky: [], release: false })}\n\n${requestMarker(request)}`, created_at: new Date(NOW - 3_600_000).toISOString(), author_association };
}

test("the day's reviews of the open project are counted with their images or without, by trusted authors only, over the last day, at most every ten minutes", async () => {
  const paths: string[] = [], clock = { t: NOW };
  const call: CallGitHub = async (path) => (paths.push(path), { status: 200, data: [asked(1, 2), asked(2, NO_DISPLAY), asked(3, NO_DISPLAY), asked(4, 3, "NONE"), { ...asked(5, NO_DISPLAY), created_at: new Date(NOW - 30 * 3_600_000).toISOString() }, { body: "a word", created_at: new Date(NOW).toISOString(), author_association: "OWNER" }] });
  const images = holdTheReviewImages({ appeler: call, maintenant: () => clock.t });
  assert.equal(await images.lire("o/r", false), undefined, "a project that is not open is not read");
  assert.deepEqual(await images.lire("o/r", true), { shown: 1, unseen: 2 });
  assert.deepEqual(paths, [`/repos/o/r/issues/comments?since=${new Date(NOW - 86_400_000).toISOString()}&per_page=100&page=1`]);
  clock.t += 9 * 60_000;
  await images.lire("o/r", true);
  assert.equal(paths.length, 1);
  assert.equal(await holdTheReviewImages({ appeler: async () => ({ status: 500, data: {} }) }).lire("o/r", true), null, "a failed reading says nothing");
});

test("the project view says how many of the day's reviews came with images; with none asked, it says nothing of them", () => {
  const facts = JSON.stringify({ etat: "ouverte", lu: "2026-12-23T08:00:00Z", compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, kitchenBoard: { epics: [], columns: (["backlog", "ready", "cooking", "pass", "parked", "served"] as const).map((key) => ({ key, title: key, cards: [] })) } });
  const line = (more: object) => (holdFacts().recevoir({ projet: "p", demande: 0, a: "2026-12-23T08:00:00Z", sorties: [{ commande: "facts", texte: facts }], ...more } as never) as unknown as { tableau: { haut: { ligne: StateLine } } }).tableau.haut.ligne;
  const said = (state: StateLine) => (setTheStateLine({ createElement: (tag: string) => new Fake(tag) }, state, { now: NOW, dim: false }) as unknown as Fake).textContent;
  const share = line({ imagesDesRevues: { shown: 1, unseen: 2 } });
  assert.deepEqual(share.images, { shown: 1, total: 3 });
  assert.equal(said(share), "No cook at work. 1 of 3 reviews in 24 h came with images. Read just now.");
  assert.match(said({ ...share, images: { shown: 0, total: 1 } }), /0 of 1 review in 24 h came with images\./);
  assert.doesNotMatch(said(line({ imagesDesRevues: { shown: 0, unseen: 0 } })), /images/);
  assert.doesNotMatch(said(line({})), /images/);
});
