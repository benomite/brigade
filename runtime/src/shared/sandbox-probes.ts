// What the app and the runtime both read of Claude Code's sandbox on a Mac: the tool that mounts it, the oldest `claude` that
// reads the whole configuration, and how two versions compare. Node only, so the app imports it as it is.

// L'outil par lequel le bac à sable de Claude Code monte Seatbelt.
export const SEATBELT = "/usr/bin/sandbox-exec";

// La version de `claude` la plus ancienne qui lit toute la configuration du
// bac à sable : `network.strictAllowlist` (v2.1.219), sans quoi un cook
// joindrait les hôtes hors de la liste, et le bac à sable bâti des seuls
// réglages de `--settings` quand `--setting-sources` coupe les autres sources
// (v2.1.246) — c'est ainsi qu'un cook est lancé (`claude.ts`).
export const VERSION_MINIMALE = "2.1.246";

export const VERSION = /(\d+)\.(\d+)\.(\d+)/;

// Vrai si `version` est au moins `minimale` — deux « majeur.mineur.correctif ».
export function auMoins(version: string, minimale: string): boolean {
  const [a, b] = [version, minimale].map((texte) => (VERSION.exec(texte) ?? []).slice(1).map(Number));
  if (a?.length !== 3 || b?.length !== 3) return false;
  for (let rang = 0; rang < 3; rang++) if (a[rang] !== b[rang]) return (a[rang] ?? 0) > (b[rang] ?? 0);
  return true;
}
