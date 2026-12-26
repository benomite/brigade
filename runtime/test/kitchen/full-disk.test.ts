// The station's disk never fills without a word, and a take that fails on it is no try (#6145): on 2026-12-21 the box's
// disk reached 100%, every take failed ("No space left on device", git's "couldn't write"), and three tickets were parked
// for the supervisor after three failed takes for a cause that was not theirs, while nothing said the disk was full.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitCli } from "../../src/kitchen/kitchen.ts";
import type { Kind } from "../../src/kitchen/runs.ts";
import { DISK_TITLE, biggestOf, stationDisk, type DiskProbe } from "../../src/supervision/disk-watch.ts";
import { openKitchen, plainGit, plainSandbox } from "../support/plain-kitchen.ts";
import { fakeGh, origin, turnsUntil, type FakeIssue } from "../support/fake-kitchen.ts";
import { ENV_GIT } from "../outils.ts";

const GB = 2 ** 30, TOTAL = 145 * GB;
// A disk whose free space the test sets, and what `du` would list.
const diskOf = (state: { free: number }): DiskProbe => ({ space: () => ({ free: state.free, total: TOTAL }), biggest: async () => "13G\t/var/lib/brigade/kitchen\n9.1G\t/var/lib/brigade/espace\n" });
const alertsOf = (fake: ReturnType<typeof fakeGh>) => [...fake.issues.values()].filter((one) => one.title === DISK_TITLE);

// One project of a station whose projects' states are `<station>/kitchen/<name>`, as on a box.
function project(name: string, disk: DiskProbe, more: Partial<Parameters<typeof openKitchen>[0]> = {}) {
  const { root, clone, agent } = origin();
  const fake = fakeGh(), lines: string[] = [];
  const kitchen = (station: string) => openKitchen({
    repo: `o/${name}`, base: "main", clone, worktrees: join(root, "wt"), state: join(station, "kitchen", name), gh: fake.gh, git: gitCli({ ...ENV_GIT }, clone), disk,
    launch: (_kind: Kind, cwd, _write, _calibration, input) => ({ command: agent, args: [], input, cwd, env: { ...ENV_GIT }, secrets: {} }),
    places: () => 2, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: (line) => lines.push(line), ...more,
  });
  return { root, fake, lines, kitchen };
}

test("under 10% free, the station says it once, in one parked:chef issue with what takes the space, whatever the number of projects; from 15% free on, it closes it (#6145)", async () => {
  const space = { free: 30 * GB }, disk = diskOf(space);
  const a = project("a", disk), b = project("b", disk);
  const station = join(a.root, "station");
  const [one, two] = [a.kitchen(station), b.kitchen(station)];
  const turns = async (n: number) => { for (let i = 0; i < n; i++) { await one.turn(); await two.turn(); } };
  await turns(1);
  assert.deepEqual([...alertsOf(a.fake), ...alertsOf(b.fake)], [], "20% free says nothing");
  space.free = 13 * GB;
  await turns(3);
  const said = [...alertsOf(a.fake), ...alertsOf(b.fake)];
  assert.equal(said.length, 1, [...a.lines, ...b.lines].join("\n"));
  const alert = said[0] as FakeIssue;
  assert.deepEqual(alert.labels, ["parked:chef"]);
  assert.match(alert.body, /has 13\.0 GB free of 145\.0 GB/);
  assert.match(alert.body, /What takes the space in the station's folders:\n\n```\n13G\t\/var\/lib\/brigade\/kitchen\n9\.1G\t\/var\/lib\/brigade\/espace\n```/);
  assert.match(alert.body, /cleans by itself[^]*still grows[^]*Claude CLI logs[^]*removed after 2 days[^]*proof folders[^]*removed after 1 day/);
  assert.ok(a.lines.includes(`#${alert.number} opened: the station's disk has 13.0 GB free`), a.lines.join("\n"));
  // Between 10% and 15%, nothing moves: the alert stays open, no other is opened.
  space.free = 18 * GB;
  await turns(2);
  assert.equal(alert.closed, false);
  assert.equal([...alertsOf(a.fake), ...alertsOf(b.fake)].length, 1);
  // Room again: the alert closes itself, and the next shortage is said again.
  space.free = 22 * GB;
  await turns(1);
  assert.equal(alert.closed, true);
  assert.match(a.fake.issues.get(alert.number)?.comments.at(-1) ?? "", /^Closed by the kitchen: the station's disk has 22\.0 GB free again, of 145\.0 GB\./);
  space.free = 5 * GB;
  await turns(1);
  assert.equal([...alertsOf(a.fake), ...alertsOf(b.fake)].filter((one) => !one.closed).length, 1);
});

test("a take that fails on a full disk counts no try, parks nothing, and the disk is said to the chef; with room again the ticket is cooked (#6143, #6145)", async () => {
  const space = { free: 67 * 2 ** 20 }, disk = diskOf(space);
  let full = true;
  // What git said on the box: "couldn't write", with no word of the disk.
  const write = (cwd: string, args: string[], input?: string) => (full && args.includes("update-ref") ? Promise.reject(new Error(`Command failed: git update-ref ${args.join(" ")}\nerror: couldn't write '${cwd}/.git/refs/remotes/origin/main.lock'\nfatal: update_ref failed for ref 'refs/remotes/origin/main': couldn't write`)) : plainGit(cwd, args, input));
  const p = project("a", disk, { sandbox: { ...plainSandbox, write } });
  const ticket = p.fake.add("Add a feature", ["fire", "prio:0"]);
  const kitchen = p.kitchen(join(p.root, "station"));
  for (let i = 0; i < 4; i++) await kitchen.turn();
  const issue = p.fake.issues.get(ticket) as FakeIssue;
  assert.deepEqual(issue.labels.filter((label) => /^(try:|parked|taken)/.test(label)), [], p.lines.join("\n"));
  assert.deepEqual(issue.comments.filter((body) => /take failed|Parked/.test(body)), []);
  assert.equal(alertsOf(p.fake).length, 1, "the disk is said, once");
  // Space is back: the alert closes, the ticket is taken and cooked.
  space.free = 60 * GB;
  full = false;
  await turnsUntil(() => p.lines.includes(`#${ticket} delivered`), kitchen.turn);
  assert.equal(alertsOf(p.fake)[0]?.closed, true);
  assert.deepEqual(issue.labels.filter((label) => /^(try:|parked)/.test(label)), []);
});

test("a take that fails with ENOSPC while the free space still reads fine says the disk all the same, and counts no try (#6145)", async () => {
  const disk = diskOf({ free: 80 * GB });
  const write = (cwd: string, args: string[], input?: string) => (args.includes("update-ref") ? Promise.reject(new Error("ENOSPC: no space left on device, write")) : plainGit(cwd, args, input));
  const p = project("a", disk, { sandbox: { ...plainSandbox, write } });
  const ticket = p.fake.add("Add a feature", ["fire"]);
  const kitchen = p.kitchen(join(p.root, "station"));
  for (let i = 0; i < 2; i++) await kitchen.turn();
  assert.deepEqual((p.fake.issues.get(ticket) as FakeIssue).labels.filter((label) => /^(try:|parked|taken)/.test(label)), [], p.lines.join("\n"));
  assert.equal(alertsOf(p.fake).length, 1, p.lines.join("\n"));
  assert.match(alertsOf(p.fake)[0]?.body ?? "", /has 80\.0 GB free of 145\.0 GB/);
});

test("the station's disk is read by statfs, and what takes its space by du, folder by folder (#6145)", { skip: process.platform === "win32" ? "no du on Windows; no Windows station runs agents in bwrap" : false }, async () => {
  const station = mkdtempSync(join(tmpdir(), "station-"));
  mkdirSync(join(station, "kitchen", "big"), { recursive: true });
  writeFileSync(join(station, "kitchen", "big", "f"), Buffer.alloc(3 * 2 ** 20, 1));
  mkdirSync(join(station, "small"));
  writeFileSync(join(station, "small", "f"), "x");
  const disk = stationDisk(station, station);
  const { free, total } = disk.space();
  assert.ok(total > 0 && free > 0 && free <= total, `${free} of ${total}`);
  const listed = (await disk.biggest()).split("\n").map((line) => line.split("\t"));
  // only the 40 biggest folders are listed, and the shared temporary folder may hold many bigger ones: the small folder can be cut
  const mine = listed.filter(([, path]) => path?.startsWith(station)).map(([, path]) => path);
  assert.ok(mine.includes(station) && mine.includes(join(station, "kitchen")), listed.join("\n"));
  assert.match(listed.find(([, path]) => path === join(station, "kitchen"))?.[0] ?? "", /^3\.\dM$/, "its size, read by a human");
});

test("a station's temporary folder with thousands of folders: the alert fits an issue body and names the biggest, largest first (#6205)", () => {
  const listing = Array.from({ length: 5000 }, (_, i) => `${i % 900 + 1}${["K", "M", "G"][i % 3]}\t/tmp/${"x".repeat(60)}-${i}`).join("\n");
  const kept = biggestOf(listing), lines = kept.trim().split("\n");
  assert.ok(kept.length < 65_536 / 4 && lines.length <= 40, `${kept.length} characters`);
  assert.match(lines[0] ?? "", /^900G\t/, "largest first");
  const sizes = lines.map((line) => Number.parseFloat(line) * 1024 ** ("KMG".indexOf(line.match(/^[\d.]+(\w)/)?.[1] ?? "") + 1));
  assert.deepEqual(sizes, [...sizes].sort((a, b) => b - a));
});

test("an alert GitHub refuses is not tried again every minute (#6205)", async () => {
  const space = { free: 5 * GB }, p = project("a", diskOf(space));
  let opens = 0;
  const refuse = (args: string[], input?: string) => { if (args[0] === "issue" && args[1] === "create") { opens++; return Promise.reject(new Error("GraphQL: Body is too long")); } return p.fake.gh(args, input); };
  const station = join(p.root, "station");
  const kitchen = openKitchen({
    repo: "o/a", base: "main", clone: p.root, worktrees: join(p.root, "wt"), state: join(station, "kitchen", "a"), gh: refuse, git: gitCli({ ...ENV_GIT }, p.root), disk: diskOf(space),
    launch: () => { throw new Error("no launch"); }, places: () => 1, supervisorEveryMs: Number.MAX_SAFE_INTEGER, log: () => {},
  });
  for (let i = 0; i < 4; i++) await kitchen.turn();
  assert.equal(opens, 1, "one try, then none");
});
