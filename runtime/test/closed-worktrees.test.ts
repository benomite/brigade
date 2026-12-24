// Un worktree ne survit pas à la fermeture de son ticket, par quelque voie qu'elle soit (#4658).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ticketOfWorktree, worktreeSweeper } from "../src/worktree-sweep.ts";
import { repertoireTemporaire } from "./outils.ts";

test("le ticket d'un worktree se lit de son nom, une PR externe n'en a pas (#4658)", () => {
  assert.equal(ticketOfWorktree("4658-github"), 4658);
  assert.equal(ticketOfWorktree("gates-12-github"), 12);
  assert.equal(ticketOfWorktree("attente-longue-7-github"), 7);
  assert.equal(ticketOfWorktree("review-pr-9-github"), null);
  assert.equal(ticketOfWorktree("gates-pr-9-github"), null);
  assert.equal(ticketOfWorktree("essais"), null);
  // Les fichiers posés à côté d'un dossier de ticket sont à lui (#6145).
  assert.equal(ticketOfWorktree("12-github.tools.json"), 12);
  assert.equal(ticketOfWorktree("12-github.ci"), 12);
  assert.equal(ticketOfWorktree("review-12-github.commit"), 12);
  assert.equal(ticketOfWorktree("review-pr-9-github.commit"), null);
  assert.equal(ticketOfWorktree("12-github.broken"), null);
});

// Le balayage d'un tour : `fermes` sont lus fermés, 4 est illisible, `ouverts` est la liste ouverte du tour.
async function balayer(dossier: string, fermes: Set<number>, ouverts: Set<number>) {
  const dits: string[] = [], git: string[][] = [];
  const act = { state: async (ticket: number) => { if (ticket === 4) throw new Error("GitHub illisible"); return fermes.has(ticket) ? ("closed" as const) : ("open" as const); } };
  await worktreeSweeper({ act, git: async (_cwd, args) => (git.push(args), ""), clone: "/clone", worktrees: dossier, runs: join(dossier, "..", "runs"), now: () => 0, log: (m) => dits.push(m) })(ouverts);
  return { dits, git };
}

test("worktrees/ ne garde que les worktrees des tickets ouverts, ni les fichiers posés à côté de ceux des fermés (#4658, #6145)", async (t) => {
  const dossier = join(repertoireTemporaire(t), "worktrees");
  const noms = ["1-github", "2-github", "3-github", "4-github", "gates-2-github", "base-2-github", "review-pr-2-github", "essais"];
  for (const nom of noms) mkdirSync(join(dossier, nom, "node_modules"), { recursive: true });
  writeFileSync(join(dossier, "2-github.tools.json"), "{}");
  mkdirSync(join(dossier, "2-github.ci"));
  // 1 ouvert, 3 dans la liste ouverte du tour, 4 illisible, une PR externe et `essais` ne sont pas à lui.
  const { dits, git } = await balayer(dossier, new Set([2, 3]), new Set([3]));
  assert.deepEqual(readdirSync(dossier).sort(), ["1-github", "3-github", "4-github", "essais", "review-pr-2-github"]);
  const retires = dits.filter((m) => m.endsWith(" removed: its ticket is closed")).map((m) => m.slice("worktree ".length, -" removed: its ticket is closed".length));
  assert.deepEqual(retires.sort(), ["2-github", "2-github.ci", "2-github.tools.json", "base-2-github", "gates-2-github"].map((nom) => join(dossier, nom)));
  assert.deepEqual(dits.filter((m) => m.includes("could not be removed")), ["worktree 4-github could not be removed — Error: GitHub illisible"]);
  assert.deepEqual(git, [["worktree", "prune"]], "the clone forgets the worktrees removed");
});

test("un dossier de worktrees absent n'est pas une erreur (#4658)", async (t) => {
  const { dits, git } = await balayer(join(repertoireTemporaire(t), "absent"), new Set([1]), new Set());
  assert.deepEqual([dits, git], [[], []], "nothing removed, nothing pruned");
  assert.ok(!existsSync(join(repertoireTemporaire(t), "absent")));
});

test("l'unité de la station a son /tmp, qui survit à chaque mise à jour qui la redémarre (#4658, #6132)", () => {
  const unite = readFileSync(new URL("../paquet/systemd/brigade-station.service", import.meta.url), "utf8");
  // Les agents survivent à la relance (KillMode=process) et gardent la racine de leur Claude Code dans ce /tmp : celui de
  // PrivateTmp=yes, systemd le vide à l'arrêt de l'unité, et Claude Code refuse alors chacune de leurs commandes (« task output
  // swap refused »). Le /tmp de la station est un répertoire que systemd garde (CacheDirectory), monté sur /tmp (BindPaths).
  assert.doesNotMatch(unite, /^PrivateTmp=/m, "PrivateTmp empties /tmp under the agents that outlive a restart: bind a CacheDirectory on /tmp instead");
  assert.match(unite, /^KillMode=process$/m);
  assert.match(unite, /^CacheDirectory=brigade-tmp$/m);
  assert.match(unite, /^CacheDirectoryMode=0700$/m);
  assert.match(unite, /^BindPaths=\/var\/cache\/brigade-tmp:\/tmp$/m);
  // Plus vidé à chaque relance, il l'est par âge, comme le /tmp d'une machine.
  const menage = readFileSync(new URL("../paquet/tmpfiles/brigade-station.conf", import.meta.url), "utf8");
  assert.match(menage, /^e \/var\/cache\/brigade-tmp - - - \d+d$/m);
  // Le /tmp privé que chaque instance d'avant a laissé, un par relance, s'en va au démarrage de la machine (#6145).
  assert.match(menage, /^R! \/tmp\/systemd-private-\*-brigade-station\.service-\*$/m);
  // Les journaux de Claude CLI et les dossiers de preuve sont bornés sans réglage fait à la main (#6280).
  assert.match(menage, /^e \/home\/brigade\/\.cache\/claude-cli-nodejs - - - [12]d$/m);
  // La règle vise le chemin où proof-run.ts crée ces dossiers (à côté du dossier dessiné), pas le /tmp de la station.
  const regle = /^e (\S*brigade-proof-\*) - - - 1d$/m.exec(menage)?.[1] ?? "";
  const motif = new RegExp(`^${regle.replace(/[.]/g, "\\.").replace(/\*/g, "[^/]*")}$`);
  assert.match("/var/lib/brigade/brigade/.brigade-worktrees/brigade/brigade-proof-Ab12Cd", motif);
  const postinst = readFileSync(new URL("../paquet/debian/postinst", import.meta.url), "utf8");
  assert.match(postinst, /systemctl restart "\$unite"/);
});
