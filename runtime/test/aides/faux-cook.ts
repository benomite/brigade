#!/usr/bin/env node
// Une doublure de `claude` qui se lance comme un exécutable, par son shebang,
// sur toutes les plateformes : sous macOS et Linux par le noyau, sous Windows
// par la station, qui la fait jouer par son node (`sans-invite.ts`). Aucun
// shell : rien d'elle ne suppose bash, et elle se joue telle quelle sous
// Windows — là où `faux-claude.sh` ne se joue pas encore.
//
// FAUX_COOK : son scénario. Un seul, « ecrit-brigade » : écrit
//   `.claude/brigade/gates.sh` puis le commite — si `claude` le lui permettait,
//   avec le mode et les `--settings` qu'il a reçus (`outil`, plus bas) ; sinon
//   il est refusé, ne commite rien et conclut sans livrable.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";

const dire = (objet: unknown) => process.stdout.write(`${JSON.stringify(objet)}\n`);
const git = (...args: string[]) => spawnSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true });

// Ce que `claude` (2.1.300) décide d'une écriture, d'après le mode et les
// `--settings` qu'il a reçus — les deux couches, telles qu'un vrai `claude`
// les a montrées (#2888).
type Reglages = {
  permissions?: { allow?: string[]; deny?: string[] };
  hooks?: { PermissionRequest?: Array<{ matcher: string; hooks: Array<{ command: string }> }> };
};
type Decision = { permis: boolean; refus: string | null };
const argument = (nom: string) => {
  const rang = process.argv.indexOf(nom);
  return rang === -1 ? undefined : process.argv[rang + 1];
};
const reglagesRecus = (): Reglages => JSON.parse(argument("--settings") ?? "{}") as Reglages;
// Les lieux d'une règle `Edit(//lieu)` ou `Edit(//lieu/**)` : `**` couvre ce
// qui est dessous, sans lui le seul chemin nommé.
const lieuxEdit = (regles: string[] = []) => regles.flatMap((regle) => {
  const m = /^Edit\(\/(\/.*?)(\/\*\*)?\)$/.exec(regle);
  return m === null ? [] : [{ lieu: m[1]!, dessous: m[2] !== undefined }];
});
const couvert = (regles: string[] | undefined, chemin: string) => lieuxEdit(regles).some(({ lieu, dessous }) => (dessous ? chemin.startsWith(`${lieu}/`) : chemin === lieu));
// Un fichier sensible pour les outils de `claude` : sous un `.git`, `.vscode`,
// `.idea`, `.husky`, ou un `.claude/` hors de `skills`, `agents`, `commands`,
// `worktrees`. Il le demande toujours, avant de lire les règles `allow`.
const SENSIBLES = [".git", ".vscode", ".idea", ".husky"];
const sensible = (chemin: string) => {
  const morceaux = chemin.toLowerCase().split("/");
  return morceaux.some((morceau, rang) => SENSIBLES.includes(morceau) || (morceau === ".claude" && !["skills", "agents", "commands", "worktrees"].includes(morceaux[rang + 1] ?? "")));
};

// Write et Edit, outils de `claude`, hors du bac à sable : une règle `deny`
// refuse ; un fichier sensible est demandé, quelles que soient les règles
// `allow` ; sinon une règle `Edit(...)` permet (elle vaut aussi pour Write) ;
// sinon il est demandé. Une demande : refusée en `dontAsk`, sans même un
// crochet ; hors `dontAsk`, posée aux crochets PermissionRequest des
// réglages — joués pour de bon —, refusée si aucun ne la permet (`-p`).
function outil(nom: "Write", fichier: string): Decision {
  const reglages = reglagesRecus();
  const chemin = posix.normalize(fichier);
  if (couvert(reglages.permissions?.deny, chemin)) return { permis: false, refus: `Permission to use ${nom} has been denied.` };
  if (!sensible(chemin) && couvert(reglages.permissions?.allow, chemin)) return { permis: true, refus: null };
  if (argument("--permission-mode") === "dontAsk") return { permis: false, refus: `Permission to use ${nom} has been denied because Claude Code is running in don't ask mode.` };
  for (const { matcher, hooks } of reglages.hooks?.PermissionRequest ?? []) {
    if (!new RegExp(`^(?:${matcher})$`).test(nom)) continue;
    for (const { command } of hooks) {
      const entree = JSON.stringify({ hook_event_name: "PermissionRequest", tool_name: nom, tool_input: { file_path: fichier }, cwd: process.cwd() });
      const sortie = spawnSync(command, { shell: true, input: entree, encoding: "utf8" }).stdout.trim();
      let reponse: { hookSpecificOutput?: { decision?: { behavior?: string } } } = {};
      try {
        reponse = JSON.parse(sortie || "{}") as typeof reponse;
      } catch {
        // Une réponse illisible ne permet rien.
      }
      if (reponse.hookSpecificOutput?.decision?.behavior === "allow") return { permis: true, refus: null };
    }
  }
  return { permis: false, refus: `Claude requested permissions to write to ${fichier}, but you haven't granted it yet.` };
}

// Filet : une suite de tests tuée en plein vol ne laisse pas d'arbre derrière
// elle — pas avant les deux minutes d'un test.
setTimeout(() => process.kill(process.pid, "SIGKILL"), 120_000).unref();

const scenario = process.env.FAUX_COOK ?? "";
dire({ type: "system", subtype: "init", cwd: process.cwd() });
if (scenario === "ecrit-brigade") {
  const fichier = join(process.cwd(), ".claude/brigade/gates.sh");
  const ecriture = outil("Write", fichier);
  let texte: string;
  if (ecriture.permis) {
    mkdirSync(dirname(fichier), { recursive: true });
    writeFileSync(fichier, "#!/bin/sh\n");
    for (const args of [["add", ".claude/brigade/gates.sh"], ["commit", "-q", "-m", "le script des gates"]]) {
      const fait = git("-c", "commit.gpgsign=false", ...args);
      if (fait.status !== 0) {
        console.error(`faux cook : git ${args[0]} — ${fait.stderr}`);
        process.exit(1);
      }
    }
    texte = "J'ai ajouté `.claude/brigade/gates.sh`.\n\n<livrable>\nJ'ai ajouté `.claude/brigade/gates.sh`, commité sur ma branche.\n</livrable>";
  } else {
    texte = ecriture.refus ?? "";
  }
  dire({ type: "assistant", message: { id: "msg_1", role: "assistant", usage: { input_tokens: 3, output_tokens: 7 }, content: [{ type: "text", text: texte }] } });
  dire({ type: "result", subtype: "success", is_error: false, num_turns: 1, result: texte });
} else {
  console.error(`faux cook : scénario inconnu « ${scenario} »`);
  process.exit(64);
}
