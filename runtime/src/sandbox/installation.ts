// Ce qu'un cook du Mac écrit pour installer ses dépendances : le magasin et les
// caches des gestionnaires de paquets (pnpm, npm, yarn), ceux du compte, communs
// à tous les cooks. Son `node_modules` est dans son worktree, déjà ouvert en
// écriture. Sans eux, `pnpm install` meurt d'« Operation not permitted »
// (ERR_PNPM_PACKAGE_MANAGER_REMOVE_MODULES_DIR) et `node_modules` reste incomplet.
// Pur : rien n'est lu ni écrit. Les chemins sortent absolus, sous le compte.
import { posix } from "node:path";

// Le magasin et les caches des gestionnaires de paquets, relatifs à `~`.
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
  // Les navigateurs de Playwright, pour rejouer l'e2e d'un projet (#5541).
  ".cache/ms-playwright",
  "Library/Caches/ms-playwright",
];

// Les lieux du compte où l'installation écrit pour ce cook.
export function droitsDInstallation(home: string): string[] {
  return CACHES_DES_PAQUETS.map((relatif) => posix.join(home, relatif));
}
