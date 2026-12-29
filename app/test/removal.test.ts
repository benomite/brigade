import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import type { Project } from "../src/config.ts";
import { DOC, REMOVE, holdRemovals, type WhereServed } from "../src/removal.ts";
import { followConfiguration } from "../src/tracking.ts";
import { servedHere, stopServingHere } from "../src/serve-here.ts";
import { readProjects } from "../../runtime/src/shared/projects.ts";

function trial(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "brigade-app-retrait-"));
  for (const folder of ["calculus", "parade"]) mkdirSync(join(root, folder));
  const path = join(root, "app.json");
  const calculus: Project = { nom: "calculus", dossier: join(root, "calculus") };
  const parade: Project = { nom: "parade", dossier: join(root, "parade") };
  writeFileSync(path, JSON.stringify({ projets: [calculus, parade] }));
  const gone: string[] = [];
  const tracking = followConfiguration({ chemin: path, surChangement: (_, quittes) => void gone.push(...quittes) });
  const removals = holdRemovals({ chemin: path, retirer: tracking.retirer });
  t.after(() => {
    tracking.fermer();
    rmSync(root, { recursive: true, force: true });
  });
  const declares = () => (JSON.parse(readFileSync(path, "utf8")) as { projets: { nom: string }[] }).projets.map(({ nom: name }) => name);
  return { chemin: path, suivi: tracking, retraits: removals, calculus, parade, partis: gone, declares };
}

const SERVED_NOWHERE: WhereServed = { elsewhere: [], stationsRead: true };

describe("le geste de retrait d'un projet", () => {
  test("un seul geste est proposé, et son libellé dit ce qu'il touche — et ce qu'il laisse en place", (t) => {
    const { retraits: removals, calculus, chemin: path } = trial(t);

    const { retirer: remove, projet: project, titre: title } = removals.etat(calculus, SERVED_NOWHERE);

    assert.equal(project, "calculus");
    assert.equal(title, "Remove this project from the app");
    assert.equal(remove.libelle, "Remove from the app");
    assert.equal(remove.libelle, REMOVE);
    assert.ok(remove.lignes.some((line) => line.includes(path)));
    assert.ok(remove.lignes[0]?.endsWith(`out of ${path}.`));
    assert.doesNotMatch(remove.lignes.join("\n"), /uninstall|\/brigade:/);
    assert.match(remove.lignes.join("\n"), /a brigade plugin you installed yourself stays/);
  });
});

describe("retirer de l'app", () => {
  test("le projet quitte le fichier et la barre, et l'avis dit qu'aucune station ne le sert", (t) => {
    const { retraits: removals, calculus, suivi: tracking, partis: gone, declares } = trial(t);

    const rendered = removals.retirerDeLApp(calculus, SERVED_NOWHERE);

    assert.deepEqual(declares(), ["parade"]);
    assert.deepEqual(tracking.configuration().projets.map(({ nom: name }) => name), ["parade"]);
    assert.deepEqual(gone, ["calculus"]);
    assert.ok("avis" in rendered);
    assert.equal(rendered.avis.titre, "“calculus” is removed from the app.");
    assert.deepEqual(rendered.avis.lignes, ["No station serves it: nothing cooks it any more."]);
  });

  test("un autre projet se retire de même, et les autres restent", (t) => {
    const { retraits: removals, parade, declares } = trial(t);

    const rendered = removals.retirerDeLApp(parade, SERVED_NOWHERE);

    assert.ok("avis" in rendered);
    assert.deepEqual(declares(), ["calculus"]);
  });

  test("un fichier que l'app n'a pas pu relire n'est pas réécrit : le projet n'est pas retiré, et la raison est dite", (t) => {
    const { retraits: removals, calculus, chemin: path, suivi: tracking } = trial(t);
    writeFileSync(path, '{ "projets": [');

    const rendered = removals.retirerDeLApp(calculus, { here: { projectsFile: "/station/kitchen/projects", kitchenName: "calculus", clone: "/station/calculus/depot", state: "/station/kitchen/calculus" }, elsewhere: [], stationsRead: true }, () => assert.fail("a project still in the app is not stopped on its station"));

    assert.ok("refus" in rendered);
    assert.match(rendered.refus, /^Not removed — the app does not write to a file it could not re-read — unreadable JSON: /);
    assert.equal(readFileSync(path, "utf8"), '{ "projets": [');
    assert.deepEqual(tracking.configuration().projets.map(({ nom: name }) => name), ["calculus", "parade"]);
  });
});

function stationServing(t: TestContext, root: string) {
  const dir = join(root, "station");
  mkdirSync(join(dir, "kitchen", "calculus"), { recursive: true });
  mkdirSync(join(dir, "calculus", "depot"), { recursive: true });
  writeFileSync(join(dir, "kitchen", "calculus", "state.json"), "{}");
  writeFileSync(join(dir, "calculus", "depot", "README.md"), "calculus");
  writeFileSync(join(dir, "kitchen", "projects"), "# my projects\ncalculus benomite/Calculus main\nparade benomite/parade develop PLACES=2\n");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const here = servedHere(dir, "benomite/calculus") ?? assert.fail("this computer's station does not serve calculus");
  return { dir, where: { here, elsewhere: [], stationsRead: true } satisfies WhereServed, stop: () => stopServingHere(dir, "benomite/calculus") };
}
const NEVER_STILL_INSTALLED = (lines: readonly string[]) => assert.doesNotMatch(lines.join("\n"), /still installed/);

describe("removing a project this computer's station serves", () => {
  test("the gesture asks whether to stop serving it here too", (t) => {
    const { retraits: removals, calculus, chemin: path } = trial(t);
    const { where } = stationServing(t, join(path, ".."));

    const pose = removals.etat(calculus, where);

    assert.equal(pose.stopHere, "Yes, remove “calculus” and stop serving it here");
    assert.equal(pose.appOnly, "Yes, remove “calculus” from the app only");
    assert.match(pose.retirer.lignes.join("\n"), /This computer's station serves it: you are asked whether to stop serving it here too\./);
  });

  test("on yes, its line leaves the station's projects file, the kitchen no longer reads it, and its clone, state and other lines stay", (t) => {
    const { retraits: removals, calculus, chemin: path } = trial(t);
    const { dir, where, stop } = stationServing(t, join(path, ".."));

    const rendered = removals.retirerDeLApp(calculus, where, stop);

    const projects = readFileSync(join(dir, "kitchen", "projects"), "utf8");
    assert.equal(projects, "# my projects\nparade benomite/parade develop PLACES=2\n");
    assert.deepEqual(readProjects(projects, dir).map(({ name }) => name), ["parade"]);
    assert.ok(existsSync(join(dir, "calculus", "depot", "README.md")));
    assert.ok(existsSync(join(dir, "kitchen", "calculus", "state.json")));
    assert.ok("avis" in rendered);
    assert.deepEqual(rendered.avis.lignes, [`This computer's station no longer serves it: no cook starts again for it. Its clone (${join(dir, "calculus", "depot")}), its state (${join(dir, "kitchen", "calculus")}) and the station's log are kept.`]);
  });

  test("removed from the app only, it stays served here, and the notice gives the file and the line to delete", (t) => {
    const { retraits: removals, calculus, chemin: path } = trial(t);
    const { dir, where } = stationServing(t, join(path, ".."));

    const rendered = removals.retirerDeLApp(calculus, where);

    assert.match(readFileSync(join(dir, "kitchen", "projects"), "utf8"), /^calculus /m);
    assert.ok("avis" in rendered);
    assert.deepEqual(rendered.avis.lignes, [`This computer's station still serves it. To stop it: open ${join(dir, "kitchen", "projects")} in a text editor, delete the line that starts with “calculus ”, and save; the station reads that file again on its own and starts no cook for it any more; its clone, state and log stay (${DOC}).`]);
    NEVER_STILL_INSTALLED(rendered.avis.lignes);
  });

  test("a stop the station's file refuses says why, and still gives the gesture", (t) => {
    const { retraits: removals, calculus, chemin: path } = trial(t);
    const { where } = stationServing(t, join(path, ".."));

    const rendered = removals.retirerDeLApp(calculus, where, () => ({ refus: "this computer's kitchen could not be written to (EACCES)" }));

    assert.ok("avis" in rendered);
    assert.match(rendered.avis.lignes.join("\n"), /^This computer's station still serves it \(this computer's kitchen could not be written to \(EACCES\)\)\. To stop it: open .* delete the line that starts with “calculus ”/);
  });
});

describe("removing a project another station serves", () => {
  const MACHINES: [string, string][] = [
    ["Linux 6.1.0-54-amd64", "/var/lib/brigade/kitchen/projects (or ~/.config/brigade/station/kitchen/projects where Brigade's app runs it)"],
    ["Darwin 24.1.0", "~/.config/brigade/station/kitchen/projects"],
    ["macOS 15.2", "~/.config/brigade/station/kitchen/projects"],
    ["Windows_NT 10.0.22631", "%USERPROFILE%\\.config\\brigade\\station\\kitchen\\projects"],
  ];
  for (const [machine, file] of MACHINES) {
    for (const name of ["calculus", "parade"]) {
      test(`the notice names the station on ${machine} and the one gesture that stops ${name} there`, (t) => {
        const { retraits: removals, calculus, parade } = trial(t);
        const where: WhereServed = { elsewhere: [{ nom: "atelier", machine }], stationsRead: true };

        const pose = removals.etat(name === "calculus" ? calculus : parade, where);
        const rendered = removals.retirerDeLApp(name === "calculus" ? calculus : parade, where);

        assert.match(pose.retirer.lignes.join("\n"), /atelier serves it: removing it here does not stop it there, and the app says how to\./);
        assert.equal(pose.stopHere, undefined);
        assert.ok("avis" in rendered);
        assert.deepEqual(rendered.avis.lignes, [`atelier still serves “${name}”. To stop it there: on atelier, open ${file} in a text editor, delete the line that starts with “${name} ”, and save; the station reads that file again on its own and starts no cook for it any more; its clone, state and log stay (${DOC}).`]);
        NEVER_STILL_INSTALLED([...pose.retirer.lignes, ...rendered.avis.lignes]);
      });
    }
  }

  test("with the stations unread, the notice says so and gives the gesture for whichever one serves it", (t) => {
    const { retraits: removals, calculus } = trial(t);

    const rendered = removals.retirerDeLApp(calculus, { elsewhere: [], stationsRead: false });

    assert.ok("avis" in rendered);
    assert.deepEqual(rendered.avis.lignes, [`Your stations on GitHub could not be read: if another one serves “calculus”, on that station, open its kitchen/projects file in a text editor, delete the line that starts with “calculus ”, and save (${DOC}).`]);
  });
});

test("the doc the panel points to exists and describes this computer's station and another station", () => {
  const [path, heading] = DOC.split(", ");
  const doc = readFileSync(join(import.meta.dirname, "..", "..", path ?? ""), "utf8");
  const section = doc.slice(doc.indexOf(`## ${JSON.parse(heading ?? "")}`));
  assert.ok(section.startsWith("## Stop serving a project"), `${path} has no section ${heading}`);
  assert.match(section, /### On this computer/);
  assert.match(section, /### On another station/);
  for (const file of ["/var/lib/brigade/kitchen/projects", "~/.config/brigade/station/kitchen/projects", "%USERPROFILE%\\.config\\brigade\\station\\kitchen\\projects"]) assert.ok(section.includes(file), `the section does not name ${file}`);
});
