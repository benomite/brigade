import assert from "node:assert/strict";
import { test } from "node:test";
import { type Project } from "../../src/config.ts";

import { readTracking } from "../../src/projects/request.ts";
import { calibrationRecommended, machineProposed, type ProjectSeen, type SeenOfProjects } from "../../src/projects/projects.ts";
import type { SeenOfStations } from "../../src/stations/stations.ts";
import { COPIED, COPY, DETAILS, OPEN_ON_GITHUB, setRepositoryHeld } from "../../src/vue/install-project/repository-held.js";
import { Fake as Fabrique, type Fake } from "../helpers/false-vue.ts";

const A = "2026-10-19T12:00:00.000Z";
const BOX = { id: "g1", nom: "parade-box", machine: "Linux 6.1.0", coeurs: 8, etat: "en-ligne", ligne: "online · version 1.4.0 · no project", dit: "online", version: "1.4.0", projets: [] as string[], max: null } as const;
const STATIONS: SeenOfStations = { a: A, stations: [BOX] };
const PARADE: Project = { nom: "parade", dossier: "/tmp/parade", depot: "benomite/parade", base: "main" };

type AccessOfRuntime = { bloque: "fetch" | "push"; raison: string; geste: string };
type OfRuntime = { ticket: number; raison: string; prochainEssai: string | null; acces?: AccessOfRuntime };
const ACCESS: AccessOfRuntime = {
  bloque: "fetch",
  raison: "parade-box cannot fetch from benomite/parade: github.com asks for a username and no credential helper answers (git: fatal: could not read Username for 'https://github.com').",
  geste: "Run `gh auth setup-git` on parade-box, under the account that runs it.",
};
const FAILURE: OfRuntime = { ticket: 433, raison: "git fetch : fatal: No space left on device", prochainEssai: "2026-10-19T12:10:00.000Z" };

const CLONE_FAILED_REFUSAL = {
  status: "refused",
  code: "clone-failed",
  message: "The station could not fetch a copy of this project's repository.",
  action: "Check that the repository exists and that the station's GitHub account can see it; the station retries by itself.",
  noRemedy: "The station retries by itself, and what blocks it is on GitHub, out of the app's reach.",
};

const tracking = (within: object) => JSON.stringify({ brigade: "projets-suivi", projets: [{ nom: "parade", etat: "servi", dit: "", autoriser: [], serviLe: null, cuitSur: null, ici: false, bascule: null, ...within }] });

const vue = (within: object | null): SeenOfProjects => {
  const [readOne] = readTracking(tracking(within ?? {}));
  const project: ProjectSeen = {
    nom: "parade",
    depot: "benomite/parade",
    base: "main",
    suiviPar: { id: "g1", nom: "parade-box" }, stations: [{ id: "g1", nom: "parade-box", etat: readOne?.etat ?? "servi", dit: "", autoriser: [] }],
    servi: null,
    acces: readOne?.acces ?? null,
    refus: readOne?.refus ?? null,
    worktree: readOne?.worktree ?? null,
  };
  return { a: A, projets: [project], recommandee: "g1", avertissements: {}, machines: { g1: machineProposed(BOX) }, calibrage: calibrationRecommended([]) };
};


const visible = (or: Fake, element: Fake) => {
  for (let pose: Fake | null = element; pose !== null && pose !== or; pose = pose.parentElement) if (pose.hidden) return false;
  return true;
};
const said = (or: Fake) => or.dessous("p").filter((p) => visible(or, p)).map((p) => p.textContent);



test("« copy the command » copie la commande du geste seule, et le dit", () => {
  const copied: string[] = [];
  const doc = { createElement: (balise: string) => new Fabrique(balise) };
  const pose = setRepositoryHeld(doc, { acces: ACCESS, maintenant: 0, copier: (command) => copied.push(command) }) as unknown as Fake;
  const button = pose.dessous("button")[0] ?? assert.fail("pas de bouton");
  assert.equal(button.textContent, COPY);
  button.click();
  assert.deepEqual(copied, ["gh auth setup-git"]);
  assert.equal(button.textContent, COPIED);
  const without = setRepositoryHeld(doc, { worktree: { ...FAILURE, acces: null }, maintenant: 0, copier: () => assert.fail() }) as unknown as Fake;
  assert.equal(without.dessous("button").length, 0);
});

const CLONE = {
  cause: "token-excludes-repository",
  raison: "The token used by parade-box does not include BOBL-tech/mirrorscreen, so GitHub answers that it does not exist and parade-box cannot clone it.",
  geste: "Add BOBL-tech/mirrorscreen to the repositories of the token used by parade-box (its resource owner must be BOBL-tech): edit the token, and select BOBL-tech/mirrorscreen under “Repository access”.",
  ou: "On GitHub, in the fine-grained tokens of the account.",
  liens: ["https://github.com/settings/personal-access-tokens"],
  compte: "parade-box",
  detail: "remote: Repository not found.\nfatal: repository 'https://github.com/BOBL-tech/mirrorscreen.git/' not found\nfailed to run git: exit status 128",
  reessaieToutesLes: 30,
};

test("un clone en échec : la cause et le compte de la station en clair, le geste et sa page GitHub, le prochain essai ; la sortie de git derrière « details » seulement", () => {
  const [readOne] = readTracking(tracking({ etat: "refuse", dit: `${CLONE.raison} ${CLONE.geste}`, clone: CLONE, refus: CLONE_FAILED_REFUSAL }));
  assert.deepEqual(readOne?.clone, CLONE);
  const openEntries: string[] = [];
  const doc = { createElement: (balise: string) => new Fabrique(balise) };
  const pose = setRepositoryHeld(doc, { clone: readOne?.clone ?? null, refus: readOne?.refus ?? null, maintenant: 0, copier: () => assert.fail(), ouvrir: (url) => openEntries.push(url) }) as unknown as Fake;
  const [reason, action, trial] = pose.dessous("p").filter((p) => p.parentElement?.balise !== "details").map((p) => p.textContent);
  assert.equal(reason, CLONE.raison);
  assert.equal(action, `${CLONE.geste} ${CLONE.ou}`);
  assert.equal(trial, "Next retry within 30 s: this turns green by itself once it is fixed.");
  assert.doesNotMatch(pose.textContent, /could not fetch a copy/);
  const outsideDetail = (pose.children[0]?.children ?? []).filter((child) => child.balise !== "details").map((child) => child.textContent).join(" ");
  assert.match(outsideDetail, /parade-box/);
  assert.doesNotMatch(outsideDetail, /exit status|fatal:|clone de|en échec/);
  const details = pose.dessous("details")[0] ?? assert.fail("pas de « details »");
  assert.equal(details.dessous("summary")[0]?.textContent, DETAILS);
  assert.equal(details.dessous("pre")[0]?.textContent, CLONE.detail);
  const button = pose.dessous("button").find((candidate) => candidate.textContent === OPEN_ON_GITHUB) ?? assert.fail("pas de bouton vers GitHub");
  button.click();
  assert.deepEqual(openEntries, ["https://github.com/settings/personal-access-tokens"]);
  assert.equal(setRepositoryHeld(doc, { clone: null, refus: null, maintenant: 0, copier: () => {} }), null);
});





test("lireSuivi ne croit que ce qui a la forme : un accès sans geste, un échec sans raison ne disent rien", () => {
  const [readOne] = readTracking(tracking({ acces: { bloque: "fetch", raison: "x", geste: "" }, worktree: { ticket: 433, raison: "" } }));
  assert.equal(readOne?.acces, null);
  assert.equal(readOne?.worktree, null);
  const [slip] = readTracking(tracking({ acces: ACCESS, worktree: { ...FAILURE, acces: ACCESS } }));
  assert.deepEqual(slip?.acces, ACCESS);
  assert.deepEqual(slip?.worktree, { ...FAILURE, acces: ACCESS });
});

const REFUSAL = {
  status: "refused",
  code: "proxy-port-set",
  message: "This project's settings choose a network port that the station reserves for itself.",
  action: "Remove the port setting from the app.",
  noRemedy: "The app cannot change the station's configuration for this project yet.",
};


