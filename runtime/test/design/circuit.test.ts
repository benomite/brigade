// The whole design circuit (spec 8.3 to 8.6, 11): the kitchen and the app's `readDesign` and `answerDesign` on one fake GitHub.
// A real git origin; the issues, comments and labels of the kitchen's fake `gh` are what the app reads and writes through REST,
// and the images it reads are the blobs of that origin. Each suite is one delivery from the first cook to the merge, played in
// steps (`inSteps`): each test plays one of them, a second at most (#5112).
import { reviewsOfOldKeys } from "../../src/shared/design/review-file.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { before, describe, test } from "node:test";
import { answerDesign } from "../../../app/src/design-review/answer-design.ts";
import { readDesign, type DesignSeen } from "../../../app/src/design-review/read-review.ts";
import type { CallGitHub } from "../../../app/src/account/board/client.ts";
// A PNG signature and IHDR header of a 1x1 image: what the limits read.
const HEADER = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010000", "hex");
import { gitCli } from "../../src/kitchen/kitchen.ts";
import { openKitchen } from "../support/plain-kitchen.ts";
import { readRequest, type DesignAnswer } from "../../src/shared/design/review-file.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import { listRuns, type Kind } from "../../src/kitchen/runs.ts";
import { fakeGh, origin, sh, turnsUntil, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";

const COOK = `#!/bin/sh
input=$(cat)
n=\${PWD##*/}; n=\${n%%-*}
png() { printf '\\211PNG\\r\\n\\032\\n\\0\\0\\0\\rIHDR\\0\\0\\0\\1\\0\\0\\0\\1%s' "$(date +%s%N)"; }
commit() { git add -A; git -c user.email=c@k -c user.name=cook commit -qm "$1"; }
captures() { src=$(git rev-parse HEAD); mkdir -p "$1"; png > "$1/before.png"; png > "$1/after.png"
  echo "{\\"source\\":\\"$src\\",\\"screens\\":[{\\"name\\":\\"Feature\\",\\"note\\":\\"Changed.\\",\\"before\\":\\"before.png\\",\\"after\\":\\"after.png\\"}]}" > "$1/review.json"; commit captures; }
done_() { printf '%s\\n' '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'; }
case "$input" in
  *"Tu es un **cook**"*)
    epic=$(printf %s "$input" | sed -n 's/^Epic: #\\([0-9]*\\)$/\\1/p' | head -1)
    folder=docs/captures/\${epic:-$n}
    if printf %s "$input" | grep -q "Choose the layout"; then
      if printf %s "$input" | grep -q "choice=B -->"; then
        git rm -rq "$folder/sketches"
        if [ -n "$epic" ]; then mkdir -p "$folder"; png > "$folder/direction.png"; echo 'B: cards.' > "$folder/direction.md"; echo built > code.txt; commit build
        else echo "work $(date +%s%N)" > feature.txt; commit build; [ -n "$CAPTURES" ] && captures "$folder"; fi
        done_
      else
        mkdir -p "$folder/sketches"; rm -f "$folder"/sketches/*.png
        for f in a b; do png > "$folder/sketches/$f.png"; done
        echo '{"question":"Which layout?","sketches":[{"letter":"A","name":"Rows","image":"a.png","reason":"Plain.","recommended":false},{"letter":"B","name":"Cards","image":"b.png","reason":"Roomy.","recommended":true}]}' > "$folder/sketches/sketches.json"
        commit sketches
        printf '%s\\n' '{"type":"result","result":"Two sketches are committed.\\nSKETCHES: Which layout?"}'
      fi
    else echo "work $(date +%s%N)" > feature.txt; commit work; [ -n "$CAPTURES" ] && [ -z "$epic" ] && captures "$folder"; done_; fi ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"All of Done when is there.\\n## What changes for the user\\nYou can see it.\\nVERDICT: merge"}' ;;
  *) printf '%s\\n' '{"type":"result","result":"none"}' ;;
esac
`;

const bare = (root: string) => join(root, "origin.git");
const git = (root: string, ...args: string[]) => sh(bare(root), ...args).trim();

// One project: the origin, the kitchen (`design` is its setting), and the app's two functions on the same issues and the same repository.
// `from`: a copy kept by `keep`, put back at the project's own path, with its fake GitHub; its kitchen starts again on it.
function circuit(design: "auto" | "chef", from?: Kept) {
  const { root, clone, seed } = from === undefined ? origin() : putBack(from);
  const fake = fakeGh();
  fake.options.origin = bare(root);
  for (const one of from?.issues ?? []) Object.assign(fake.issues.get(fake.add(one.title, one.labels, one.body)) as FakeIssue, one);
  fake.prs.push(...(from?.prs ?? []));
  fake.branches.push(...(from?.branches ?? []));
  Object.assign(fake.options, from?.options);
  writeFileSync(join(root, "circuit-agent.sh"), COOK, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [...(from?.lines ?? [])];
  // What GitHub does with a PR merged into an epic's branch, at the moment it merges: the child's branch joins it.
  const gh: Gh = async (args, input) => {
    const answer = await fake.gh(args, input);
    const pr = args[0] === "pr" && args[1] === "merge" ? fake.prs.find((one) => String(one.number) === args[2]) : undefined;
    if (pr?.merged === true && pr.base?.startsWith("epic/")) {
      sh(seed, "fetch", "-q", "origin");
      sh(seed, "checkout", "-q", "-B", "landing", `origin/${pr.base}`);
      sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "merge", "-q", "--no-ff", "-m", `merge ${pr.head}`, `origin/${pr.head}`);
      sh(seed, "push", "-q", "origin", `HEAD:refs/heads/${pr.base}`);
    }
    return answer;
  };
  const cooks: string[] = [...(from?.cooks ?? [])], launched: Kind[] = [...(from?.launched ?? [])];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (launched.push(kind), kind === "cook" && cooks.push(input), { command: join(root, "circuit-agent.sh"), args: [], input, cwd, env: { ...env, CAPTURES: design === "chef" ? "1" : "" }, secrets: {} }), places: () => 2, settings: () => ({ reviews: reviewsOfOldKeys({ design, screens: design === "chef" ? ["feature"] : [] }) }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
  const kitchen = restart();
  const ticket = (number: number) => fake.issues.get(number) as FakeIssue;
  // GitHub's REST, as the app calls it: comments with an id and a trusted author, the contents and blobs of the origin.
  const read: CallGitHub = async (path) => {
    const [route = "", query = ""] = path.split("?");
    const comments = /^\/repos\/o\/r\/issues\/(\d+)\/comments$/.exec(route);
    if (comments !== null) {
      const page = Number(/(?:^|&)page=(\d+)/.exec(query)?.[1] ?? 1);
      return { status: 200, data: page > 1 ? [] : ticket(Number(comments[1])).comments.map((body, i) => ({ id: Number(comments[1]) * 1000 + i + 1, body, author_association: "OWNER" })) };
    }
    const issue = /^\/repos\/o\/r\/issues\/(\d+)$/.exec(route);
    if (issue !== null) return { status: 200, data: { title: ticket(Number(issue[1])).title, body: ticket(Number(issue[1])).body } };
    const blob = /^\/repos\/o\/r\/git\/blobs\/([0-9a-f]+)$/.exec(route);
    if (blob !== null) return { status: 200, data: { encoding: "base64", content: execFileSync("git", ["-C", bare(root), "cat-file", "blob", blob[1] as string]).toString("base64") } };
    const contents = /^\/repos\/o\/r\/contents\/(.+)$/.exec(route);
    // A file of the default branch (no `ref`): the project's `.brigade/kitchen.json`, read for the review's reference image.
    if (contents !== null && !query.includes("ref=")) {
      try {
        const sha = git(root, "rev-parse", `HEAD:${contents[1]}`);
        return { status: 200, data: { type: "file", sha, size: Number(git(root, "cat-file", "-s", sha)) } };
      } catch {
        return { status: 404, data: null };
      }
    }
    if (contents !== null) {
      const listing = git(root, "ls-tree", "-l", /ref=([0-9a-f]+)/.exec(query)?.[1] as string, `${contents[1]}/`);
      return { status: 200, data: listing === "" ? [] : listing.split("\n").map((line) => ({ type: "file", sha: line.slice(12, 52).trim(), size: Number(line.slice(53, 61)), name: (line.split("\t")[1] ?? "").split("/").pop() })) };
    }
    return { status: 404, data: null };
  };
  const client = {
    lire: read,
    ecrire: async (method: string, path: string, body?: unknown) => {
      const comment = /^\/repos\/o\/r\/issues\/(\d+)\/comments$/.exec(path);
      if (method === "POST" && comment !== null) return (ticket(Number(comment[1])).comments.push((body as { body: string }).body), { status: 201, data: { id: Number(comment[1]) * 1000 + ticket(Number(comment[1])).comments.length } });
      const label = /^\/repos\/o\/r\/issues\/(\d+)\/labels\/(.+)$/.exec(path);
      if (method === "DELETE" && label !== null) {
        const one = ticket(Number(label[1])), name = decodeURIComponent(label[2] as string), had = one.labels.includes(name);
        one.labels = one.labels.filter((other) => other !== name);
        return { status: had ? 200 : 404, data: null };
      }
      return { status: 404, data: null };
    },
  } as Parameters<typeof answerDesign>[0]["client"];
  const see = (number: number) => readDesign({ repository: "o/r", ticket: number, read });
  const answer = (number: number, answer: DesignAnswer) => answerDesign({ repository: "o/r", ticket: number, answer, client });
  const waits = (number: number) => ticket(number).labels.includes("parked:chef") && !ticket(number).labels.includes("taken");
  // The answer the chef gives to what they just saw.
  const reply = (seen: DesignSeen, decision: "approve" | "send-back" | "choose", text = ""): DesignAnswer =>
    seen.kind === "review" && decision !== "choose" ? { decision, pr: seen.request.pr, images: seen.request.images, change: seen.request.change, text } : { decision: "choose", choice: "B", images: seen.request.images, text };
  const turns = (condition: () => boolean) => turnsUntil(condition, kitchen.turn, 0);
  const merged = () => fake.prs.filter((pr) => pr.merged).length;
  const launches = (kind: Kind) => launched.filter((one) => one === kind).length;
  return { root, seed, fake, lines, cooks, launched, kitchen, restart, ticket, read, see, answer, reply, waits, turns, merged, launches };
}
type Circuit = ReturnType<typeof circuit>;
type Kept = { root: string; copy: string; issues: FakeIssue[]; prs: FakePr[]; branches: string[]; options: Circuit["fake"]["options"]; lines: string[]; cooks: string[]; launched: Kind[] };

// No agent left running in the project: a run is files under its path, and one still running would write into the next copy.
async function settled(root: string) {
  for (let i = 0; i < 400 && listRuns(join(root, "state", "runs")).running.length > 0; i++) await new Promise((resolve) => setTimeout(resolve, 5));
}
// A copy of the project as it is, beside it, with what its fake GitHub and its kitchen's launches hold.
async function keep(c: Circuit, n: number): Promise<Kept> {
  await settled(c.root);
  const copy = `${c.root}-${n}`;
  cpSync(c.root, copy, { recursive: true });
  return structuredClone({ root: c.root, copy, issues: [...c.fake.issues.values()], prs: c.fake.prs, branches: c.fake.branches, options: c.fake.options, lines: c.lines, cooks: c.cooks, launched: c.launched });
}
// The copy goes back where it was taken: the worktrees, the clone and the kitchen's runs name their absolute paths.
function putBack(from: Kept) {
  rmSync(from.root, { recursive: true, force: true });
  renameSync(from.copy, from.root);
  return { root: from.root, clone: join(from.root, "clone"), seed: join(from.root, "seed") };
}

// A delivery too long for one test is played in steps. The suite's setup plays them all once, from a new project, and keeps a
// copy before each one; each test then plays its step on its own copy, so that none depends on another, nor on their order.
// `s` is what a step hands on to the next ones (a number, what the app showed).
function inSteps<S>(title: string, design: "auto" | "chef", start: (c: Circuit) => S, steps: Array<[string, (c: Circuit, s: S) => Promise<void>]>) {
  describe(title, () => {
    const kept: Array<{ at: Kept; s: S }> = [];
    before(async () => {
      const c = circuit(design);
      const s = start(c);
      for (const [i, [, play]] of steps.entries()) {
        kept.push({ at: await keep(c, i), s: structuredClone(s) });
        if (i < steps.length - 1) await play(c, s);
      }
    });
    for (const [i, [name, play]] of steps.entries()) {
      test(name, async () => {
        const { at, s } = kept[i] as { at: Kept; s: S };
        const c = circuit(design, at);
        try {
          await play(c, s);
        } finally {
          await settled(c.root);
        }
      });
    }
  });
}
// A step that ends once the kitchen has launched its `n`th agent of this kind.
const launch = (kind: Kind, n: number) => async (c: Circuit) => {
  await c.turns(() => c.launches(kind) === n);
  assert.equal(c.launches(kind), n, c.lines.join("\n"));
};
const requests = (issue: FakeIssue) => issue.comments.filter((body) => readRequest(body) !== null);
const shown = (seen: DesignSeen | { refused: string }): DesignSeen => (assert.ok(!("refused" in seen), JSON.stringify(seen)), seen as DesignSeen);

inSteps("circuit 1: sketches, choose, finished screens, approve, merge", "chef", (c) => ({ number: c.fake.add("Choose the layout", ["fire"]), sketches: undefined as DesignSeen | undefined }), [
  ["circuit 1, the sketches: a cook draws them", launch("cook", 1)],
  ["circuit 1, the sketches shown: the app shows the sketches to the chef", async (c, s) => {
    await c.turns(() => c.waits(s.number));
    const sketches = (s.sketches = shown(await c.see(s.number)));
    assert.equal(sketches.kind, "sketches");
    assert.deepEqual(sketches.kind === "sketches" ? sketches.sketches.map((one) => [one.letter, one.recommended, "data" in one.image]) : [], [["A", false, true], ["B", true, true]]);
  }],
  ["circuit 1, choose: the chef's choice through the app sends a cook to build it", async (c, s) => {
    assert.deepEqual(await c.answer(s.number, c.reply(s.sketches as DesignSeen, "choose", "B, thanks")), { sent: true });
    await launch("cook", 2)(c);
  }],
  ["circuit 1, the pass: the built screens go to the pass", launch("pass", 1)],
  ["circuit 1, finished screens: the built screens wait for the chef, and the approval merges them", async (c, s) => {
    await c.turns(() => c.waits(s.number) && c.ticket(s.number).labels.includes("approved"));
    const review = shown(await c.see(s.number));
    assert.equal(review.kind, "review");
    assert.equal(c.merged(), 0);
    assert.deepEqual(await c.answer(s.number, c.reply(review, "approve")), { sent: true });
    await c.turns(() => c.ticket(s.number).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
    assert.equal(requests(c.ticket(s.number)).length, 2);
  }],
]);

inSteps("circuit 2: send-back with words, new images, approve, merge", "chef", (c) => ({ number: c.fake.add("Draw the thing", ["fire"]), first: undefined as DesignSeen | undefined }), [
  ["circuit 2, the delivery: a cook draws the thing", launch("cook", 1)],
  ["circuit 2, send-back with words: the first images wait for the chef, who sends them back through the app", async (c, s) => {
    await c.turns(() => c.waits(s.number) && c.ticket(s.number).labels.includes("approved"));
    s.first = shown(await c.see(s.number));
    assert.deepEqual(await c.answer(s.number, c.reply(s.first, "send-back", "Merge the two buttons")), { sent: true });
  }],
  ["circuit 2, the words: the next cook is given the chef's words", async (c) => {
    await launch("cook", 2)(c);
    assert.match(c.cooks[1] ?? "", /Merge the two buttons/);
  }],
  ["circuit 2, the second pass: the new images go to the pass", launch("pass", 2)],
  ["circuit 2, new images: they wait for the chef with nothing merged, and the approval merges them", async (c, s) => {
    await c.turns(() => requests(c.ticket(s.number)).length === 2 && c.waits(s.number));
    assert.equal(c.merged(), 0);
    const second = shown(await c.see(s.number));
    assert.notEqual(second.request.images, (s.first as DesignSeen).request.images);
    assert.deepEqual(await c.answer(s.number, c.reply(second, "approve")), { sent: true });
    await c.turns(() => c.ticket(s.number).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
  }],
]);

inSteps("circuit 4: the images change between the reading and the answer: `changed`, nothing is posted, nothing merges", "chef", (c) => ({ number: c.fake.add("Draw the thing", ["fire"]), seen: undefined as DesignSeen | undefined }), [
  ["circuit 4, the delivery: a cook draws the thing", launch("cook", 1)],
  ["circuit 4, the reading: the app shows the images that wait for the chef", async (c, s) => {
    await c.turns(() => c.waits(s.number) && c.ticket(s.number).labels.includes("approved"));
    s.seen = shown(await c.see(s.number));
  }],
  ["circuit 4, the images change: the branch moves on with another image, and the pass is called again", async (c, s) => {
    // The branch moves on with another image, the pass approves it, and the kitchen asks again.
    sh(c.seed, "fetch", "-q", "origin");
    sh(c.seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
    writeFileSync(join(c.seed, "docs/captures/1/after.png"), Buffer.concat([HEADER, Buffer.from("another image")]));
    sh(c.seed, "add", "-A");
    sh(c.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "moved");
    sh(c.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
    // The kitchen has not noticed yet: the app's answer still fits the request the chef saw, so it is the new request that makes it stale.
    c.ticket(s.number).labels = c.ticket(s.number).labels.filter((label) => label !== "parked:chef");
    await launch("pass", 2)(c);
  }],
  ["circuit 4, the answer: `changed`, nothing is posted, nothing merges", async (c, s) => {
    await c.turns(() => requests(c.ticket(s.number)).length === 2 && c.waits(s.number));
    const before = c.ticket(s.number).comments.length;
    assert.deepEqual(await c.answer(s.number, c.reply(s.seen as DesignSeen, "approve")), { changed: true });
    assert.equal(c.ticket(s.number).comments.length, before);
    for (let i = 0; i < 3; i++) await c.kitchen.turn();
    assert.equal(c.merged(), 0);
    assert.ok(c.waits(s.number));
  }],
]);

// An approval merges only a commit the pass judged, with the CI of that same commit (#5124).
const approved = async (c: Circuit) => {
  const number = c.fake.add("Draw the thing", ["fire"]);
  await c.turns(() => c.waits(number) && c.ticket(number).labels.includes("approved"));
  const review = shown(await c.see(number));
  const asked = c.fake.prs[0] as FakePr;
  return { number, review, asked, judged: git(c.root, "rev-parse", `refs/heads/${asked.head}`) };
};
// The branch moves on, with a commit that changes no image.
const move = (c: Circuit, branch: string) => {
  sh(c.seed, "fetch", "-q", "origin");
  sh(c.seed, "checkout", "-q", "-B", "moved", `origin/${branch}`);
  writeFileSync(join(c.seed, "notes.txt"), "moved on\n");
  sh(c.seed, "add", "-A");
  sh(c.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "moved");
  sh(c.seed, "push", "-q", "origin", `HEAD:refs/heads/${branch}`);
  return sh(c.seed, "rev-parse", "HEAD").trim();
};

test("circuit 6: the approved commit is the one merged", async () => {
  const c = circuit("chef");
  try {
    const { number, review, asked, judged } = await approved(c);
    assert.deepEqual(await c.answer(number, c.reply(review, "approve")), { sent: true });
    await c.turns(() => c.ticket(number).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
    assert.equal(asked.merged, true);
    assert.match(c.lines.join("\n"), /merged \(PR #100\)/);
    assert.equal(asked.mergedHead, judged, "the merge names the judged commit");
  } finally {
    await settled(c.root);
  }
});

test("circuit 6: the branch moved with the same images: the pass judges it again, the chef is not asked again, and the new commit merges", async () => {
  const c = circuit("chef");
  try {
    const { number, review, asked, judged } = await approved(c);
    assert.deepEqual(await c.answer(number, c.reply(review, "approve")), { sent: true });
    const moved = move(c, asked.head);
    assert.notEqual(moved, judged);
    await c.turns(() => c.ticket(number).closed);
    assert.equal(c.launches("pass"), 2, "the pass judged the moved branch");
    assert.equal(requests(c.ticket(number)).length, 1, "no new question for the chef");
    assert.equal(c.merged(), 1, c.lines.join("\n"));
    assert.equal(asked.mergedHead, moved, "the merged commit is the one the pass judged last");
  } finally {
    await settled(c.root);
  }
});

test("circuit 6: the CI is green for an older commit only: the moved branch is not merged", async () => {
  const c = circuit("chef");
  try {
    const { number, review, asked, judged } = await approved(c);
    assert.deepEqual(await c.answer(number, c.reply(review, "approve")), { sent: true });
    asked.sha = judged;
    move(c, asked.head);
    await c.turns(() => c.launches("pass") === 2);
    await c.turns(() => c.lines.some((line) => line.includes("not merged: the CI read is for")));
    assert.ok(c.launches("pass") >= 2, "the pass judged the moved branch");
    assert.equal(c.merged(), 0, c.lines.join("\n"));
    assert.equal(requests(c.ticket(number)).length, 1);
    // The CI reaches the new commit: the merge follows.
    delete asked.sha;
    await c.turns(() => c.ticket(number).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
  } finally {
    await settled(c.root);
  }
});

test("circuit 6: the branch did not move but the CI read is for another commit: the approval waits for the CI of that commit", async () => {
  const c = circuit("chef");
  try {
    const { number, review, asked } = await approved(c);
    asked.sha = "0".repeat(40);
    assert.deepEqual(await c.answer(number, c.reply(review, "approve")), { sent: true });
    for (let i = 0; i < 6; i++) await c.kitchen.turn();
    assert.equal(c.merged(), 0, c.lines.join("\n"));
    delete asked.sha;
    await c.turns(() => c.ticket(number).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
  } finally {
    await settled(c.root);
  }
});

inSteps("circuit 5: in `auto` the same deliveries need no request and no captures", "auto", (c) => ({ one: c.fake.add("Draw the thing", ["fire"]), two: c.fake.add("Choose the layout", ["fire"]) }), [
  ["circuit 5, the deliveries: two cooks work at once", launch("cook", 2)],
  ["circuit 5, the merges: in `auto` both merge with no request and no captures", async (c, { one, two }) => {
    await c.turns(() => c.ticket(one).closed && c.ticket(two).closed);
    assert.equal(c.merged(), 2, c.lines.join("\n"));
    for (const number of [one, two]) {
      assert.equal(requests(c.ticket(number)).length, 0);
      assert.ok(!c.ticket(number).labels.includes("parked:chef"));
      assert.match(JSON.stringify(await c.see(number)), /no design request waits/);
    }
    assert.ok(!git(c.root, "ls-tree", "-r", "--name-only", "refs/heads/cook/1-github").includes("docs/captures"));
  }],
]);

// An epic of this project: its branch (with its work and, when `taken`, the captures of it) and the ticket that carries it.
function epicOf(c: ReturnType<typeof circuit>, taken: boolean, laterChange = false) {
  const { seed, fake } = c;
  const epic = fake.add("Big thing", ["epic", "prio:1"]);
  c.ticket(epic).comments.push("Split by the manager into #2, #3.");
  fake.options.epicBranches.push(epic);
  if (taken) {
    writeFileSync(join(seed, "feature.txt"), "epic work");
    mkdirSync(join(seed, `docs/captures/${epic}`), { recursive: true });
    for (const name of ["before.png", "after.png"]) writeFileSync(join(seed, `docs/captures/${epic}/${name}`), Buffer.concat([HEADER, Buffer.from(name)]));
    sh(seed, "add", "-A");
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "epic work");
    writeFileSync(join(seed, `docs/captures/${epic}/review.json`), JSON.stringify({ source: sh(seed, "rev-parse", "HEAD").trim(), screens: [{ name: "Feature", note: "Changed.", before: "before.png", after: "after.png" }] }));
    sh(seed, "add", "-A");
    sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "captures");
    if (laterChange) {
      writeFileSync(join(seed, "feature.txt"), "the send-back child's change");
      sh(seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qam", "later change");
    }
    fake.prs.push({ number: 50, head: `epic/${epic}`, checks: "SUCCESS", merged: false, base: "main", body: "Epic PR.\n" });
    c.ticket(epic).labels.push("in-pass");
  }
  sh(seed, "push", "-q", "origin", `HEAD:refs/heads/epic/${epic}`);
  return epic;
}
const childrenOf = (c: ReturnType<typeof circuit>, epic: number, start: string) => [...c.fake.issues.values()].filter((one) => one.body.startsWith(`Epic: #${epic}\n\n${start}`));

inSteps("circuit 3, the choice: an epic's choice ticket is answered through the app and merges on the epic's branch with its direction", "chef", (c) => {
  const epic = epicOf(c, false);
  return { epic, choice: c.fake.add("Choose the layout", ["fire"], `Epic: #${epic}\n\nChoose the layout.`) };
}, [
  ["circuit 3, the choice, the sketches: the epic's choice ticket is answered through the app", async (c, { choice }) => {
    await c.turns(() => c.waits(choice));
    const sketches = shown(await c.see(choice));
    assert.equal(sketches.kind, "sketches");
    assert.deepEqual(await c.answer(choice, c.reply(sketches, "choose", "B")), { sent: true });
  }],
  ["circuit 3, the choice, the direction: a cook builds the chosen sketch", launch("cook", 2)],
  ["circuit 3, the choice, the pass: the direction goes to the pass", launch("pass", 1)],
  ["circuit 3, the choice, the merge: the choice merges on the epic's branch with its direction", async (c, { epic, choice }) => {
    await c.turns(() => c.ticket(choice).closed);
    assert.equal(c.merged(), 1, c.lines.join("\n"));
    await c.kitchen.turn();
    assert.deepEqual(git(c.root, "ls-tree", "--name-only", "-r", `epic/${epic}`, `docs/captures/${epic}`).split("\n"), [`docs/captures/${epic}/direction.md`, `docs/captures/${epic}/direction.png`]);
  }],
]);

// The judge's `merge` on a request that shows no images, as the app posts it on the card: the answer, then `parked:chef` lifted.
const merges = (c: Circuit, epic: number) => {
  c.ticket(epic).comments.push("<!-- brigade:reponse gesture=resume -->\nmerge");
  c.ticket(epic).labels = c.ticket(epic).labels.filter((label) => label !== "parked:chef");
};
const lastRequest = (issue: FakeIssue) => readRequest(requests(issue).at(-1) as string);

inSteps("circuit 3, the epic's request: the final PR without captures is asked of the chef with its change alone, and merges on `merge`; no ticket takes captures", "chef", (c) => {
  const epic = epicOf(c, false);
  return { epic, child: c.fake.add("Build the cards", ["fire"], `Epic: #${epic}\n\nBuild it.`) };
}, [
  ["circuit 3, the epic's request, the child: a cook builds the epic's child", launch("cook", 1)],
  ["circuit 3, the epic's request, the child's merge: the child merges on the epic's branch", async (c, { child }) => {
    await c.turns(() => c.ticket(child).closed);
    assert.ok(c.ticket(child).closed, c.lines.join("\n"));
  }],
  ["circuit 3, the epic's request, the epic's pass: the epic's PR goes to the pass", launch("pass", 2)],
  ["circuit 3, the epic's request, the approval: one request, no captures ticket, then the chef's `merge` merges the epic", async (c, { epic }) => {
    await c.turns(() => c.waits(epic));
    assert.equal(childrenOf(c, epic, "Captures of epic").length, 0);
    assert.equal(requests(c.ticket(epic)).length, 1);
    assert.equal(lastRequest(c.ticket(epic))?.kind === "review" && (lastRequest(c.ticket(epic)) as { images: string }).images, "none");
    merges(c, epic);
    await c.turns(() => c.ticket(epic).closed);
    assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, true, c.lines.join("\n"));
  }],
]);

inSteps("circuit 3, the send-back: exactly one child opens with the chef's words, and its merge makes the captures out of date: the chef is asked again with the change alone", "chef", (c) => ({ epic: epicOf(c, true) }), [
  ["circuit 3, the send-back, the words: the epic's captures wait for the chef, who sends them back through the app", async (c, { epic }) => {
    await c.turns(() => c.waits(epic));
    const first = shown(await c.see(epic));
    assert.deepEqual(await c.answer(epic, c.reply(first, "send-back", "Merge the two buttons")), { sent: true });
  }],
  ["circuit 3, the send-back, the child: a cook takes the child the chef's words open", launch("cook", 1)],
  ["circuit 3, the send-back, its merge: exactly one child, with the chef's words, and a second request without images", async (c, { epic }) => {
    await c.turns(() => requests(c.ticket(epic)).length === 2 && c.waits(epic));
    assert.equal(childrenOf(c, epic, "Captures of epic").length, 0);
    assert.equal(childrenOf(c, epic, "The chef answered").length, 1);
    assert.match((childrenOf(c, epic, "The chef answered")[0] as FakeIssue).body, /Merge the two buttons$/);
    assert.ok((childrenOf(c, epic, "The chef answered")[0] as FakeIssue).closed);
    assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, false);
    assert.equal((lastRequest(c.ticket(epic)) as { images: string }).images, "none");
  }],
]);

inSteps("circuit 3, new captures: out-of-date captures open no ticket, and the chef's `merge` on the change alone merges the epic", "chef", (c) => ({ epic: epicOf(c, true, true) }), [
  ["circuit 3, new captures, the epic's pass: the epic's PR goes to the pass with no captures to show", launch("pass", 1)],
  ["circuit 3, new captures, the approval: no captures ticket, one request, then the chef's approval merges the epic", async (c, { epic }) => {
    await c.turns(() => requests(c.ticket(epic)).length === 1 && c.waits(epic));
    assert.equal(childrenOf(c, epic, "Captures of epic").length, 0, c.lines.join("\n"));
    assert.equal((lastRequest(c.ticket(epic)) as { images: string }).images, "none");
    merges(c, epic);
    await c.turns(() => c.ticket(epic).closed);
    assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, true, c.lines.join("\n"));
  }],
]);
