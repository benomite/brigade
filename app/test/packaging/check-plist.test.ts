// La vérification du nom d'une Brigade.app construite : « Brigade » dans l'app, jamais « Electron » dans ses auxiliaires.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { defautsDeNom } from "../../packaging/verifier-plist.ts";
import { PACKAGES } from "../helpers/posix.ts";

const plist = (name: string, shows = name, executable = name, identifier = "com.github.benomite.brigade") =>
  `<dict><key>CFBundleName</key><string>${name}</string><key>CFBundleDisplayName</key><string>${shows}</string><key>CFBundleExecutable</key><string>${executable}</string><key>CFBundleIdentifier</key><string>${identifier}</string></dict>`;

function pkg(t: TestContext, app: string, auxiliaire: string): string {
  const root = mkdtempSync(join(tmpdir(), "brigade-verifier-plist-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const help = join(root, "Contents", "Frameworks", "Aide.app", "Contents");
  mkdirSync(help, { recursive: true });
  writeFileSync(join(root, "Contents", "Info.plist"), app);
  writeFileSync(join(help, "Info.plist"), auxiliaire);
  for (const [folder, xml] of [[join(root, "Contents"), app], [help, auxiliaire]] as const) {
    mkdirSync(join(folder, "MacOS"), { recursive: true });
    const executable = /<key>CFBundleExecutable<\/key><string>([^<]*)/.exec(xml)?.[1];
    if (executable !== undefined) writeFileSync(join(folder, "MacOS", executable), "");
  }
  return root;
}

test("un paquet nommé Brigade, auxiliaires compris, n'a aucun défaut", { skip: PACKAGES }, (t) => {
  assert.deepEqual(defautsDeNom(pkg(t, plist("Brigade"), plist("Brigade Helper"))), []);
});

test("le nom de l'app qui n'est pas Brigade est un défaut", { skip: PACKAGES }, (t) => {
  assert.equal(defautsDeNom(pkg(t, plist("Electron", "Brigade", "Brigade"), plist("Brigade Helper"))).length, 1);
  assert.equal(defautsDeNom(pkg(t, plist("Brigade", "Electron", "Brigade"), plist("Brigade Helper"))).length, 1);
});

test("un auxiliaire qui dit encore Electron est un défaut", { skip: PACKAGES }, (t) => {
  assert.equal(defautsDeNom(pkg(t, plist("Brigade"), plist("Electron Helper (GPU)", "Electron Helper (GPU)", "Brigade Helper"))).length, 2);
  assert.equal(defautsDeNom(pkg(t, plist("Brigade"), plist("Brigade Helper", "Brigade Helper", "Brigade Helper", "com.github.Electron.helper"))).length, 2);
});

test("un paquet illisible est un défaut, pas un succès", { skip: PACKAGES }, (t) => {
  const empty = mkdtempSync(join(tmpdir(), "brigade-verifier-plist-"));
  t.after(() => rmSync(empty, { recursive: true, force: true }));
  assert.ok(defautsDeNom(empty).length >= 2);
});

test("un exécutable d'auxiliaire qui dit encore Electron, ou qui n'est pas sous MacOS/, est un défaut", { skip: PACKAGES }, (t) => {
  const preFix = pkg(t, plist("Brigade"), plist("Brigade Helper", "Brigade Helper", "Electron Helper"));
  assert.equal(defautsDeNom(preFix).length, 1);
  const missing = pkg(t, plist("Brigade"), plist("Brigade Helper"));
  rmSync(join(missing, "Contents", "Frameworks", "Aide.app", "Contents", "MacOS", "Brigade Helper"));
  assert.equal(defautsDeNom(missing).length, 1);
});

const LAUNCHD = (label: string, program = "Brigade") => `<dict><key>Label</key><string>${label}</string><key>Program</key><string>${program}</string></dict>`;
const DECLARATION = (who: string) => `<key>SMAuthorizedClients</key><array><string>identifier "${who}"</string></array>`;

// Un agent launchd, un login item, une déclaration de fond, le `node` porté : chacun, posé dans un paquet par ailleurs bon.
const BACKGROUND: { name: string; add: (contents: string) => void; defaults: number }[] = [
  { name: "un agent launchd de Brigade", add: (c) => agent(c, "LaunchAgents", LAUNCHD("com.github.benomite.brigade.agent")), defaults: 0 },
  { name: "un agent launchd d'Electron", add: (c) => agent(c, "LaunchAgents", LAUNCHD("com.github.Electron.helper", "Electron Helper")), defaults: 2 },
  { name: "un login item dont l'étiquette n'est pas de Brigade", add: (c) => agent(c, "LoginItems", LAUNCHD("com.example.login")), defaults: 1 },
  { name: "un login item qui cite la Node.js Foundation", add: (c) => agent(c, "LoginItems", LAUNCHD("com.github.benomite.brigade.login", "Node.js Foundation")), defaults: 1 },
  { name: "une déclaration de fond d'Electron", add: (c) => writeFileSync(join(c, "Frameworks", "Aide.app", "Contents", "Info.plist"), plist("Brigade Helper").replace("</dict>", `${DECLARATION("com.github.Electron")}</dict>`)), defaults: 1 },
  { name: "un `node` porté qui garde son nom", add: (c) => (mkdirSync(join(c, "Resources", "bin"), { recursive: true }), writeFileSync(join(c, "Resources", "bin", "node"), "")), defaults: 1 },
  { name: "un `node` porté renommé", add: (c) => (mkdirSync(join(c, "Resources", "bin"), { recursive: true }), writeFileSync(join(c, "Resources", "bin", "brigade-node"), "")), defaults: 0 },
];
function agent(contents: string, kind: string, xml: string): void {
  mkdirSync(join(contents, "Library", kind), { recursive: true });
  writeFileSync(join(contents, "Library", kind, "agent.plist"), xml);
}

for (const { name, add, defaults } of BACKGROUND)
  test(`${name} : ${defaults} défaut(s)`, { skip: PACKAGES }, (t) => {
    const root = pkg(t, plist("Brigade"), plist("Brigade Helper"));
    add(join(root, "Contents"));
    assert.equal(defautsDeNom(root).length, defaults);
  });
