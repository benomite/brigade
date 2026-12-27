import { posix } from "node:path";

export const PACKAGE_CACHES = [
  ".npm",
  ".cache/pnpm",
  ".local/share/pnpm",
  ".local/state/pnpm",
  "Library/pnpm",
  "Library/Caches/pnpm",
  ".yarn",
  ".cache/yarn",
  "Library/Caches/Yarn",
  ".cache/ms-playwright",
  "Library/Caches/ms-playwright",
];

export function installRights(home: string): string[] {
  return PACKAGE_CACHES.map((relative) => posix.join(home, relative));
}
