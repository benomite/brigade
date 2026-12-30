import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";

export const STATION_ROOTS = ["runtime", "app"] as const;
export const ARCHIVE_OF_MAC = "brigade-station-mac.tar.gz";
export const ARCHIVE_OF_WINDOWS = "brigade-station-windows.zip";

const run = (command: string, args: string[], cwd?: string) => {
  const done = spawnSync(command, args, { encoding: "utf8", ...(cwd === undefined ? {} : { cwd }) });
  if (done.status !== 0) throw new Error(`${command} failed: ${(done.stderr || done.error?.message || "").trim()}`);
};

export const packMac = (installation: string, out: string): void => run("tar", ["-C", installation, "-czf", join(out, ARCHIVE_OF_MAC), ...STATION_ROOTS]);
export const packWindows = (installation: string, out: string): void => run("zip", ["-qr", join(out, ARCHIVE_OF_WINDOWS), ...STATION_ROOTS], installation);

if (import.meta.main) {
  const [installation, out] = process.argv.slice(2);
  if (installation === undefined || out === undefined) {
    console.error("usage: archives.ts <installation folder of the package> <output folder>");
    process.exit(2);
  }
  packMac(resolve(installation), resolve(out));
  packWindows(resolve(installation), resolve(out));
}
