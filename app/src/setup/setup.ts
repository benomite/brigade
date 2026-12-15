// La session qui prépare un dépôt pour Brigade : l'onglet Second l'ouvre (terminals.ts) avec ses
// instructions dans le prompt système, comme il donne `role.md` au second (second/launch.ts) — aucune commande du
// plugin n'est tapée ni montrée. Ce qu'elle écrit, elle le fait écrire par `init.sh`, à côté de ce module.
// Les instructions (`instructions.md`) nomment ce que la session lance par des marques — `@SCRIPT@` — que l'app remplace par leurs chemins sur ce poste : elle les pose, rendues, dans un dossier à elle
// (à côté du fichier des projets), avec le script et son catalogue de labels. Le script y est exécutable, quel que
// soit le mode que le paquet lui a laissé. Un fichier déjà tel quel n'est pas réécrit.
// Le texte des instructions ne passe pas par la ligne de commande : sous Windows, un `claude.cmd` ne reçoit aucun
// argument sur plusieurs lignes. Seul le premier message, d'une ligne, y passe.
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { servicesOf, usesGitLab } from "../projects/services.js";
export const OWN = import.meta.dirname;
export const INSTRUCTIONS = "instructions.md";
export const SCRIPT = "init.sh";
export const CATALOG_OF_LABELS = "labels.tsv";
export const FOLDER = "setup";

// Le premier message de la session, sur une ligne : il la met en route, les instructions disent le reste.
export const START_OF_SETUP = "Set this repository up for Brigade as your setup instructions say.";
// Ce que l'app écrit dans un second qui tourne déjà, sans Entrée : ses instructions n'étant pas dans son prompt
// système, il les lit dans le fichier.
export const setupInWords = (instructions: string): string => `Set this repository up for Brigade: read ${instructions} and follow it.`;

// What the script is told of a project that is not GitHub's on both services (projects/services.js): where its tickets live, where its code
// lives, and its tickets' project when they are not in its repository. A GitHub project says nothing, and its instructions are the ones
// every project had; another one gets instructions of its own, beside them, that name the script's three options.
export type ProjectOfSetup = { nom: string; tickets?: "gitlab"; code?: "gitlab"; ticketsDepot?: string };
export const optionsOfServices = (project: ProjectOfSetup | undefined): string => {
  const services = servicesOf({ ticketStore: project?.tickets, codeHost: project?.code });
  if (project === undefined || !usesGitLab(services)) return "";
  return ` --ticket-store ${services.ticketStore} --code-host ${services.codeHost}${project.ticketsDepot === undefined ? "" : ` --tickets-repository "${project.ticketsDepot}"`}`;
};

// Pose la préparation dans `folder`, sa marque remplacée par le chemin du script ; rend le chemin des instructions.
// `node` : le `node` de ce poste, qui joue la commande des gestes de la cuisine (gestures/gestures.ts) que la session et le script lancent.
// `project` : le projet préparé, quand il n'est pas à GitHub pour ses tickets et son code.
export function setTheSetup(folder: string, own = OWN, node = "node", gestures = join(own, "..", "gestures", "gestures.ts"), project?: ProjectOfSetup): string {
  // Les chemins en barres obliques : la session les passe à `bash` et `node`, Git Bash compris.
  const slashes = (path: string) => path.replaceAll("\\", "/");
  const script = join(folder, SCRIPT);
  write(script, readFileSync(join(own, SCRIPT), "utf8"));
  chmodSync(script, 0o755);
  write(join(folder, CATALOG_OF_LABELS), readFileSync(join(own, CATALOG_OF_LABELS), "utf8"));
  const services = optionsOfServices(project);
  const instructions = join(folder, services === "" || project === undefined ? INSTRUCTIONS : `instructions-${project.nom.replace(/[^A-Za-z0-9_.-]/g, "-")}.md`);
  write(
    instructions,
    readFileSync(join(own, INSTRUCTIONS), "utf8")
      .replaceAll("@SERVICES@", services)
      .replaceAll("@SCRIPT@", slashes(script))
      .replaceAll("@NODE@", slashes(node))
      .replaceAll("@GESTURES@", slashes(gestures)),
  );
  return instructions;
}

// Sans dossier donné (les essais) : un dossier temporaire, le même pour tout ce lancement de l'app.
let temporary: string | undefined;
export const setTheSetupInTemporary = (): string => setTheSetup((temporary ??= mkdtempSync(join(tmpdir(), "brigade-setup-"))));

function write(path: string, content: string): void {
  try {
    if (readFileSync(path, "utf8") === content) return;
  } catch {}
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
