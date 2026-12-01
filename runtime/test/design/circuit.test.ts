// The whole design circuit (spec 8.3 to 8.6, 11): the kitchen and the app's `readDesign` and `answerDesign` on one fake GitHub.
// A real git origin; the issues, comments and labels of the kitchen's fake `gh` are what the app reads and writes through REST,
// and the images it reads are the blobs of that origin. Each test is one delivery from the first cook to the merge.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { answerDesign } from "../../../app/src/design-review/answer-design.ts";
import { readDesign, type DesignSeen } from "../../../app/src/design-review/read-review.ts";
import type { CallGitHub } from "../../../app/src/board/client.ts";
import { gitCli, openKitchen } from "../../src/kitchen/kitchen.ts";
import { readRequest, type DesignAnswer } from "../../src/design/review-file.ts";
import type { Gh } from "../../src/kitchen/github.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { fakeGh, origin, sh, until, type FakeIssue, type FakePr } from "../support/fake-kitchen.ts";

const COOK = `#!/bin/sh
input=$(cat)
n=\${PWD##*/}; n=\${n%%-*}
png() { printf '\\211PNG\\r\\n\\032\\n%s' "$(date +%s%N)"; }
commit() { git add -A; git -c user.email=c@k -c user.name=cook commit -qm "$1"; }
captures() { src=$(git rev-parse HEAD); mkdir -p "$1"; png > "$1/before.png"; png > "$1/after.png"
  echo "{\\"source\\":\\"$src\\",\\"screens\\":[{\\"name\\":\\"Feature\\",\\"note\\":\\"Changed.\\",\\"before\\":\\"before.png\\",\\"after\\":\\"after.png\\"}]}" > "$1/review.json"; commit captures; }
done_() { printf '%s\\n' '{"type":"result","result":"Done: the work is committed, and this report is long enough to be one"}'; }
case "$input" in
  *"Tu es un **cook**"*)
    epic=$(printf %s "$input" | sed -n 's/^Epic: #\\([0-9]*\\)$/\\1/p' | head -1)
    for_captures=$(printf %s "$input" | sed -n 's/^Captures of epic #\\([0-9]*\\)$/\\1/p' | head -1)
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
    elif [ -n "$for_captures" ]; then captures "docs/captures/$for_captures"; done_
    else echo "work $(date +%s%N)" > feature.txt; commit work; [ -n "$CAPTURES" ] && [ -z "$epic" ] && captures "$folder"; done_; fi ;;
  *"Tu es le **pass**"*) printf '%s\\n' '{"type":"result","result":"All of Done when is there.\\n## What changes for the user\\nYou can see it.\\nVERDICT: merge"}' ;;
  *) printf '%s\\n' '{"type":"result","result":"none"}' ;;
esac
`;

const bare = (root: string) => join(root, "origin.git");
const git = (root: string, ...args: string[]) => sh(bare(root), ...args).trim();

// One project: the origin, the kitchen (`design` is its setting), and the app's two functions on the same issues and the same repository.
function circuit(design: "auto" | "chef") {
  const { root, clone, seed } = origin();
  const fake = fakeGh();
  fake.options.origin = bare(root);
  writeFileSync(join(root, "circuit-agent.sh"), COOK, { mode: 0o755 });
  const env = { ...process.env, GIT_AUTHOR_NAME: "k", GIT_AUTHOR_EMAIL: "k@k", GIT_COMMITTER_NAME: "k", GIT_COMMITTER_EMAIL: "k@k" };
  const lines: string[] = [];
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
  const cooks: string[] = [];
  const restart = () => openKitchen({ repo: "o/r", base: "main", clone, worktrees: join(root, "wt"), state: join(root, "state"), gh, git: gitCli(env, clone), launch: (kind: Kind, cwd, _write, _calibration, input) => (kind === "cook" && cooks.push(input), { command: join(root, "circuit-agent.sh"), args: [], input, cwd, env: { ...env, CAPTURES: design === "chef" ? "1" : "" }, secrets: {} }), places: () => 2, settings: () => ({ risk: [], release: "auto", design, screens: design === "chef" ? ["feature"] : [] }), supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line) });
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
  const turns = (condition: () => boolean) => until(condition, kitchen.turn, 0);
  const merged = () => fake.prs.filter((pr) => pr.merged).length;
  return { root, seed, fake, lines, cooks, kitchen, restart, ticket, read, see, answer, reply, waits, turns, merged };
}
const requests = (issue: FakeIssue) => issue.comments.filter((body) => readRequest(body) !== null);
const shown = (seen: DesignSeen | { refused: string }): DesignSeen => (assert.ok(!("refused" in seen), JSON.stringify(seen)), seen as DesignSeen);

test("circuit 1: sketches, choose, finished screens, approve, merge", async () => {
  const c = circuit("chef");
  const number = c.fake.add("Choose the layout", ["fire"]);
  await c.turns(() => c.waits(number));
  const sketches = shown(await c.see(number));
  assert.equal(sketches.kind, "sketches");
  assert.deepEqual(sketches.kind === "sketches" ? sketches.sketches.map((one) => [one.letter, one.recommended, "data" in one.image]) : [], [["A", false, true], ["B", true, true]]);
  assert.deepEqual(await c.answer(number, c.reply(sketches, "choose", "B, thanks")), { sent: true });
  await c.turns(() => c.waits(number) && c.ticket(number).labels.includes("approved"));
  const review = shown(await c.see(number));
  assert.equal(review.kind, "review");
  assert.equal(c.merged(), 0);
  assert.deepEqual(await c.answer(number, c.reply(review, "approve")), { sent: true });
  await c.turns(() => c.ticket(number).closed);
  assert.equal(c.merged(), 1, c.lines.join("\n"));
  assert.equal(requests(c.ticket(number)).length, 2);
});

test("circuit 2: send-back with words, new images, approve, merge", async () => {
  const c = circuit("chef");
  const number = c.fake.add("Draw the thing", ["fire"]);
  await c.turns(() => c.waits(number) && c.ticket(number).labels.includes("approved"));
  const first = shown(await c.see(number));
  assert.deepEqual(await c.answer(number, c.reply(first, "send-back", "Merge the two buttons")), { sent: true });
  await c.turns(() => requests(c.ticket(number)).length === 2 && c.waits(number));
  assert.match(c.cooks[1] ?? "", /Merge the two buttons/);
  assert.equal(c.merged(), 0);
  const second = shown(await c.see(number));
  assert.notEqual(second.request.images, first.request.images);
  assert.deepEqual(await c.answer(number, c.reply(second, "approve")), { sent: true });
  await c.turns(() => c.ticket(number).closed);
  assert.equal(c.merged(), 1, c.lines.join("\n"));
});

test("circuit 4: the images change between the reading and the answer: `changed`, nothing is posted, nothing merges", async () => {
  const c = circuit("chef");
  const number = c.fake.add("Draw the thing", ["fire"]);
  await c.turns(() => c.waits(number) && c.ticket(number).labels.includes("approved"));
  const seen = shown(await c.see(number));
  // The branch moves on with another image, the pass approves it, and the kitchen asks again.
  sh(c.seed, "fetch", "-q", "origin");
  sh(c.seed, "checkout", "-q", "-B", "moved", "origin/cook/1-github");
  writeFileSync(join(c.seed, "docs/captures/1/after.png"), Buffer.from("\x89PNG\r\n\x1a\nanother image", "latin1"));
  sh(c.seed, "add", "-A");
  sh(c.seed, "-c", "user.email=s@s", "-c", "user.name=s", "commit", "-qm", "moved");
  sh(c.seed, "push", "-q", "origin", "HEAD:refs/heads/cook/1-github");
  // The kitchen has not noticed yet: the app's answer still fits the request the chef saw, so it is the new request that makes it stale.
  c.ticket(number).labels = c.ticket(number).labels.filter((label) => label !== "parked:chef");
  await c.turns(() => requests(c.ticket(number)).length === 2 && c.waits(number));
  const before = c.ticket(number).comments.length;
  assert.deepEqual(await c.answer(number, c.reply(seen, "approve")), { changed: true });
  assert.equal(c.ticket(number).comments.length, before);
  for (let i = 0; i < 3; i++) await c.kitchen.turn();
  assert.equal(c.merged(), 0);
  assert.ok(c.waits(number));
});

test("circuit 5: in `auto` the same deliveries need no request and no captures", async () => {
  const c = circuit("auto");
  const one = c.fake.add("Draw the thing", ["fire"]);
  const two = c.fake.add("Choose the layout", ["fire"]);
  await c.turns(() => c.ticket(one).closed && c.ticket(two).closed);
  assert.equal(c.merged(), 2, c.lines.join("\n"));
  for (const number of [one, two]) {
    assert.equal(requests(c.ticket(number)).length, 0);
    assert.ok(!c.ticket(number).labels.includes("parked:chef"));
    assert.match(JSON.stringify(await c.see(number)), /no design request waits/);
  }
  assert.ok(!git(c.root, "ls-tree", "-r", "--name-only", "refs/heads/cook/1-github").includes("docs/captures"));
});

// An epic of this project: its branch (with its work and, when `taken`, the captures of it) and the ticket that carries it.
function epicOf(c: ReturnType<typeof circuit>, taken: boolean, laterChange = false) {
  const { seed, fake } = c;
  const epic = fake.add("Big thing", ["epic", "prio:1"]);
  c.ticket(epic).comments.push("Split by the manager into #2, #3.");
  fake.options.epicBranches.push(epic);
  if (taken) {
    writeFileSync(join(seed, "feature.txt"), "epic work");
    mkdirSync(join(seed, `docs/captures/${epic}`), { recursive: true });
    for (const name of ["before.png", "after.png"]) writeFileSync(join(seed, `docs/captures/${epic}/${name}`), Buffer.from(`\x89PNG\r\n\x1a\n${name}`, "latin1"));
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

test("circuit 3, the choice: an epic's choice ticket is answered through the app and merges on the epic's branch with its direction", async () => {
  const c = circuit("chef");
  const epic = epicOf(c, false);
  const choice = c.fake.add("Choose the layout", ["fire"], `Epic: #${epic}\n\nChoose the layout.`);
  await c.turns(() => c.waits(choice));
  const sketches = shown(await c.see(choice));
  assert.equal(sketches.kind, "sketches");
  assert.deepEqual(await c.answer(choice, c.reply(sketches, "choose", "B")), { sent: true });
  await c.turns(() => c.ticket(choice).closed);
  assert.equal(c.merged(), 1, c.lines.join("\n"));
  await c.kitchen.turn();
  assert.deepEqual(git(c.root, "ls-tree", "--name-only", "-r", `epic/${epic}`, `docs/captures/${epic}`).split("\n"), [`docs/captures/${epic}/direction.md`, `docs/captures/${epic}/direction.png`]);
});

test("circuit 3, the captures: the final PR without captures gets one captures ticket, then the chef approves it and the epic merges", async () => {
  const c = circuit("chef");
  const epic = epicOf(c, false);
  const child = c.fake.add("Build the cards", ["fire"], `Epic: #${epic}\n\nBuild it.`);
  await c.turns(() => c.ticket(child).closed);
  await c.turns(() => c.waits(epic));
  assert.equal(childrenOf(c, epic, "Captures of epic").length, 1);
  const review = shown(await c.see(epic));
  assert.equal(review.kind, "review");
  assert.deepEqual(await c.answer(epic, c.reply(review, "approve")), { sent: true });
  await c.turns(() => c.ticket(epic).closed);
  assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, true, c.lines.join("\n"));
});

test("circuit 3, the send-back: exactly one child opens with the chef's words, and its merge makes the captures out of date", async () => {
  const c = circuit("chef");
  const epic = epicOf(c, true);
  await c.turns(() => c.waits(epic));
  const first = shown(await c.see(epic));
  assert.deepEqual(await c.answer(epic, c.reply(first, "send-back", "Merge the two buttons")), { sent: true });
  await c.turns(() => childrenOf(c, epic, "Captures of epic").length === 1);
  assert.equal(childrenOf(c, epic, "The chef answered").length, 1);
  assert.match((childrenOf(c, epic, "The chef answered")[0] as FakeIssue).body, /Merge the two buttons$/);
  assert.ok((childrenOf(c, epic, "The chef answered")[0] as FakeIssue).closed);
  assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, false);
  assert.equal(requests(c.ticket(epic)).length, 1);
});

test("circuit 3, new captures: out-of-date captures give one captures ticket, then the chef's approval merges the epic", async () => {
  const c = circuit("chef");
  const epic = epicOf(c, true, true);
  await c.turns(() => requests(c.ticket(epic)).length === 1 && c.waits(epic));
  assert.equal(childrenOf(c, epic, "Captures of epic").length, 1, c.lines.join("\n"));
  assert.deepEqual(await c.answer(epic, c.reply(shown(await c.see(epic)), "approve")), { sent: true });
  await c.turns(() => c.ticket(epic).closed);
  assert.equal(c.fake.prs.find((pr: FakePr) => pr.head === `epic/${epic}`)?.merged, true, c.lines.join("\n"));
  assert.equal(childrenOf(c, epic, "Captures of epic").length, 1);
});
