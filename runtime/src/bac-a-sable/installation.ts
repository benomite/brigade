import { posix } from "node:path";

export const CACHES_DES_PAQUETS = [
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

export function droitsDInstallation(home: string): string[] {
  return CACHES_DES_PAQUETS.map((relatif) => posix.join(home, relatif));
}
