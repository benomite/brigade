// Un worktree ne survit pas à la fermeture de son ticket, par quelque voie qu'elle soit (#4658).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { removeWorktreesOfClosedTickets, ticketOfWorktree } from "../src/station/closed-worktrees.ts";
import { repertoireTemporaire } from "./outils.ts";

test("le ticket d'un worktree se lit de son nom, une PR externe n'en a pas (#4658)", () => {
  assert.equal(ticketOfWorktree("4658-github"), 4658);
  assert.equal(ticketOfWorktree("gates-12-github"), 12);
  assert.equal(ticketOfWorktree("attente-longue-7-github"), 7);
  assert.equal(ticketOfWorktree("review-pr-9-github"), null);
  assert.equal(ticketOfWorktree("gates-pr-9-github"), null);
  assert.equal(ticketOfWorktree("essais"), null);
});

test("worktrees/ ne garde que les worktrees des tickets ouverts (#4658)", async (t) => {
  const dossier = join(repertoireTemporaire(t), "worktrees");
  const noms = ["1-github", "2-github", "3-github", "4-github", "gates-2-github", "review-pr-2-github", "essais"];
  for (const nom of noms) mkdirSync(join(dossier, nom, "node_modules"), { recursive: true });
  const fermes = new Set([2, 3, 4]);
  const dits: string[] = [];
  const faits = await removeWorktreesOfClosedTickets({
    dossier,
    ferme: async (ticket) => {
      if (ticket === 4) throw new Error("GitHub illisible");
      return fermes.has(ticket);
    },
    enCuisine: (ticket) => ticket === 3,
    avertir: (m) => dits.push(m),
  });
  // 1 ouvert, 3 en cuisine, 4 illisible, une PR externe et `essais` ne sont pas à lui.
  assert.deepEqual(readdirSync(dossier).sort(), ["1-github", "3-github", "4-github", "essais", "review-pr-2-github"]);
  assert.deepEqual(faits.map((c) => c.slice(dossier.length + 1)).sort(), ["2-github", "gates-2-github"]);
  assert.equal(dits.length, 1);
  assert.match(dits[0] ?? "", /4-github/);
});

test("un dossier de worktrees absent n'est pas une erreur (#4658)", async (t) => {
  const faits = await removeWorktreesOfClosedTickets({ dossier: join(repertoireTemporaire(t), "absent"), ferme: async () => true, enCuisine: () => false });
  assert.deepEqual(faits, []);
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
  const postinst = readFileSync(new URL("../paquet/debian/postinst", import.meta.url), "utf8");
  assert.match(postinst, /systemctl restart "\$unite"/);
});
