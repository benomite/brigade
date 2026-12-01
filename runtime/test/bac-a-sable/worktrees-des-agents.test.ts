// Les worktrees d'un agent sous la cloison (#4998). Les agents partagent le
// `.git/worktrees` du clone ; la cloison leur cache les dossiers des autres : leur
// `git worktree prune` croyait leurs entrées mortes et les retirait. Ils partagent aussi
// les objets : le `prune` de l'un ne garde ce qu'un autre a indexé que s'il lit son
// entrée, rendue en lecture seule (#5104). Vrais dépôts git, vrai `bwrap`, mêmes
// montages que ceux d'un cook.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { promisify } from "node:util";
import { configCloison, envelopper } from "../../src/cloison.ts";
import { endAgentWorktrees, viewOf, worktreesMounts } from "../../src/bac-a-sable/worktree-view.ts";
import { ENV_GIT, git, repertoireTemporaire } from "../outils.ts";

const BWRAP = "/usr/bin/bwrap";
const utilisable = process.platform === "linux" && existsSync(BWRAP) && spawnSync(BWRAP, ["--ro-bind", "/", "/", "true"]).status === 0;
const lancer = promisify(execFile);

// Un clone et deux worktrees de cuisine, `a` et `b`, sous un dossier que la cloison masque.
function cuisine(t: TestContext) {
  const racine = repertoireTemporaire(t);
  const etat = join(racine, "etats/brigade");
  const clone = join(etat, "depot");
  mkdirSync(clone, { recursive: true });
  mkdirSync(join(racine, "compte"));
  git(clone, "init", "-q", "--initial-branch=main");
  writeFileSync(join(clone, "LISEZMOI"), "le projet\n");
  git(clone, "add", ".");
  git(clone, "commit", "-q", "-m", "amorce");
  const [a, b] = ["a", "b"].map((nom) => join(etat, "worktrees", nom));
  git(clone, "worktree", "add", "-q", "--detach", a as string);
  git(clone, "worktree", "add", "-q", "--detach", b as string);
  const env = { BRIGADE_SANDBOX_BIN: BWRAP, BRIGADE_SANDBOX_HIDDEN: join(racine, "etats"), HOME: join(racine, "compte") };
  const lieux = { repertoireEtat: etat, clone };
  const cloison = configCloison(env, lieux);
  // Ce que `git` du runtime lit : les entrées du clone, avec leur contenu.
  const entrees = () => Object.fromEntries(readdirSync(join(clone, ".git/worktrees")).map((nom) => [nom, ["HEAD", "gitdir", "commondir"].map((f) => readFileSync(join(clone, ".git/worktrees", nom, f), "utf8"))]));
  // Un agent : le script de `sh` lancé dans la cloison d'un cook, sur son worktree.
  // `avant` : ce qui arrive entre le calcul des montages et le départ de `bwrap`.
  const agent = (cwd: string, script: string, avant = () => {}) => {
    const { commande, args } = envelopper(cloison, { commande: "sh", args: ["-c", script] }, { cwd, depot: "ecriture" });
    avant();
    return lancer(commande, args, { env: { ...ENV_GIT, HOME: env.HOME }, encoding: "utf8" });
  };
  const fin = (cwd: string) => endAgentWorktrees({ state: etat, clone, env }, cwd);
  return { racine, etat, clone, a: a as string, b: b as string, env, entrees, agent, fin };
}

// Sans `bwrap` : les montages seuls, sur toute machine sauf Windows, où cette cloison n'existe pas.
test("un lien laissé dans la vue à la place de l'entrée de l'agent est remplacé par un dossier, sa cible intacte (#5016, 3)", { skip: process.platform === "win32" && "the sandbox is bwrap, which exists only on Linux" }, (t) => {
  const racine = realpathSync(repertoireTemporaire(t)); // sur un Mac, le dossier temporaire est un lien
  const [clone, a, vue, ailleurs] = ["depot", "a", "vue", "ailleurs"].map((nom) => join(racine, nom)) as [string, string, string, string];
  for (const dossier of [clone, join(vue, "worktrees"), ailleurs]) mkdirSync(dossier, { recursive: true });
  writeFileSync(join(ailleurs, "garde"), "à un autre\n");
  git(clone, "init", "-q", "--initial-branch=main");
  git(clone, "commit", "-q", "--allow-empty", "-m", "amorce");
  git(clone, "worktree", "add", "-q", "--detach", a);
  symlinkSync(ailleurs, join(vue, "worktrees/a"));
  const montages = worktreesMounts(join(clone, ".git"), vue, a, "--bind");
  assert.ok(lstatSync(join(vue, "worktrees/a")).isDirectory());
  assert.deepEqual(readdirSync(ailleurs), ["garde"]);
  assert.deepEqual(montages.slice(-2), [join(clone, ".git/worktrees/a"), join(clone, ".git/worktrees/a")]);
});

test("ce qu'un lancement a laissé dans la vue part sans que ses liens soient suivis ; un dossier rempli reste (#5104, 3)", { skip: process.platform === "win32" && "the sandbox is bwrap, which exists only on Linux" }, (t) => {
  const racine = realpathSync(repertoireTemporaire(t)); // sur un Mac, le dossier temporaire est un lien
  const [clone, a, b, vue, ailleurs] = ["depot", "a", "b", "vue", "ailleurs"].map((nom) => join(racine, nom)) as [string, string, string, string, string];
  const worktrees = join(vue, "worktrees");
  for (const dossier of [clone, worktrees, ailleurs, join(worktrees, "parti"), join(worktrees, "cmp")]) mkdirSync(dossier, { recursive: true });
  writeFileSync(join(ailleurs, "garde"), "à un autre\n");
  git(clone, "init", "-q", "--initial-branch=main");
  git(clone, "commit", "-q", "--allow-empty", "-m", "amorce");
  git(clone, "worktree", "add", "-q", "--detach", a);
  git(clone, "worktree", "add", "-q", "--detach", b);
  // À la place de l'entrée d'un autre, un lien ; un lien et un fichier sans entrée ; la place vide d'une entrée partie ;
  // l'entrée d'un worktree de comparaison, encore à l'œuvre.
  symlinkSync(ailleurs, join(worktrees, "b"));
  symlinkSync(ailleurs, join(worktrees, "lien"));
  writeFileSync(join(worktrees, "fichier"), "laissé\n");
  writeFileSync(join(worktrees, "cmp/gitdir"), "/tmp/cmp/.git\n");
  const montages = worktreesMounts(join(clone, ".git"), vue, a, "--bind");
  assert.deepEqual(readdirSync(worktrees).sort(), ["a", "b", "cmp"]);
  assert.ok(lstatSync(join(worktrees, "b")).isDirectory());
  assert.deepEqual(readdirSync(ailleurs), ["garde"]);
  assert.deepEqual(montages.slice(-3), ["--ro-bind-try", join(clone, ".git/worktrees/b"), join(clone, ".git/worktrees/b")]);
});

describe("les worktrees d'un agent sous la cloison", { concurrency: 4, skip: !utilisable && "needs a usable bwrap on Linux" }, () => {
  test("la cause : avec le vrai `.git/worktrees` monté, le `prune` d'un agent retire l'entrée d'un autre, dont il ne voit pas le dossier", async (t) => {
    const { racine, etat, clone, a, b, entrees } = cuisine(t);
    assert.deepEqual(Object.keys(entrees()).sort(), ["a", "b"]);
    // Les montages d'avant : le dossier des worktrees masqué, le `.git` du clone et le worktree de l'agent rendus tels quels.
    const vieux = ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--bind", "/tmp", "/tmp", "--bind", join(racine, "compte"), join(racine, "compte"), "--tmpfs", join(racine, "etats"), "--bind", join(clone, ".git"), join(clone, ".git"), "--bind", a, a, "--chdir", a, "--"];
    await lancer(BWRAP, [...vieux, "git", "worktree", "prune"], { env: { ...ENV_GIT, HOME: join(racine, "compte") } });
    assert.deepEqual(Object.keys(entrees()), ["a"], `l'entrée de ${b} est partie : ${etat}`);
  });

  test("deux agents à la fois, `prune`, `add`, `repair`, `gc`, `remove` : aucune entrée de l'autre n'est retirée ni changée", async (t) => {
    const { etat, clone, a, b, entrees, agent, fin } = cuisine(t);
    const avant = entrees();
    const script = (moi: string, autre: string) =>
      `set -e; git worktree prune; git worktree add -q --detach /tmp/cmp-${moi} HEAD; git -C /tmp/cmp-${moi} status --short; git worktree repair; git gc -q --prune=now || true; git prune --expire=now; git reflog expire --expire=now --all || true; git worktree prune; git worktree list >/dev/null; git worktree remove --force ${autre} || true; git worktree lock --reason x /tmp/cmp-${moi}; git worktree unlock /tmp/cmp-${moi}; git worktree move /tmp/cmp-${moi} /tmp/cmp-${moi}-bis`;
    await Promise.all([agent(a, script(`a${process.pid}`, b)), agent(b, script(`b${process.pid}`, a))]);
    // Ce que les agents ont fait des leurs : chacun a posé son worktree de comparaison, et ne voit que le sien.
    for (const moi of [`a${process.pid}`, `b${process.pid}`]) assert.ok(existsSync(`/tmp/cmp-${moi}-bis/LISEZMOI`));
    assert.deepEqual(entrees(), avant);
    assert.equal(git(clone, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).length, 3);
    assert.ok(existsSync(join(a, "LISEZMOI")) && existsSync(join(b, "LISEZMOI")));
    // À la fin de l'agent, la cuisine retire ce qu'il a posé : le dossier, et l'entrée de sa vue.
    for (const [cwd, moi] of [[a, `a${process.pid}`], [b, `b${process.pid}`]] as const) {
      assert.deepEqual(fin(cwd), [`/tmp/cmp-${moi}-bis`]);
      assert.equal(existsSync(`/tmp/cmp-${moi}-bis`), false);
      // Restent son entrée et la place, vide, où se monte celle de l'autre.
      assert.deepEqual(readdirSync(join(viewOf(etat, cwd), "worktrees")).sort(), ["a", "b"]);
      assert.deepEqual(readdirSync(join(viewOf(etat, cwd), "worktrees", cwd.endsWith("/a") ? "b" : "a")), []);
    }
    assert.deepEqual(entrees(), avant);
  });

  test("un agent qui réécrit son `.git` vers l'entrée d'un autre ne reçoit pas cette entrée", async (t) => {
    const { clone, a, entrees, agent } = cuisine(t);
    const avant = entrees();
    writeFileSync(join(a, ".git"), `gitdir: ${join(clone, ".git/worktrees/b")}\n`);
    await agent(a, `echo cassé > ${join(clone, ".git/worktrees/b/HEAD")} || true; rm -rf ${join(clone, ".git/worktrees/b")} || true; git worktree prune || true`);
    assert.deepEqual(entrees(), avant);
  });

  test("la cuisine ne retire pas, à la fin d'un agent, un worktree que le clone connaît", (t) => {
    const { racine, clone, etat, a, fin } = cuisine(t);
    // Un worktree du clone, sous le dossier temporaire, et une entrée de la vue de `a` qui prétend y mener.
    const b = join(racine, "c");
    git(clone, "worktree", "add", "-q", "--detach", b);
    const entree = join(viewOf(etat, a), "worktrees/c");
    mkdirSync(entree, { recursive: true });
    writeFileSync(join(entree, "gitdir"), `${join(b, ".git")}\n`);
    assert.deepEqual(fin(a), []);
    assert.ok(existsSync(join(b, "LISEZMOI")));
    // La place reste, vide : un autre lancement sur ce worktree y tient peut-être le montage de la vraie (#5104).
    assert.deepEqual(readdirSync(entree), []);
  });

  test("ce qu'un agent a indexé sans le commiter survit à tous les rangements de l'autre, dont l'entrée ne change pas (#5104, 1 et 2)", async (t) => {
    const { clone, a, b, entrees, agent } = cuisine(t);
    // Chacun indexe un fichier neuf, que rien ne commite encore : seul son index le tient.
    const indexer = async (cwd: string, nom: string) => (await agent(cwd, `echo ${nom} > ${nom}; git add ${nom}; git rev-parse :${nom}`)).stdout.trim();
    const indexes = [await indexer(a, "neuf-a"), await indexer(b, "neuf-b")];
    const journal = () => readFileSync(join(clone, ".git/worktrees/b/logs/HEAD"), "utf8");
    const avant = { entrees: entrees(), journal: journal() };
    // Expirer le journal de l'autre changerait son entrée : `reflog expire --all`, et donc `gc`, s'arrêtent dessus, sans
    // rien retirer. `b` range en même temps, sans toucher aux journaux : le sien n'a alors à changer pour personne.
    const ranger = (autre: string, journaux: string) =>
      `git worktree prune; git prune --expire=now; git repack -a -d -q; ${journaux} git worktree prune; echo cassé > ${join(clone, ".git/worktrees", autre, "HEAD")}; rm -rf ${join(clone, ".git/worktrees", autre)}; true`;
    await Promise.all([agent(a, ranger("b", "git gc -q --prune=now; git reflog expire --expire=now --all; git prune --expire=now;")), agent(b, ranger("a", ""))]);
    for (const blob of indexes) assert.equal(git(clone, "cat-file", "-t", blob), "blob");
    assert.deepEqual(entrees(), avant.entrees);
    assert.equal(journal(), avant.journal);
    // Et chacun commite ce qu'il avait indexé.
    for (const [cwd, nom] of [[a, "neuf-a"], [b, "neuf-b"]] as const) await agent(cwd, `git commit -q -m indexé && git cat-file -e HEAD:${nom}`);
  });

  test("une entrée partie avant le départ de `bwrap`, la sienne comme celle d'un autre, n'empêche pas l'agent de partir (#5104, 3)", async (t) => {
    const { clone, a, agent } = cuisine(t);
    const parties = () => ["a", "b"].forEach((nom) => rmSync(join(clone, ".git/worktrees", nom), { recursive: true }));
    assert.equal((await agent(a, "echo parti", parties)).stdout, "parti\n");
  });

  test("une entrée qui n'est pas un simple dossier n'est pas montée, et l'agent part (#5104, 3)", async (t) => {
    const { racine, clone, a, agent } = cuisine(t);
    const worktrees = join(clone, ".git/worktrees");
    // Un lien à la place de l'entrée d'un autre, un fichier à la place d'une troisième, et à la place de la sienne un lien
    // vers elle, déplacée : monté, il lui donnerait l'écriture ailleurs.
    const ailleurs = join(racine, "ailleurs");
    mkdirSync(ailleurs);
    writeFileSync(join(ailleurs, "secret"), "à personne\n");
    rmSync(join(worktrees, "b"), { recursive: true });
    symlinkSync(ailleurs, join(worktrees, "b"));
    writeFileSync(join(worktrees, "c"), "pas une entrée\n");
    renameSync(join(worktrees, "a"), join(racine, "sienne"));
    symlinkSync(join(racine, "sienne"), join(worktrees, "a"));
    const { stdout } = await agent(a, `cat ${join(worktrees, "b/secret")} 2>/dev/null; echo pirate > ${join(worktrees, "a/pirate")} 2>/dev/null; echo parti`);
    assert.equal(stdout, "parti\n");
    assert.deepEqual(readdirSync(ailleurs), ["secret"]);
    assert.equal(existsSync(join(racine, "sienne/pirate")), false);
  });
});
