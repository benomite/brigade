import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test, type TestContext } from "node:test";
import { wantedProjects } from "../../src/wanted/take-wanted.ts";
import { parseWanted, WANTED_REFUSALS_FILE, type WantedProject } from "../../src/wanted/wanted-file.ts";
import { projectsOfTheKitchen } from "../../src/shared/index.ts";
import { ENV_GIT, git, repertoireTemporaire } from "../outils.ts";

const AT = "2026-12-31T09:00:00.000Z";

function aStation(t: TestContext) {
  const remotes = repertoireTemporaire(t);
  const work = repertoireTemporaire(t);
  git(work, "init", "-q", "-b", "trunk");
  writeFileSync(join(work, "README.md"), "app\n");
  git(work, "add", "README.md");
  git(work, "commit", "-q", "-m", "first");
  mkdirSync(join(remotes, "owner"), { recursive: true });
  git(remotes, "clone", "-q", "--bare", work, join(remotes, "owner", "app.git"));
  const root = repertoireTemporaire(t);
  const site = `${pathToFileURL(remotes).href}/`;
  const env = { ...ENV_GIT, GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: `url.${site}.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/", GIT_CONFIG_KEY_1: `url.${site}.insteadOf`, GIT_CONFIG_VALUE_1: "https://gitlab.com/" };
  const said: string[] = [];
  let clock = Date.parse(AT);
  let wanted: WantedProject[] = [];
  const station = wantedProjects({ root, env, request: async () => JSON.stringify({ brigade: "wanted", projects: wanted }), say: (line) => said.push(line), now: () => clock });
  return {
    root,
    said,
    station,
    ask: (...projects: WantedProject[]) => (wanted = projects),
    later: (ms: number) => (clock += ms),
    lines: () => (existsSync(join(root, "kitchen", "projects")) ? readFileSync(join(root, "kitchen", "projects"), "utf8") : ""),
    refusals: () => (station.documents()[WANTED_REFUSALS_FILE] as { refusals: { repo: string; reason: string }[] }).refusals,
  };
}

test("a project the app asks of the station is cloned by the station and its line added, on the repository's default branch (#6707)", async (t) => {
  const one = aStation(t);
  one.ask({ name: "app", repo: "owner/app", host: "github", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "app owner/app trunk\n");
  assert.equal(git(join(one.root, "app", "depot"), "rev-parse", "--abbrev-ref", "HEAD"), "trunk");
  assert.equal(existsSync(join(one.root, "app", "depot.taking")), false);
  assert.deepEqual(one.refusals(), []);
  assert.match(one.said.join("\n"), /it cooks app \(owner\/app\) now, as the app asked/);
});

test("a project the station already cooks is not added twice, and one removed by hand afterwards is not added back until the app asks again (#6707)", async (t) => {
  const one = aStation(t);
  one.ask({ name: "app", repo: "owner/app", host: "github", requestedAt: AT });
  await one.station.take();
  await one.station.take();
  assert.equal(one.lines(), "app owner/app trunk\n");
  writeFileSync(join(one.root, "kitchen", "projects"), "");
  await one.station.take();
  assert.equal(one.lines(), "", "the chef took it out of the station: the same request does not bring it back");
  one.ask({ name: "app", repo: "owner/app", host: "github", requestedAt: "2026-12-31T10:00:00.000Z" });
  await one.station.take();
  assert.equal(one.lines(), "app owner/app trunk\n", "the clone already there is the project's: it is used again");
});

test("a mixed project keeps the repository of its tickets, and a project on another code host is cloned from there (#6707)", async (t) => {
  const one = aStation(t);
  one.ask({ name: "app", repo: "owner/app", host: "gitlab", tickets: "owner/tickets", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "app owner/app trunk TICKETS=owner/tickets\n");
});

test("a repository the station cannot read leaves nothing half made: no line, no clone, and its reason is published until it is tried again five minutes later (#6707)", async (t) => {
  const one = aStation(t);
  one.ask({ name: "gone", repo: "owner/gone", host: "github", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "");
  assert.equal(existsSync(join(one.root, "gone", "depot")), false);
  assert.equal(existsSync(join(one.root, "gone", "depot.taking")), false);
  const [refusal] = one.refusals();
  assert.equal(refusal?.repo, "owner/gone");
  assert.match(refusal?.reason ?? "", /^it cannot read owner\/gone: /);
  const told = one.said.length;
  await one.station.take();
  assert.equal(one.said.length, told, "the same refusal is not said again");
  one.later(5 * 60_000);
  rmSync(join(one.root, "gone"), { recursive: true, force: true });
  await one.station.take();
  assert.equal(one.refusals().length, 1, "tried again, still refused");
  one.ask();
  await one.station.take();
  assert.deepEqual(one.refusals(), [], "a request the app withdrew is no longer refused");
});

test("a name another project of the station already holds is refused, and the station's file is not touched (#6707)", async (t) => {
  const one = aStation(t);
  mkdirSync(join(one.root, "kitchen"), { recursive: true });
  writeFileSync(join(one.root, "kitchen", "projects"), "app other/app main\n");
  one.ask({ name: "app", repo: "owner/app", host: "github", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "app other/app main\n");
  assert.deepEqual(one.refusals(), [{ repo: "owner/app", reason: "this station already cooks another project called app (other/app)" }]);
});

test("a folder already holding another repository is refused, never overwritten (#6707)", async (t) => {
  const one = aStation(t);
  mkdirSync(join(one.root, "app", "depot"), { recursive: true });
  git(join(one.root, "app", "depot"), "init", "-q");
  git(join(one.root, "app", "depot"), "remote", "add", "origin", "https://github.com/someone/else.git");
  one.ask({ name: "app", repo: "owner/app", host: "github", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "");
  assert.match(one.refusals()[0]?.reason ?? "", /already holds something else than owner\/app/);
});

test("the request is read field by field: a name, a path or a code host it cannot trust is left out (#6707)", () => {
  const file = (projects: unknown[]) => JSON.stringify({ brigade: "wanted", projects });
  const good = { name: "app", repo: "owner/app", host: "github", requestedAt: AT };
  assert.deepEqual(parseWanted(file([good])), [good]);
  for (const bad of [
    { ...good, name: "two words" },
    { ...good, name: "../up" },
    { ...good, repo: "owner/../etc" },
    { ...good, repo: "owner" },
    { ...good, repo: "owner/app.git" },
    { ...good, repo: "-c/x" },
    { ...good, host: "example.com" },
    { ...good, requestedAt: "soon" },
    { ...good, tickets: "x y/z" },
  ])
    assert.deepEqual(parseWanted(file([bad])), [], JSON.stringify(bad));
  assert.deepEqual(parseWanted("not json"), []);
  assert.deepEqual(parseWanted(JSON.stringify({ brigade: "other", projects: [good] })), []);
  assert.deepEqual(parseWanted(undefined), []);
});

test("a name that is a folder of the station itself, its kitchen for one, is refused: nothing is cloned into it (#6707)", async (t) => {
  const one = aStation(t);
  mkdirSync(join(one.root, "kitchen"), { recursive: true });
  writeFileSync(join(one.root, "kitchen", "projects"), "");
  one.ask({ name: "kitchen", repo: "owner/app", host: "github", requestedAt: AT });
  await one.station.take();
  assert.equal(one.lines(), "");
  assert.equal(existsSync(join(one.root, "kitchen", "depot")), false);
  assert.match(one.refusals()[0]?.reason ?? "", /kitchen already holds something else than owner\/app/);
});

test("a line of the station's projects that names no clone gets its clone made by the station when it is missing, said once, and the kitchen waits for it (#6707)", async (t) => {
  const one = aStation(t);
  mkdirSync(join(one.root, "kitchen"), { recursive: true });
  writeFileSync(join(one.root, "kitchen", "projects"), "app owner/app trunk\nkept owner/app trunk CLONE=/nowhere/kept\n");
  const [app, kept] = projectsOfTheKitchen(one.root);
  assert.equal(one.station.awaitsItsClone(app!), true, "the kitchen does not open a project before its clone is there");
  assert.equal(one.station.awaitsItsClone(kept!), false, "a clone the line names is the chef's: the station never makes it");
  await one.station.take();
  assert.equal(git(join(one.root, "app", "depot"), "rev-parse", "--abbrev-ref", "HEAD"), "trunk");
  assert.equal(one.station.awaitsItsClone(app!), false);
  assert.equal(existsSync("/nowhere/kept"), false);
  await one.station.take();
  assert.deepEqual(one.said, [`station: the line of app names no clone and ${join(one.root, "app", "depot")} was missing: it cloned owner/app there itself`]);
});

test("a missing clone the station cannot make is said once with its reason, leaves nothing half made, and is tried again five minutes later (#6707)", async (t) => {
  const one = aStation(t);
  mkdirSync(join(one.root, "kitchen"), { recursive: true });
  writeFileSync(join(one.root, "kitchen", "projects"), "gone owner/gone main\n");
  await one.station.take();
  await one.station.take();
  assert.equal(one.said.length, 1, one.said.join("\n"));
  assert.match(one.said[0] ?? "", /^station: the line of gone names no clone and it cannot make .* — it cannot read owner\/gone: /);
  assert.equal(existsSync(join(one.root, "gone", "depot")), false);
  assert.equal(existsSync(join(one.root, "gone", "depot.taking")), false);
  one.later(5 * 60_000);
  await one.station.take();
  assert.equal(one.said.length, 1, "tried again, the same reason is not said again");
});
