// Deliveries that did not hold (#4939): of the pull requests merged on the default branch in a period, how many were
// reverted, and how many were followed by a correction within 48 hours. A one-off calculation: no service, no
// dashboard, no GitHub call — everything is read from the git history of a clone, which keeps every merge commit
// ("Merge pull request #N from …", its body the PR title) and every squash commit ("<title> (#N)").
//   node scripts/delivery-holds/holds.ts [--since 2026-11-01] [--until 2026-12-01] [--json] [--repo <clone>]
// Fetch first (`git fetch origin main`): it reads `origin/main`, else `main`, else HEAD.
//
// A delivery is a first-parent commit of the branch. Its ticket is the leading `#N — ` of its title.
//
// REVERTED, at any time after the merge:
// - a commit carrying git's trailer `This reverts commit <sha>` whose reverted commit belongs to the delivery
//   (the delivery that brought it onto the branch), or
// - a later delivery whose title starts with `Revert` (or `revert`) and names a ticket or PR of the delivery.
//
// CORRECTED, within 48 hours of the merge of the delivery: a later delivery whose title says it repairs another —
// a title that starts with `Repair`, or says `regression of #N`, `merge of #N`, `since #N`, `after #N`, `red on main <sha>`, `fixes #N` — and names it. A named `#N` is a
// ticket first (the delivery of that ticket merged last before the correction), a PR number second; a short sha
// names the delivery that holds that commit. A correction whose target merged over 48 hours earlier is listed apart
// ("late"), not counted.
//
// WHERE THE COUNT IS UNCERTAIN (printed with every run):
// - a correction that names nothing (`fix typo`, a bug filed without a number) is not seen: the count is a floor;
// - a short sha made only of digits is not read as a sha (it would catch dates and numbers);
// - a title that names a delivery without saying it repairs it (or says "repair" of something else) is missed or
//   caught by its words: the regexes read titles, not code;
// - `#N` may be a ticket or a PR: when both resolve to different deliveries the ticket wins, and the line says so;
// - a ticket delivered twice in a row (a refused PR, a partial delivery) is a retry, not a correction: the later
//   delivery is not counted against the earlier one (it is listed as a retry);
// - 48 hours run from the merge of the delivery to the merge of its correction, not from the first cook's push;
// - a delivery that was reverted and re-delivered counts once, as reverted.
import { spawnSync } from "node:child_process";

export const WINDOW_HOURS = 48;
const HOUR_MS = 3600 * 1000;

export type Delivery = { sha: string; at: number; title: string; ticket: number | null; pr: number | null };
export type Revert = { sha: string; revertedSha: string };
export type Held = { delivery: Delivery; by: Delivery | null; kind: "revert" | "correction"; note?: string };
export type Holds = {
  period: { since: number; until: number };
  merged: Delivery[];
  reverted: Held[];
  corrected: Held[];
  late: Held[];
  retries: Held[];
  didNotHold: Delivery[];
};

// A title that repairs another delivery says so in one of these ways; a "repairs" in the middle of a title does not.
const REPAIRS = /^(#\d+\s+[—-]\s+)?(repair|repair-main)\b|\bregression of #\d|\bmerge of (PR )?#\d|\bred on (main )?\(?[0-9a-f]{7}|\bfixes #\d|\b(since|after) #\d/i;

// "#12 — title (#34)" → ticket 12 and PR 34; "Merge pull request #34 from x/y" with the title as the body's first line.
export function parseDelivery(sha: string, at: number, subject: string, body: string): Delivery {
  const merge = /^Merge pull request #(\d+) from /.exec(subject);
  const title = merge ? (body.split("\n").find((l) => l.trim() !== "") ?? subject).trim() : subject.trim();
  const squash = /\(#(\d+)\)\s*$/.exec(title);
  const pr = merge ? Number(merge[1]) : squash ? Number(squash[1]) : null;
  const ticket = /^#(\d+)\s+[—-]\s/.exec(title);
  return { sha, at, title, ticket: ticket ? Number(ticket[1]) : null, pr };
}

// What a title names: `#N` numbers, and 7–40 hex characters that contain a digit (a short sha), minus its own numbers.
export function namedBy(d: Delivery): { numbers: number[]; shas: string[] } {
  const text = d.title.replace(/^#\d+\s+[—-]\s/, "").replace(/\(#\d+\)\s*$/, "");
  const numbers = [...text.matchAll(/#(\d+)/g)].map((m) => Number(m[1]!));
  const shas = [...text.matchAll(/\b([0-9a-f]{7,40})\b/g)].map((m) => m[1]!).filter((s) => /\d/.test(s) && /[a-f]/.test(s));
  return { numbers, shas };
}

// The deliveries (oldest first), the reverts git recorded (`deliveryOf` says which delivery holds a commit), a period.
export function holdsOf(
  deliveries: Delivery[],
  reverts: Revert[],
  deliveryOf: (sha: string) => Delivery | null,
  period: { since: number; until: number },
): Holds {
  const ordered = [...deliveries].sort((a, b) => a.at - b.at);
  const merged = ordered.filter((d) => d.at >= period.since && d.at < period.until);
  const inPeriod = new Set(merged);
  const reverted: Held[] = [];
  const corrected: Held[] = [];
  const late: Held[] = [];
  const retries: Held[] = [];
  const revertedSet = new Set<Delivery>();

  const lastBefore = (pick: (d: Delivery) => boolean, d: Delivery) => [...ordered].reverse().find((x) => x.at < d.at && x !== d && pick(x)) ?? null;

  for (const r of reverts) {
    const target = deliveryOf(r.revertedSha);
    const by = deliveryOf(r.sha);
    if (target && by && target !== by && inPeriod.has(target) && !revertedSet.has(target)) {
      revertedSet.add(target);
      reverted.push({ delivery: target, by, kind: "revert", note: "git trailer" });
    }
  }
  for (const d of ordered) {
    const isRevert = /^(#\d+\s+[—-]\s+)?revert\b/i.test(d.title);
    const isRepair = isRevert || REPAIRS.test(d.title);
    if (!isRepair) continue;
    const { numbers, shas } = namedBy(d);
    const seen = new Set<Delivery>();
    for (const n of numbers) {
      const byTicket = lastBefore((x) => x.ticket === n, d);
      const byPr = ordered.find((x) => x.pr === n && x.at < d.at) ?? null;
      const target = byTicket ?? byPr;
      if (!target || seen.has(target)) continue;
      seen.add(target);
      const note = byTicket && byPr && byTicket !== byPr ? `#${n} is a ticket and a PR: read as the ticket` : undefined;
      classify(d, target, isRevert, note);
    }
    for (const s of shas) {
      const target = ordered.find((x) => x.at < d.at && x.sha.startsWith(s)) ?? deliveryOf(s);
      if (!target || target === d || seen.has(target)) continue;
      seen.add(target);
      classify(d, target, isRevert);
    }
  }

  function classify(by: Delivery, target: Delivery, isRevert: boolean, note?: string) {
    if (!inPeriod.has(target) || target === by) return;
    if (isRevert) {
      if (!revertedSet.has(target)) {
        revertedSet.add(target);
        reverted.push({ delivery: target, by, kind: "revert", note: note ?? "title" });
      }
      return;
    }
    if (target.ticket !== null && target.ticket === by.ticket) return;
    const entry: Held = { delivery: target, by, kind: "correction", note };
    if (by.at - target.at <= WINDOW_HOURS * HOUR_MS) corrected.push(entry);
    else late.push(entry);
  }

  // A ticket delivered again within the window: a refused or partial delivery, not a fault the next ticket corrects.
  for (const d of merged) {
    const before = lastBefore((x) => x.ticket !== null && x.ticket === d.ticket, d);
    if (before && d.at - before.at <= WINDOW_HOURS * HOUR_MS && inPeriod.has(before)) retries.push({ delivery: before, by: d, kind: "correction", note: "same ticket" });
  }

  const didNotHold = merged.filter((d) => revertedSet.has(d) || corrected.some((c) => c.delivery === d));
  return { period, merged, reverted, corrected, late, retries, didNotHold };
}

const UNCERTAIN = [
  "A correction that names no delivery (a typo fix, a bug filed with no number) is not seen: the count is a floor.",
  "Titles are read, not code: a title that repairs without the words those forms is missed.",
  "`#N` is a ticket or a PR: when both exist, the ticket wins (flagged on its line).",
  "A ticket delivered twice (a refused PR, a partial delivery) is a retry, listed apart, not counted as a correction.",
  "The 48 hours run from the merge of the delivery to the merge of its correction.",
  "A delivery reverted and corrected counts once.",
];

export function report(h: Holds): string {
  const day = (t: number) => new Date(t).toISOString().slice(0, 10);
  const ref = (d: Delivery) => `${d.pr ? `PR #${d.pr}` : d.sha.slice(0, 8)} (${d.title.slice(0, 70)})`;
  const line = (e: Held) => `  - ${ref(e.delivery)} ← ${e.by ? ref(e.by) : "?"}${e.note ? ` [${e.note}]` : ""}`;
  const n = h.merged.length;
  const rate = n === 0 ? "n/a" : `${((100 * h.didNotHold.length) / n).toFixed(2)}%`;
  return [
    `Deliveries merged ${day(h.period.since)} to ${day(h.period.until)} (excluded): ${n}`,
    `Did not hold: ${h.didNotHold.length} (${rate}) — reverted ${h.reverted.length}, corrected within ${WINDOW_HOURS} h ${h.corrected.length}${h.reverted.some((r) => h.corrected.some((c) => c.delivery === r.delivery)) ? " (overlap counted once)" : ""}`,
    `Reverted:`, ...h.reverted.map(line),
    `Corrected within ${WINDOW_HOURS} h:`, ...h.corrected.map(line),
    `Corrected later than ${WINDOW_HOURS} h (not counted): ${h.late.length}`, ...h.late.map(line),
    `Retries of the same ticket (not counted): ${h.retries.length}`,
    `Uncertain:`, ...UNCERTAIN.map((u) => `  - ${u}`),
  ].join("\n");
}

function git(repo: string, args: string[]): string {
  const r = spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
}

// Reads the history of a clone: no network.
export function readHistory(repo: string): { deliveries: Delivery[]; reverts: Revert[]; deliveryOf: (sha: string) => Delivery | null } {
  const branch = ["origin/main", "main", "HEAD"].find((b) => spawnSync("git", ["-C", repo, "rev-parse", "--verify", "-q", b]).status === 0)!;
  const out = git(repo, ["log", "--first-parent", "--format=%H%x1f%ct%x1f%s%x1f%b%x1e", branch]);
  const deliveries = out.split("\x1e").map((r) => r.replace(/^\n/, "")).filter(Boolean).map((r) => {
    const [sha, ct, subject, body] = r.split("\x1f");
    return parseDelivery(sha!, Number(ct) * 1000, subject ?? "", body ?? "");
  });
  const bySha = new Map(deliveries.map((d) => [d.sha, d]));
  const cache = new Map<string, Delivery | null>();
  const deliveryOf = (sha: string): Delivery | null => {
    if (cache.has(sha)) return cache.get(sha)!;
    let full = sha;
    if (!bySha.has(sha)) {
      const p = spawnSync("git", ["-C", repo, "rev-list", "--first-parent", "--ancestry-path", `${sha}..${branch}`], { encoding: "utf8", maxBuffer: 1 << 28 });
      const first = p.status === 0 ? p.stdout.trim().split("\n").filter(Boolean).pop() : undefined;
      full = first ?? sha;
      if (!first) {
        const r = spawnSync("git", ["-C", repo, "rev-parse", "--verify", "-q", `${sha}^{commit}`], { encoding: "utf8" });
        full = r.status === 0 ? r.stdout.trim() : sha;
      }
    }
    const found = bySha.get(full) ?? null;
    cache.set(sha, found);
    return found;
  };
  const reverts: Revert[] = [];
  const trailers = git(repo, ["log", "--grep=^This reverts commit ", "--format=%H%x1f%B%x1e", branch]);
  for (const r of trailers.split("\x1e").filter((x) => x.trim())) {
    const [sha = "", body = ""] = r.trim().split("\x1f");
    for (const m of body.matchAll(/^This reverts commit ([0-9a-f]{7,40})/gim)) reverts.push({ sha, revertedSha: m[1]!.toLowerCase() });
  }
  return { deliveries, reverts, deliveryOf };
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const opt = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const until = opt("--until") ? Date.parse(opt("--until")!) : Date.now();
  const since = opt("--since") ? Date.parse(opt("--since")!) : until - 30 * 24 * HOUR_MS;
  if (Number.isNaN(since) || Number.isNaN(until)) { console.error("--since and --until take a date such as 2026-11-01"); process.exit(2); }
  const { deliveries, reverts, deliveryOf } = readHistory(opt("--repo") ?? ".");
  const holds = holdsOf(deliveries, reverts, deliveryOf, { since, until });
  console.log(argv.includes("--json") ? JSON.stringify({ merged: holds.merged.length, didNotHold: holds.didNotHold.length, reverted: holds.reverted.length, corrected: holds.corrected.length, late: holds.late.length, retries: holds.retries.length }) : report(holds));
}
