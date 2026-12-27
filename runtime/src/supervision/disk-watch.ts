import { existsSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { promisify } from "node:util";
import { execFile, attempt, readState, writeState, LABELS } from "../shared/index.ts";
import type { Issue, Gestures } from "../kitchen/index.ts";

export const DISK_TITLE = "The station's disk is nearly full: takes will fail";
export type DiskProbe = { space: () => { free: number; total: number }; biggest: () => Promise<string> };
const gb = (bytes: number) => `${(bytes / 2 ** 30).toFixed(1)} GB`;
const LISTED = 40, RETRY_MS = 60 * 60_000;
const sizeOf = (line: string) => parseFloat(line) * 1024 ** ("BKMGTP".indexOf(/^[\d.]+(\w?)/.exec(line)?.[1] || "B"));
export const biggestOf = (listing: string) => listing.split("\n").filter(Boolean).sort((a, b) => sizeOf(b) - sizeOf(a)).slice(0, LISTED).join("\n") + "\n";

export const stationDisk = (station: string, at: string): DiskProbe => ({
  space: () => { const { bavail, blocks, bsize } = statfsSync(at); return { free: bavail * bsize, total: blocks * bsize }; },
  biggest: () => promisify(execFile)("du", ["-xhd", "1", station, tmpdir(), `${homedir()}/.cache/claude-cli-nodejs`], { timeout: 120_000 }).catch((error) => error).then(({ stdout }) => biggestOf(stdout ?? "")),
});

type Act = Pick<Gestures, "open" | "close">;
type Log = (line: string) => void;
export function diskWatch(file: string, probe: DiskProbe, act: Act, log: Log) {
  return async (issues: Issue[], full = false) => {
    const { free, total } = probe.space(), alerts = issues.filter((one) => one.title === DISK_TITLE), said = alerts.length > 0 || readState(file, null, log) !== null;
    if (!full && free >= total * 0.15) {
      rmSync(file, { force: true });
      for (const alert of alerts) await act.close(alert.number, `Closed by the kitchen: the station's disk has ${gb(free)} free again, of ${gb(total)}.`);
    } else if ((full || free < total * 0.1) && !said) {
      const refused = `${file}.refused`;
      if (existsSync(refused) && Date.now() - statSync(refused).mtimeMs < RETRY_MS) return;
      const n = await act.open(DISK_TITLE, `The disk of this station has ${gb(free)} free of ${gb(total)}. Once it is full, every take fails (\`No space left on device\`): the kitchen then takes no ticket, counts no try and parks none, and waits for space.\n\nWhat takes the space in the station's folders:\n\n\`\`\`\n${await probe.biggest()}\`\`\`\n\nWhat the station cleans by itself, by age (a folder listed above that is not here still grows, and only a person frees it):\n\n- Claude CLI logs of the agents (\`~/.cache/claude-cli-nodejs\`): removed after 2 days\n- proof folders (\`brigade-proof-*\` beside the folders drawn, in \`.brigade-worktrees/<project>/\`): removed after 1 day\n- the station's \`/tmp\`: whatever was not used for 10 days is removed\n- the private \`/tmp\` of old station instances: removed at boot\n\nWhat is not listed lies outside the station's folders (other services, Docker volumes…). The kitchen already removes what it leaves behind: each agent's temporary root at its end, the worktrees of closed tickets. Free some space on this disk; the kitchen closes this issue itself once 15% of it is free.`, [LABELS.parkedChef]).catch((error: Error) => { attempt(() => writeFileSync(refused, ""), undefined); throw error; });
      rmSync(refused, { force: true });
      log(`#${n} opened: the station's disk has ${gb(free)} free`);
      attempt(() => writeState(file, n), undefined);
    }
  };
}
