// Adding a project on GitLab (#5774): where its tickets live and where its code lives, GitHub or GitLab each. The local copy is cloned from
// gitlab.com when the code is there, the project is written with its declaration, the request carries it to the stations, the lists are
// read by `glab`, and a project on GitHub is added exactly as before.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { openTheLocalCopy } from "../src/account/local-copy.ts";
import { projectsOfChefOnGitLab, readOneProjectOnGitLab } from "../src/account/projects/repositories-gitlab.ts";
import { readConfiguration } from "../src/config.ts";
import { pathOfOrigin } from "../src/gestures/gestures.ts";
import { openOfAStation, type LocalCopy, type OptionsOfOpen } from "../src/first-launch.ts";
import { documentOfRequest, readRequest } from "../src/projects/request.ts";
import { cloneAddressOf, isGitLabProject, isRepositoryOf, pageOf, servicesOf, usesGitLab } from "../src/projects/services.ts";
import { chipsOf, gitLabProjectPastedBy, usesGitLab as viewUsesGitLab, servicesOf as viewServicesOf } from "../src/vue/addition-project/services.js";
import { serveHere } from "../src/serve-here.ts";
import { followConfiguration } from "../src/tracking.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const folder = (t: TestContext) => {
  const made = mkdtempSync(join(tmpdir(), "brigade-5774-"));
  t.after(() => rmSync(made, { recursive: true, force: true }));
  return made;
};
const program = (t: TestContext, body: string) => {
  const path = join(folder(t), "program");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};
const git = process.env.BRIGADE_GIT_BIN || "git";

describe("the local copy of a project whose code is on GitLab", { skip: WITHOUT_POSIX }, () => {
  // A `git` that clones nothing but makes the folder a clone of the address it was given; every other command is the real git's.
  const fakeGit = (t: TestContext, log: string) => program(t, `if [ "$1" = clone ]; then echo "$@" >> "${log}"; mkdir -p "$4" && cd "$4" && ${git} init -q && ${git} remote add origin "$3"; else exec ${git} "$@"; fi`);

  test("it is cloned from gitlab.com by git, with no GitHub CLI in it, and reopened without a second clone", async (t) => {
    const root = folder(t);
    const log = join(root, "clones.log");
    const env = { ...process.env, BRIGADE_PROJECTS_DIR: root };
    const opened = await openTheLocalCopy({ repository: "chef/atelier/cantine", host: "gitlab", gh: "/nowhere/gh", git: fakeGit(t, log), env });
    assert.deepEqual(opened, { state: "open", project: "cantine", repository: "chef/atelier/cantine", folder: join(root, "cantine"), cloned: true });
    assert.equal(readFileSync(log, "utf8").trim(), `clone --progress https://gitlab.com/chef/atelier/cantine.git ${join(root, "cantine.clonage")}`);
    const again = await openTheLocalCopy({ repository: "chef/atelier/cantine", host: "gitlab", gh: "/nowhere/gh", git, env });
    assert.deepEqual(again, { state: "open", project: "cantine", repository: "chef/atelier/cantine", folder: join(root, "cantine"), cloned: false });
  });

  test("a clone gitlab.com refuses for want of a sign-in offers the GitLab sign-in, and says GitLab, never GitHub", async (t) => {
    const root = folder(t);
    const refusing = program(t, `echo "remote: HTTP Basic: Access denied" >&2\nexit 128`);
    const failed = await openTheLocalCopy({ repository: "chef/cantine", host: "gitlab", gh: "/nowhere/gh", glab: "/usr/bin/glab", git: refusing, env: { ...process.env, BRIGADE_PROJECTS_DIR: root } });
    assert.ok(failed.state === "failed" && failed.cause === "sign-in-required");
    assert.equal(failed.action?.id, "gitlab-sign-in");
    assert.deepEqual(failed.action?.command, ["/usr/bin/glab", "auth", "login", "--hostname", "gitlab.com", "--web", "--git-protocol", "https"]);
    assert.match(failed.reason, /not signed in to GitLab/);
    const missing = await openTheLocalCopy({ repository: "chef/other", host: "gitlab", gh: "/nowhere/gh", git: join(root, "no-git"), env: { ...process.env, BRIGADE_PROJECTS_DIR: root } });
    assert.ok(missing.state === "failed" && missing.cause === "git-missing");
    const bad = await openTheLocalCopy({ repository: "not a project", host: "gitlab", gh: "/nowhere/gh", git, env: { ...process.env, BRIGADE_PROJECTS_DIR: root } });
    assert.ok(bad.state === "failed" && bad.cause === "invalid" && /GitLab project written as <group>\/<project>/.test(bad.reason));
  });

  test("a project on GitHub is cloned by `gh repo clone` as it always was", async (t) => {
    const root = folder(t);
    const fakeGh = program(t, `mkdir -p "$4" && cd "$4" && ${git} init -q && ${git} remote add origin "$3"`);
    const opened = await openTheLocalCopy({ repository: "acme/parade", gh: fakeGh, git, env: { ...process.env, BRIGADE_PROJECTS_DIR: root } });
    assert.deepEqual(opened, { state: "open", project: "parade", repository: "acme/parade", folder: join(root, "parade"), cloned: true });
  });
});

describe("the project is written with its declaration, and the request carries it", () => {
  function oneFile(t: TestContext) {
    const dir = folder(t);
    const path = join(dir, "app.json");
    const tracking = followConfiguration({ chemin: path, maison: dir, surChangement: () => {} });
    t.after(() => tracking.fermer());
    return { dir, tracking, written: () => JSON.parse(readFileSync(path, "utf8")) as { projets: unknown[] } };
  }
  const opening = (t: TestContext, file: ReturnType<typeof oneFile>) => {
    const requests: Array<Parameters<OptionsOfOpen["ouvrirLaCopie"]>[0]> = [];
    const open = openOfAStation({
      connexionClaude: async () => "connectee",
      ouvrirLaCopie: async (request): Promise<LocalCopy> => {
        requests.push(request);
        const copy = join(file.dir, request.project ?? "x");
        mkdirSync(copy, { recursive: true });
        return { state: "open", project: request.project ?? "x", repository: request.repository, folder: copy, cloned: true };
      },
      lireLaBase: async () => undefined,
      configuration: file.tracking.configuration,
      ajouter: file.tracking.ajouter,
      progres: () => {},
    });
    return { open, requests };
  };

  test("tickets and code on GitLab: the copy is cloned from GitLab and the project says GitLab for both", async (t) => {
    const file = oneFile(t);
    const { open, requests } = opening(t, file);
    const gitlab = servicesOf({ ticketStore: "gitlab", codeHost: "gitlab" });
    const result = await open("cantine", "chef/atelier/cantine", "trunk", { services: gitlab });
    assert.equal(result.state, "open");
    assert.equal(requests[0]?.host, "gitlab");
    assert.deepEqual(file.written().projets, [{ nom: "cantine", dossier: join(file.dir, "cantine"), depot: "chef/atelier/cantine", tickets: "gitlab", code: "gitlab", base: "trunk" }]);
    const read = readConfiguration(join(file.dir, "app.json"), file.dir).projets[0];
    assert.deepEqual([read?.tickets, read?.code, read?.depot], ["gitlab", "gitlab", "chef/atelier/cantine"]);
  });

  test("mixed, both ways: the tickets' project is kept beside the code's", async (t) => {
    const file = oneFile(t);
    const { open, requests } = opening(t, file);
    await open("palais", "chef/palais", "main", { services: servicesOf({ ticketStore: "gitlab", codeHost: "github" }), ticketsRepo: "chef/palais-tickets" });
    await open("halle", "chef/halle", "main", { services: servicesOf({ ticketStore: "github", codeHost: "gitlab" }), ticketsRepo: "atelier/halle" });
    assert.deepEqual(requests.map(({ host }) => host), [undefined, "gitlab"]);
    assert.deepEqual(
      file.written().projets.map((project) => (({ nom, depot, tickets, code, ticketsDepot }) => ({ nom, depot, tickets, code, ticketsDepot }))(project as Record<string, string>)),
      [
        { nom: "palais", depot: "chef/palais", tickets: "gitlab", code: undefined, ticketsDepot: "chef/palais-tickets" },
        { nom: "halle", depot: "chef/halle", tickets: undefined, code: "gitlab", ticketsDepot: "atelier/halle" },
      ],
    );
  });

  test("a GitHub project is written exactly as before: no service key, no request field", async (t) => {
    const file = oneFile(t);
    const { open, requests } = opening(t, file);
    await open("parade", "benomite/parade", "main");
    await open("scene", "benomite/scene", "main", { services: servicesOf({}) });
    assert.deepEqual(requests.map(({ host }) => host), [undefined, undefined]);
    assert.deepEqual(file.written().projets, [
      { nom: "parade", dossier: join(file.dir, "parade"), depot: "benomite/parade", base: "main" },
      { nom: "scene", dossier: join(file.dir, "scene"), depot: "benomite/scene", base: "main" },
    ]);
    const request = JSON.parse(documentOfRequest(readRequest(documentOfRequest([{ nom: "parade", depot: "benomite/parade", base: "main", principale: true, cooks: 2, manager: { modele: "opus", effort: "high" }, reviewer: { modele: "opus", effort: "high" }, ouvertLe: null, demandeLe: null }])) ?? [])) as { projets: Array<Record<string, unknown>> };
    assert.equal("services" in (request.projets[0] ?? {}), false);
    assert.equal("ticketsDepot" in (request.projets[0] ?? {}), false);
  });

  test("the request each station reads carries the declaration, and rewriting it loses nothing", () => {
    const base = { nom: "palais", depot: "chef/palais", base: "main", principale: true, cooks: 2, manager: { modele: "opus", effort: "high" }, reviewer: { modele: "opus", effort: "high" }, ouvertLe: null, demandeLe: null };
    const written = documentOfRequest([{ ...base, services: { ticketStore: "gitlab", codeHost: "github" }, ticketsDepot: "chef/palais-tickets" }]);
    const read = readRequest(written);
    assert.deepEqual(read?.[0]?.services, { ticketStore: "gitlab", codeHost: "github" });
    assert.equal(read?.[0]?.ticketsDepot, "chef/palais-tickets");
    assert.deepEqual(JSON.parse(documentOfRequest(read ?? [])), JSON.parse(written));
  });
});

describe("the GitLab lists, read by glab", { skip: WITHOUT_POSIX }, () => {
  test("the projects of the account come in pages, the archived ones left out, each with its default branch", async (t) => {
    const fake = program(t, `case "$*" in *"page=1"*) echo '[{"path_with_namespace":"chef/cantine","default_branch":"trunk"},{"path_with_namespace":"chef/old","default_branch":"main","archived":true},{"path_with_namespace":"atelier/team/halle"}]';; *) echo '[]';; esac`);
    assert.deepEqual(await projectsOfChefOnGitLab({ glab: fake, delaiMs: 5000 })(), [
      { depot: "chef/cantine", base: "trunk" },
      { depot: "atelier/team/halle", base: "main" },
    ]);
  });

  test("one project is read by its path; a missing one, a private one and a missing glab say so in a sentence", async (t) => {
    const found = program(t, `echo '{"path_with_namespace":"chef/cantine","default_branch":"develop"}'`);
    assert.deepEqual(await readOneProjectOnGitLab({ glab: found, delaiMs: 5000 })("chef/cantine"), { depot: "chef/cantine", base: "develop" });
    const notFound = program(t, `echo "glab: 404 Project Not Found (HTTP 404)" >&2\nexit 1`);
    assert.deepEqual(await readOneProjectOnGitLab({ glab: notFound, delaiMs: 5000 })("chef/none"), { refus: "chef/none was not found on GitLab, or it is private" });
    assert.match(String((await readOneProjectOnGitLab({ glab: join(folder(t), "no-glab"), delaiMs: 5000 })("chef/x") as { refus: string }).refus), /could not be read on GitLab/);
    assert.deepEqual(await readOneProjectOnGitLab({ glab: found, delaiMs: 5000 })("nope"), { refus: "that is not a project path: group/project" });
  });
});

describe("« this computer » serves a project whose code is on GitLab", () => {
  test("its line is written with its GitLab path, the copy is cloned from GitLab, and git is lent the GitLab sign-in", async (t) => {
    const dir = folder(t);
    const copies: Array<{ repository: string; host?: string }> = [];
    const result = await serveHere({
      stationDir: dir,
      repository: "chef/atelier/cantine",
      host: "gitlab",
      project: { nom: "cantine", dossier: "/Users/chef/Brigade/cantine", base: "trunk" },
      probes: () => ({ platform: "darwin", seatbelt: true, claude: "99.0.0 (Claude Code)", minimum: "1.0.0", atLeast: () => true }),
      openCopy: async ({ repository, project, root, host }): Promise<LocalCopy> => (copies.push({ repository, ...(host === undefined ? {} : { host }) }), { state: "open", project, repository, folder: join(root, project), cloned: true }),
      readBase: async () => "main",
      lendSignIn: async () => ({ kept: true }),
    });
    assert.deepEqual(result, { depots: ["chef/atelier/cantine"] });
    assert.deepEqual(copies, [{ repository: "chef/atelier/cantine", host: "gitlab" }]);
    assert.equal(readFileSync(join(dir, "kitchen", "projects"), "utf8"), "cantine chef/atelier/cantine trunk\n");
    const github = await serveHere({ stationDir: folder(t), repository: "chef/atelier/cantine", project: undefined, probes: () => ({ platform: "darwin", seatbelt: true, claude: "99.0.0", minimum: "1.0.0", atLeast: () => true }), openCopy: async () => { throw new Error("unreachable"); }, readBase: async () => "main", lendSignIn: async () => ({ kept: true }) });
    assert.ok("refus" in github && /is not a GitHub repository written as <owner>\/<name>/.test(github.refus));
  });
});

describe("what is read of a GitLab project", () => {
  test("its path, link or page; the services and the chips the card shows", () => {
    assert.equal(gitLabProjectPastedBy("https://gitlab.com/chef/atelier/cantine.git"), "chef/atelier/cantine");
    assert.equal(gitLabProjectPastedBy("gitlab.com/chef/cantine/-/issues/3"), "chef/cantine");
    assert.equal(gitLabProjectPastedBy("chef/cantine"), "chef/cantine");
    assert.equal(gitLabProjectPastedBy("cantine"), null);
    assert.equal(isGitLabProject("chef/../x"), false);
    assert.equal(isRepositoryOf("gitlab", "chef/atelier/cantine"), true);
    assert.equal(isRepositoryOf("github", "chef/atelier/cantine"), false);
    assert.equal(cloneAddressOf("gitlab", "chef/cantine"), "https://gitlab.com/chef/cantine.git");
    assert.equal(pageOf("github", "chef/parade"), "https://github.com/chef/parade");
    // The view and the main process read a project's services the same way.
    for (const one of [{}, { ticketStore: "gitlab" }, { codeHost: "gitlab" }, { ticketStore: "gitlab", codeHost: "gitlab" }, { codeHost: "notion" }]) {
      assert.deepEqual(viewServicesOf(one), servicesOf(one));
      assert.equal(viewUsesGitLab(servicesOf(one)), usesGitLab(servicesOf(one)));
    }
    assert.equal(pathOfOrigin("https://gitlab.com/chef/atelier/cantine.git"), "chef/atelier/cantine");
    assert.equal(pathOfOrigin("git@gitlab.com:chef/cantine.git"), "chef/cantine");
    assert.equal(pathOfOrigin("git@github.com:benomite/parade.git"), "benomite/parade");
    assert.deepEqual(chipsOf({ ticketStore: "gitlab", codeHost: "gitlab" }).map(({ provider, text }) => [provider, text]), [["gitlab", "GitLab · tickets and code"]]);
    assert.deepEqual(chipsOf({ ticketStore: "gitlab", codeHost: "github" }).map(({ provider, text }) => [provider, text]), [["gitlab", "Tickets"], ["github", "Code"]]);
  });
});
