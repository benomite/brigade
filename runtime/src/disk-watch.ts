// The station's disk never fills without a word (#6145). Below 10% free, the kitchen opens one `parked:chef` issue for the
// whole station (the first project to see it; `disk-alert.json` beside the projects' states keeps the others from opening
// theirs), with what takes the space in the station's folders; from 15% free on, it closes it. A take that fails on a
// full disk counts no try and parks nothing: the alert is said, and the ticket waits for space (`taken` with no cook is requeued).
import { existsSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { execFile } from "./shared/sans-invite.ts";
import { attempt } from "./read-json.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export const DISK_TITLE = "The station's disk is nearly full: takes will fail";
export type DiskProbe = { space: () => { free: number; total: number }; biggest: () => Promise<string> };
const GB = 2 ** 30, gb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;

// The disk that holds `at`; the size of each folder of the station's folder and of its temporary one (`du` prints what it
// can read and fails on the rest: its output is kept).
export const stationDisk = (station: string, at: string): DiskProbe => ({
  space: () => { const { bavail, blocks, bsize } = statfsSync(at); return { free: bavail * bsize, total: blocks * bsize }; },
  biggest: () => promisify(execFile)("du", ["-xhd", "1", station, tmpdir()], { timeout: 120_000 }).then(({ stdout }) => stdout, (error: { stdout?: string }) => error.stdout ?? ""),
});

type Act = Pick<Gestures, "open" | "close">;
type Log = (line: string) => void;
export function diskWatch(file: string, probe: DiskProbe, act: Act, log: Log) {
  // `full`: a take has just failed on the disk, whatever the free space reads.
  const watch = async (issues: Issue[], full = false) => {
    const { free, total } = probe.space(), alerts = issues.filter((one) => one.title === DISK_TITLE);
    if (!full && free >= total * 0.15) {
      rmSync(file, { force: true });
      for (const alert of alerts) await act.close(alert.number, `Closed by the kitchen: the station's disk has ${gb(free)} free again, of ${gb(total)}.`);
    } else if ((full || free < total * 0.1) && alerts.length === 0 && !existsSync(file)) {
      const n = await act.open(DISK_TITLE, `The disk of this station has ${gb(free)} free of ${gb(total)}. Once it is full, every take fails (\`No space left on device\`): the kitchen then takes no ticket, counts no try and parks none, and waits for space.\n\nWhat takes the space in the station's folders:\n\n\`\`\`\n${await probe.biggest()}\`\`\`\n\nWhat is not listed lies outside the station's folders (other services, Docker volumes…). The kitchen already removes what it leaves behind: each agent's temporary root at its end, the worktrees of closed tickets. Free some space on this disk; the kitchen closes this issue itself once 15% of it is free.`, [LABELS.parkedChef]);
      log(`#${n} opened: the station's disk has ${gb(free)} free`);
      attempt(() => writeFileSync(file, String(n)), undefined); // a disk too full for it: the open alert, read next turn, keeps it said
    }
  };
  return {
    watch,
    // A take that threw: true when the disk is the cause (the error says so, or under 1% and 1 GB are left: git's "couldn't
    // write" names no cause), once the alert is said.
    async takeFailed(issue: Issue, issues: Issue[], error: Error) {
      const { free, total } = probe.space(), says = /ENOSPC|no space left on device/i.test(error.message);
      if (!says && free >= Math.min(GB, total / 100)) return false;
      log(`#${issue.number} not taken, no try counted: the disk is full`);
      await watch(issues, true);
      return true;
    },
  };
}
