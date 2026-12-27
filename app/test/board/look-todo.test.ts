// A screen change the pass merged on its proof is a card « to look at » for the chef (board/look-github.ts): ticket labelled `look:chef`,
// open or closed. It is read apart from the tickets waiting for the chef, dismissed in one gesture, or answered with a remark that files a
// new ticket on the rail; a failed sending never files twice (board-actions/look-github.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AnswerGitHub } from "../../src/account/board/client.ts";
import { withWhatAwaitingTheChef } from "../../src/board/wait-of-chef.ts";
import { readToLookAtKept, forgetToLookAt, LABEL_LOOK } from "../../src/board/look-github.ts";
import type { ToLookAt } from "../../../runtime/src/shared/to-look-at.ts";
import { dismissLook, remarkOnLook } from "../../src/board-actions/look-github.ts";
import { board, understand, type Facts } from "../../src/facts.ts";
import type { ClientOfTheAnswer } from "../../src/board-actions/answer-github.ts";
import type { BoardRead } from "../../src/board/read.ts";

const REPOSITORY = "acme/parade";
// The reading with its keeping forgotten: each test reads its own world.
const readToLookAt = (options: { depot: string; appeler: ClientOfTheAnswer["lire"] }) => (forgetToLookAt(options.depot), readToLookAtKept({ ...options, now: 0 }));
const HASH = "a".repeat(64);
const opening = (pr: number, extra = "") => `To look at: PR #${pr} merged\n\n<!-- brigade:look pr=${pr} images=${HASH} -->\n![before: home](https://example.com/b.png)\n![after: home](https://example.com/a.png)${extra}`;
type Comment = { id: number; body: string; author_association: string; created_at: string };
const comment = (id: number, body: string, author_association = "OWNER"): Comment => ({ id, body, author_association, created_at: "2026-12-25T10:00:00Z" });

// #41 closed and #42 open, both `look:chef`; #43 parked for the chef; #44 `look:chef` whose comment is not a look one.
function world() {
  const issues = new Map<number, { title: string; state: string; labels: Set<string>; body: string; comments: Comment[] }>([
    [41, { title: "Recolor the Home header", state: "closed", labels: new Set([LABEL_LOOK]), body: "", comments: [comment(1, opening(70))] }],
    [42, { title: "Round the cards", state: "open", labels: new Set([LABEL_LOOK]), body: "", comments: [comment(2, "To look at: PR #71 merged by someone else", "NONE"), comment(3, opening(71))] }],
    [43, { title: "Keep the CSV?", state: "open", labels: new Set(["parked:chef"]), body: "", comments: [comment(4, "Parked for the chef: keep it?")] }],
    [44, { title: "A look label by hand", state: "open", labels: new Set([LABEL_LOOK]), body: "", comments: [comment(5, "Nothing here.")] }],
  ]);
  const writes: string[] = [];
  const failures: { create?: AnswerGitHub; unlabel?: AnswerGitHub; createLandsAnyway?: boolean } = {};
  let next = 100;
  const ok = (data: unknown, status = 200): AnswerGitHub => ({ status, data });
  const json = (number: number) => {
    const one = issues.get(number)!;
    return { number, title: one.title, state: one.state, body: one.body, html_url: `https://github.com/${REPOSITORY}/issues/${number}`, labels: [...one.labels].map((name) => ({ name })) };
  };
  const lire = async (path: string): Promise<AnswerGitHub> => {
    const found = /\/issues\/(\d+)\/comments/.exec(path)?.[1];
    if (found !== undefined) return ok(issues.get(Number(found))?.comments ?? []);
    if (path.includes("/issues?")) {
      const label = /[?&]labels=([^&]+)/.exec(path)?.[1];
      const state = /[?&]state=(\w+)/.exec(path)?.[1];
      return ok([...issues].filter(([, one]) => (state === "all" || one.state === state) && (label === undefined || one.labels.has(decodeURIComponent(label)))).map(([number]) => json(number)));
    }
    return ok({ message: "Not Found" }, 404);
  };
  const ecrire: ClientOfTheAnswer["ecrire"] = async (method, path, body) => {
    writes.push(`${method} ${path}`);
    if (method === "POST" && path === `/repos/${REPOSITORY}/issues`) {
      const { title, body: text, labels } = body as { title: string; body: string; labels: string[] };
      const failure = failures.create;
      if (failure === undefined || failures.createLandsAnyway === true) issues.set(next, { title, state: "open", labels: new Set(labels), body: text, comments: [] });
      if (failure !== undefined) return failure;
      return ok({ number: next++ }, 201);
    }
    const label = /^\/repos\/[^/]+\/[^/]+\/issues\/(\d+)\/labels\/(.+)$/.exec(path);
    if (method === "DELETE" && label !== null) {
      if (failures.unlabel !== undefined) return failures.unlabel;
      return issues.get(Number(label[1]))?.labels.delete(decodeURIComponent(label[2] as string)) ? ok([]) : ok({ message: "Label does not exist" }, 404);
    }
    return ok({ message: "Not Found" }, 404);
  };
  const filed = () => [...issues].filter(([number]) => number >= 100);
  return { issues, writes, failures, filed, client: { lire, ecrire } as ClientOfTheAnswer };
}

const cardOf = async (client: ClientOfTheAnswer, ticket: number): Promise<ToLookAt> => {
  const cards = await readToLookAt({ depot: REPOSITORY, appeler: client.lire });
  const card = cards?.find((one) => one.ticket === ticket);
  assert.ok(card !== undefined, JSON.stringify(cards));
  return card;
};

describe("a card to look at is read", () => {
  test("every ticket labelled look:chef, open or closed, with its images, its ticket and its merged PR", async () => {
    const { client } = world();
    const cards = await readToLookAt({ depot: REPOSITORY, appeler: client.lire });
    assert.deepEqual(cards, [
      { ticket: 41, titre: "Recolor the Home header", url: `https://github.com/${REPOSITORY}/issues/41`, pr: 70, prUrl: `https://github.com/${REPOSITORY}/pull/70`, hash: HASH, said: "To look at: PR #70 merged", images: [{ label: "before: home", url: "https://example.com/b.png" }, { label: "after: home", url: "https://example.com/a.png" }] },
      { ticket: 42, titre: "Round the cards", url: `https://github.com/${REPOSITORY}/issues/42`, pr: 71, prUrl: `https://github.com/${REPOSITORY}/pull/71`, hash: HASH, said: "To look at: PR #71 merged", images: [{ label: "before: home", url: "https://example.com/b.png" }, { label: "after: home", url: "https://example.com/a.png" }] },
    ]);
  });

  test("a stranger's comment, a PR the marker does not name, a missing marker: no card; the latest comment counts", async () => {
    const { client, issues } = world();
    const comments = issues.get(42)!.comments;
    comments.splice(0, comments.length, comment(1, opening(70), "NONE"), comment(2, opening(70).replace("pr=70", "pr=71")), comment(3, "To look at: PR #70 merged"));
    issues.get(41)!.comments.push(comment(9, opening(72)));
    const cards = await readToLookAt({ depot: REPOSITORY, appeler: client.lire });
    assert.deepEqual(cards?.map(({ ticket, pr }) => [ticket, pr]), [[41, 72]]);
  });

  test("the TODO lists it apart: not a ticket waiting for the chef, not counted", async () => {
    const { client } = world();
    const base: BoardRead = { lu: true, depot: REPOSITORY, luLe: "2026-12-25T10:00:00.000Z", cuisine: { rubriques: [] }, faits: { etat: "ouverte", lu: "2026-12-25T10:00:00.000Z", compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 0, livres24h: 0 }, rail: [] }, file: [], bilans: [], lignesDuRail: [], activites: [] };
    const read = await withWhatAwaitingTheChef(base, client.lire);
    assert.ok(read.lu);
    const facts = understand(JSON.stringify(read.faits)) as Facts;
    assert.deepEqual(facts.attend?.map(({ ticket }) => ticket), [43]);
    assert.equal(facts.compteurs.attend, 1);
    assert.deepEqual(facts.toLookAt?.map(({ ticket }) => ticket), [41, 42]);
    const drawn = board(facts);
    assert.deepEqual(drawn.toLookAt?.map(({ ticket }) => ticket), [41, 42]);
    assert.equal(drawn.rail.colonnes[0]?.compte, "1");
    assert.deepEqual(drawn.compteurs.find(({ libelle }) => libelle === "awaiting you")?.nombre, 1);
  });
});

describe("Dismiss", () => {
  test("removes look:chef in one gesture", async () => {
    const { client, issues, writes } = world();
    const sent = await dismissLook({ depot: REPOSITORY, card: await cardOf(client, 41), client });
    assert.deepEqual(sent, { sent: "#41 dismissed" });
    assert.deepEqual(writes, [`DELETE /repos/${REPOSITORY}/issues/41/labels/look%3Achef`]);
    assert.equal(issues.get(41)?.labels.has(LABEL_LOOK), false);
    assert.deepEqual((await readToLookAt({ depot: REPOSITORY, appeler: client.lire }))?.map(({ ticket }) => ticket), [42]);
  });

  test("a refusal changes nothing, and Dismiss again plays", async () => {
    const { client, failures, issues } = world();
    const card = await cardOf(client, 42);
    failures.unlabel = { status: 403, data: {} };
    assert.ok("notSent" in (await dismissLook({ depot: REPOSITORY, card, client })));
    assert.equal(issues.get(42)?.labels.has(LABEL_LOOK), true);
    delete failures.unlabel;
    assert.ok("sent" in (await dismissLook({ depot: REPOSITORY, card, client })));
  });
});

describe("a remark", () => {
  test("files a new ticket on the rail that links the ticket and the PR and quotes the remark, then removes look:chef", async () => {
    const { client, filed, issues } = world();
    const sent = await remarkOnLook({ depot: REPOSITORY, card: await cardOf(client, 41), remark: "The header is too dark.\nTry the lighter blue.", client });
    assert.ok("sent" in sent, JSON.stringify(sent));
    const [number, one] = filed()[0] as [number, { labels: Set<string>; body: string; title: string }];
    assert.deepEqual([...one.labels].sort(), ["fire", "product"]);
    assert.match(one.title, /^Remark on #41: The header is too dark\./);
    assert.ok(one.body.includes(`https://github.com/${REPOSITORY}/issues/41`) && one.body.includes(`https://github.com/${REPOSITORY}/pull/70`) && one.body.includes("#41") && one.body.includes("PR #70"));
    assert.ok(one.body.includes("> The header is too dark.\n> Try the lighter blue."));
    assert.equal(issues.get(41)?.labels.has(LABEL_LOOK), false);
    assert.equal(sent && "sent" in sent && sent.sent.includes(`#${number}`), true);
  });

  test("an empty remark, or a card the reading does not carry, files nothing", async () => {
    const { client, writes } = world();
    assert.ok("notSent" in (await remarkOnLook({ depot: REPOSITORY, card: await cardOf(client, 41), remark: "  ", client })));
    assert.ok("notSent" in (await remarkOnLook({ depot: REPOSITORY, card: undefined, remark: "x", client })));
    assert.deepEqual(writes, []);
  });

  test("a refusal files nothing, and the retry files once", async () => {
    const { client, failures, filed } = world();
    const card = await cardOf(client, 41);
    failures.create = { status: 422, data: {} };
    assert.ok("notSent" in (await remarkOnLook({ depot: REPOSITORY, card, remark: "Refused first", client })));
    delete failures.create;
    assert.ok("sent" in (await remarkOnLook({ depot: REPOSITORY, card, remark: "Refused first", client })));
    assert.equal(filed().length, 1);
  });

  test("a timeout after the ticket was filed: the retry finds it and never files twice", async () => {
    const { client, failures, filed, issues } = world();
    const card = await cardOf(client, 42);
    failures.create = { status: 502, data: {} };
    failures.createLandsAnyway = true;
    const first = await remarkOnLook({ depot: REPOSITORY, card, remark: "Landed then timed out", client });
    assert.ok("sent" in first, JSON.stringify(first));
    assert.equal(filed().length, 1);
    assert.equal(issues.get(42)?.labels.has(LABEL_LOOK), false);
  });

  test("the label that was not removed: the retry only removes it, and the ticket is not filed twice", async () => {
    const { client, failures, filed, issues } = world();
    const card = await cardOf(client, 41);
    failures.unlabel = { status: 500, data: {} };
    const first = await remarkOnLook({ depot: REPOSITORY, card, remark: "Label stuck", client });
    assert.ok("unknown" in first, JSON.stringify(first));
    assert.equal(filed().length, 1);
    delete failures.unlabel;
    assert.ok("sent" in (await remarkOnLook({ depot: REPOSITORY, card, remark: "Label stuck", client })));
    assert.equal(filed().length, 1);
    assert.equal(issues.get(41)?.labels.has(LABEL_LOOK), false);
  });

  test("a timeout before the ticket was filed: the retry files it once", async () => {
    const { client, failures, filed } = world();
    const card = await cardOf(client, 42);
    failures.create = { status: 503, data: {} };
    const first = await remarkOnLook({ depot: REPOSITORY, card, remark: "Never landed", client });
    assert.ok("notSent" in first, JSON.stringify(first));
    assert.equal(filed().length, 0);
    delete failures.create;
    assert.ok("sent" in (await remarkOnLook({ depot: REPOSITORY, card, remark: "Never landed", client })));
    assert.equal(filed().length, 1);
  });
});
