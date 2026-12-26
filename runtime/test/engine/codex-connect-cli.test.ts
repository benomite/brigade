// The Codex sign-in step of the station (#5878): refuses what is not the station's account, and runs the sign-in with its folder.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { posixOnly } from "../support/plateforme.ts";
import { Sortie } from "../../src/connexion-max/appel.ts";
import { principal, type Machine } from "../../src/engine/codex/connect-cli.ts";

function jouer(args: string[], machine: Partial<Machine>, entree = "") {
  const dit: string[] = [], redit: string[] = [];
  const dossier = mkdtempSync(join(tmpdir(), "codex-cli-"));
  const lances: string[][] = [];
  const chowns: string[] = [];
  const complete: Machine = {
    compte: "brigade", dossier, root: () => false, utilisateur: () => "brigade",
    chown: async (compte, d) => (chowns.push(`${compte}:${d}`), lances.push(["chown"]), { code: 0, output: "" }),
    launch: () => async (_c, a, env, e) => {
      lances.push([...a, ...(e === undefined ? [] : [`<${e.trim()}>`])]);
      if (a[0] === "login" && a[1] !== "status") writeFileSync(join(env.CODEX_HOME as string, "auth.json"), "{}", { mode: 0o600 });
      return { code: 0, output: "" };
    },
    ...machine,
  };
  return principal({ args, env: {}, dire: (l) => dit.push(l), redire: (l) => redit.push(l) }, complete, async () => entree)
    .then(() => null, (e) => (e instanceof Sortie ? e.code : Promise.reject(e)))
    .then((code) => ({ code, dit, redit, lances, chowns, dossier }));
}

test("the step signs in under the station's account, with the key read on the input", { skip: posixOnly("the credential file is closed to others with POSIX permissions") }, async () => {
  const abonnement = await jouer([], {});
  assert.equal(abonnement.code, 0);
  assert.deepEqual(abonnement.lances.map((l) => l.join(" ")), ["login --device-auth", "login status"]);
  const cle = await jouer(["--with-api-key"], {}, "sk-test\n");
  assert.equal(cle.code, 0);
  assert.ok(cle.lances.some((l) => l.join(" ") === "login --with-api-key <sk-test>"));
});

test("the step refuses another account, an unknown argument, and a missing key", async () => {
  assert.equal((await jouer([], { utilisateur: () => "autre" })).code, 2);
  assert.equal((await jouer(["--x"], {})).code, 2);
  assert.equal((await jouer(["--with-api-key"], {}, "\n")).code, 2);
});

test("as root, the folder is given to the station's account before codex runs; not as the account itself", { skip: posixOnly("root, chown and runuser are POSIX") }, async () => {
  const root = await jouer([], { root: () => true, utilisateur: () => "root" });
  assert.equal(root.code, 0);
  assert.deepEqual(root.chowns, [`brigade:${root.dossier}`]);
  assert.equal(root.lances[0]?.[0], "chown");
  assert.equal(root.lances[1]?.[0], "login");
  const echec = await jouer([], { root: () => true, chown: async () => ({ code: 1, output: "chown: boom\n" }) });
  assert.equal(echec.code, 1);
  assert.ok(echec.redit[0]?.includes("boom"));
  assert.ok(!echec.lances.some((l) => l[0] === "login"));
  const compte = await jouer([], {});
  assert.deepEqual(compte.chowns, []);
});
