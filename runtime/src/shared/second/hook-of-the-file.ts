// Le crochet `SessionStart` qui lit la file du projet pour le second (file.ts), tel que les réglages du lancement de
// l'onglet Second le déclarent (launch.ts, `--settings`) : `node file.ts <nom> <depot> <gh>`, à l'ouverture de la
// session, à sa reprise et après chaque compaction. Ce module ne lit rien : il est chargé par terminals.ts, que le
// lancement de l'app charge avant toute dépendance (catch-up.ts) — seul Node s'y importe.
import { sep } from "node:path";
import type { Hooks } from "./launch.ts";
export const EVENT = "SessionStart";
// Les trois façons dont une session commence : neuve, reprise, ou après une compaction.
export const MATCHER = "startup|resume|compact";
// Le délai de `claude` pour le crochet, en secondes : celui de la lecture, trente secondes, et de la marge.
const DELAY_OF_HOOK_S = 45;

// Le projet tel que la file se lit : son nom, et son dépôt GitHub quand le fichier des projets le donne — sinon
// celui de l'`origin` du dossier de la session ; `base`, sa branche d'intégration, quand il la donne.
export type Target = { nom: string; depot?: string; base?: string; tickets?: string };

// Citée pour le shell qui joue le crochet. Sous Windows, `claude` le joue par le `bash` de Git, qui lit `C:/…`.
export const cite1 = (word: string, separator: string) => `'${(separator === "\\" ? word.replaceAll("\\", "/") : word).replaceAll("'", `'\\''`)}'`;

// Le crochet `SessionStart` qui joue `words` (le premier, `node`) à l'ouverture, à la reprise et après chaque compaction.
export const sessionStartHook = (words: string[], separator: string | undefined, timeout: number): Hooks => ({ [EVENT]: [{ matcher: MATCHER, hooks: [{ type: "command", command: words.map((word) => cite1(word, separator ?? sep)).join(" "), timeout }] }] });

// Le crochet des réglages du second : `node <script> <nom> <depot> <gh>` — le script est celui de l'app (second/file.ts) ou de la station
// (runtime/src/second/station-file.ts) : le rôle et les crochets sont ici, ce qui lit la file dépend de ce qui porte le second.
export function hooksOfTheFile(options: { node: string; gh: string; cible: Target; script: string; separateur?: string }): Hooks {
  return sessionStartHook([options.node, options.script, options.cible.nom, options.cible.depot ?? "", options.gh], options.separateur, DELAY_OF_HOOK_S);
}
