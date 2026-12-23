// The station's disk never fills without a word (#6145). Below 10% free, the kitchen opens one `parked:chef` issue for the
// whole station (the first project to see it; `disk-alert.json` beside the projects' states keeps the others from opening
// theirs), with what takes the space in the station's folders; from 15% free on, it closes it. A take that fails on a
// full disk (`station-disk.ts`) says it too, whatever the free space reads.
import { existsSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "./shared/sans-invite.ts";
import { attempt } from "./read-json.ts";
import { LABELS, type Issue } from "./kitchen/decide.ts";
import type { Gestures } from "./kitchen/github.ts";

export const DISK_TITLE = "The station's disk is nearly full: takes will fail";
export type DiskProbe = { space: () => { free: number; total: number }; biggest: () => Promise<string> };
const GB = 2 ** 30, gb = (bytes: number) => `${(bytes / GB).toFixed(1)} GB`;
const LISTED = 40, RETRY_MS = 60 * 60_000; // an issue body holds 65,536 characters: the biggest folders only (#6205)
const sizeOf = (line: string) => parseFloat(line) * 1024 ** ("BKMGTP".indexOf(/^[\d.]+(\w?)/.exec(line)?.[1] || "B"));
export const biggestOf = (listing: string) => listing.split("\n").filter(Boolean).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, LISTED).join("\n") + "\n";

// What the package bounds with `systemd-tmpfiles` (`paquet/tmpfiles/brigade-station.conf`, #6280): the alert says it, so what is
// listed below and not here is what still grows.
export const CLEANED = "Claude CLI logs of the agents (`~/.cache/claude-cli-nodejs`): removed after 2 days\nproof folders (`brigade-proof-*` in the station's `/tmp`): removed after 1 day\nthe station's `/tmp`: whatever was not used for 10 days is removed\nthe private `/tmp` of old station instances: removed at boot";
// The disk that holds `at`; the size of each folder of the station's folder and of its temporary one (`du` prints what it
// can read and fails on the rest: its output is kept).
export const stationDisk = (station: string, at: string): DiskProbe => ({
  space: () => { const { bavail, blocks, bsize } = statfsSync(at); return { free: bavail * bsize, total: blocks * bsize }; },
  biggest: () => promisify(execFile)("du", ["-xhd", "1", station, tmpdir(), join(homedir(), ".cache", "claude-cli-nodejs")], { timeout: 120_000 }).then(({ stdout }) => biggestOf(stdout), (error: { stdout?: string }) => biggestOf(error.stdout ?? "")),
});

type Act = Pick<Gestures, "open" | "close">;
type Log = (line: string) => void;
export function diskWatch(file: string, probe: DiskProbe, act: Act, log: Log) {
  // `full`: a take has just failed on the disk, whatever the free space reads.
  return async (issues: Issue[], full = false) => {
    const { free, total } = probe.space(), alerts = issues.filter((one) => one.title === DISK_TITLE), said = alerts.length > 0 || existsSync(file);
    if (!full && free >= total * 0.15) {
      rmSync(file, { force: true });
      for (const alert of alerts) await act.close(alert.number, `Closed by the kitchen: the station's disk has ${gb(free)} free again, of ${gb(total)}.`);
    } else if ((full || free < total * 0.1) && !said) {
      const refused = `${file}.refused`; // a refused alert waits an hour before the next try, not a minute (#6205)
      if (existsSync(refused) && Date.now() - statSync(refused).mtimeMs < RETRY_MS) return;
      const n = await act.open(DISK_TITLE, `The disk of this station has ${gb(free)} free of ${gb(total)}. Once it is full, every take fails (\`No space left on device\`): the kitchen then takes no ticket, counts no try and parks none, and waits for space.\n\nWhat takes the space in the station's folders:\n\n\`\`\`\n${await probe.biggest()}\`\`\`\n\nWhat the station cleans by itself, by age (a folder listed above that is not here still grows, and only a person frees it):\n\n${CLEANED.split("\n").map((line) => `- ${line}`).join("\n")}\n\nWhat is not listed lies outside the station's folders (other services, Docker volumes…). The kitchen already removes what it leaves behind: each agent's temporary root at its end, the worktrees of closed tickets. Free some space on this disk; the kitchen closes this issue itself once 15% of it is free.`, [LABELS.parkedChef]).catch((error: Error) => { attempt(() => writeFileSync(refused, ""), undefined); throw error; });
      rmSync(refused, { force: true });
      log(`#${n} opened: the station's disk has ${gb(free)} free`);
      attempt(() => writeFileSync(file, String(n)), undefined); // a disk too full for it: the open alert, read next turn, keeps it said
    }
  };
}
