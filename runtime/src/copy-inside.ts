// Copies what a folder holds into another one, and writes nowhere else (#5078): a link is copied as it is, never followed,
// and whatever already has the name of an entry without being a folder for it, a link above all, is replaced.
import { chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";

export function copyInside(from: string, to: string, skipped: string[]): void {
  for (const name of readdirSync(from)) {
    // Whatever its case: some disks take `.GIT` for `.git`.
    if (skipped.includes(name.toLowerCase())) continue;
    const source = join(from, name), target = join(to, name);
    const entry = lstatSync(source), there = lstatSync(target, { throwIfNoEntry: false });
    if (entry.isDirectory()) {
      if (there !== undefined && !there.isDirectory()) rmSync(target);
      if (there === undefined || !there.isDirectory()) mkdirSync(target);
      copyInside(source, target, skipped);
      continue;
    }
    // A pipe or a socket is not work to keep.
    if (!entry.isFile() && !entry.isSymbolicLink()) continue;
    if (there !== undefined) rmSync(target, { recursive: true, force: true });
    if (entry.isSymbolicLink()) symlinkSync(readlinkSync(source), target);
    else {
      copyFileSync(source, target, constants.COPYFILE_EXCL);
      chmodSync(target, entry.mode & 0o777);
    }
  }
}
