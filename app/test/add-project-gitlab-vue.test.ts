// « Add a project » with GitLab (#5774), as the direction of the epic says (docs/captures/5759/direction.md): a GitHub | GitLab switch on
// today's screen, GitHub the default; the GitLab sign-in asked on that screen only when GitLab is picked, never GitHub's then; the list
// of gitlab.com projects when GitLab is picked; the mix of tickets and code one deliberate extra choice; one chip on the project's row when one
// service holds both, two (tickets, code) when they are mixed. The view is played as it is (helpers/false-vue.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { forTheBar } from "../src/bar.ts";
import { EXAMPLE, type Project } from "../src/config.ts";
import { PALETTE } from "../src/colors.ts";
import { HEADINGS } from "../src/tabs.ts";
import { EFFORTS, MODELS } from "../src/projects/projects.ts";
import { ADD, PASTE, MIX, GO_BACK, TICKETS_WHERE } from "../src/vue/addition-project/addition.js";
import { NOT_ONE_PROJECT } from "../src/vue/addition-of-project.js";
import { SIGN_IN_GITLAB, WITHOUT_GITLAB_ACCOUNT } from "../src/vue/addition-project/gitlab.js";
import { ITSELF_CONNECT } from "../src/vue/addition-project/account.js";
import { type Fake, type Played, playTheVue, type Answers, repos } from "./helpers/false-vue.ts";

const PATH = "/home/chef/.config/brigade/app.json";
const GITHUB_REPOSITORIES = [{ depot: "chef/parade", base: "main" }, { depot: "atelier-org/cantine", base: "trunk" }];
const GITLAB_PROJECTS = [{ depot: "chef/cantine-gl", base: "main" }, { depot: "atelier/team/halle", base: "develop" }];
const startup = () => ({ configuration: forTheBar({ chemin: PATH, projets: [] }), poste: { nom: "this computer", mac: false }, palette: PALETTE, exemple: EXAMPLE, rubriques: HEADINGS, gestes: {}, calibrage: { modeles: MODELS, efforts: EFFORTS } });

async function theApp(answers: Answers = {}) {
  let vue: Played | undefined;
  vue = await playTheVue({
    demarrage: startup,
    compteGitHub: () => ({ login: "octo-chef" }),
    compteGitLab: () => ({ login: "chef" }),
    depotsDuChef: () => ({ depots: GITHUB_REPOSITORIES }),
    depotsGitLab: () => ({ depots: GITLAB_PROJECTS }),
    ouvrirDUneStation: (name, repository, base, where) => {
      const project: Project = { nom: name, dossier: `/home/chef/Brigade/${name}`, depot: repository, base: base ?? "main", ...(where?.services.ticketStore === "gitlab" ? { tickets: "gitlab" as const } : {}), ...(where?.services.codeHost === "gitlab" ? { code: "gitlab" as const } : {}) };
      vue?.dire("surConfiguration", forTheBar({ chemin: PATH, projets: [project] }), []);
      return { state: "open", project: name, repository, folder: project.dossier, cloned: true };
    },
    espace: () => [],
    ...answers,
  });
  return vue;
}
const screen = (vue: Played) => vue.element("ajout").dessous("section").find((pose) => pose.className.split(" ").includes("ajout-d-un-projet")) ?? assert.fail("no « Add a project » screen");
const buttons = (vue: Played) => screen(vue).dessous("button").map((b) => b.textContent);
const button = (or: Fake, text: string) => or.dessous("button").find((candidate) => candidate.textContent === text) ?? assert.fail(`no button « ${text} » : ${or.dessous("button").map((b) => b.textContent).join(", ")}`);
const listed = (vue: Played) => screen(vue).dessous("li").filter((line) => line.className === "depot").map((line) => line.dataset.depot);
const field = (vue: Played, name: string) => screen(vue).dessous("input").find((entry) => entry.ariaLabel === name) ?? assert.fail(`no field « ${name} »`);
const texts = (vue: Played) => screen(vue).dessous("p").map((pose) => pose.textContent);
const calls = (vue: Played, gesture: string) => vue.appels.filter(({ geste }) => geste === gesture).length;
async function openTheAddition(vue: Played) {
  (vue.poses().find((pose) => pose.id === "entree-ajout") ?? assert.fail("no « + »")).click();
  await repos();
}
async function paste(vue: Played, text: string) {
  const pastes = field(vue, PASTE);
  pastes.value = text;
  pastes.declencher("input");
  button(screen(vue), ADD).click();
  await repos();
}

describe("the screen is today's, plus a GitHub | GitLab switch", () => {
  test("GitHub is the default and the GitHub flow is unchanged: the same list, the same one click, the same opening — no service said", async () => {
    const vue = await theApp();
    await openTheAddition(vue);
    assert.deepEqual(buttons(vue).slice(0, 2), ["GitHub", "GitLab"]);
    const switching = screen(vue).dessous("button").slice(0, 2);
    assert.deepEqual(switching.map((one) => one.ariaPressed), ["true", "false"]);
    assert.deepEqual(listed(vue), GITHUB_REPOSITORIES.map(({ depot }) => depot));
    assert.equal(calls(vue, "depotsGitLab"), 0, "GitLab is not read until it is picked");
    assert.equal(calls(vue, "compteGitLab"), 0);
    button(screen(vue), "chef/parade").click();
    await repos();
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["parade", "chef/parade", "main"]);
  });

  test("the paste field names both services", async () => {
    const vue = await theApp();
    await openTheAddition(vue);
    assert.equal(PASTE, "or paste a repository link: GitHub or gitlab.com");
    assert.ok(field(vue, PASTE));
  });
});

describe("GitLab picked: its sign-in on that screen, its projects, and nothing asked of GitHub", () => {
  test("not signed in to GitLab: one sign-in button, even when GitHub is not signed in either — GitHub's sign-in is never offered, and never called", async () => {
    let signedIn = false;
    const vue = await theApp({ compteGitHub: () => ({ nonConnecte: true }), compteGitLab: () => (signedIn ? { login: "chef" } : { nonConnecte: true }), seConnecterAGitLab: () => ({ page: "https://gitlab.com/oauth/authorize?x=1" }) });
    await openTheAddition(vue);
    button(screen(vue), "GitLab").click();
    await repos();
    assert.ok(texts(vue).includes(WITHOUT_GITLAB_ACCOUNT));
    assert.ok(buttons(vue).includes(SIGN_IN_GITLAB));
    assert.equal(buttons(vue).includes(ITSELF_CONNECT), false, "no GitHub sign-in on a GitLab project");
    assert.equal(calls(vue, "seConnecterAGitHub"), 0);
    button(screen(vue), SIGN_IN_GITLAB).click();
    await repos();
    assert.equal(calls(vue, "seConnecterAGitLab"), 1);
    assert.ok(texts(vue).some((said) => /Accept brigade on the GitLab page/.test(said ?? "")));
    // The sign-in ends: the account is read again and the gitlab.com projects are listed, with the same layout as GitHub's.
    signedIn = true;
    vue.dire("surConnexionGitLab", { connecte: true });
    await repos();
    assert.deepEqual(listed(vue), GITLAB_PROJECTS.map(({ depot }) => depot));
    assert.equal(calls(vue, "seConnecterAGitHub"), 0);
  });

  test("signed in: a project is one click, opened from gitlab.com, its tickets with its code", async () => {
    const vue = await theApp();
    await openTheAddition(vue);
    button(screen(vue), "GitLab").click();
    await repos();
    assert.deepEqual(listed(vue), GITLAB_PROJECTS.map(({ depot }) => depot));
    button(screen(vue), "atelier/team/halle").click();
    await repos();
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["halle", "atelier/team/halle", "develop", { services: { codeHost: "gitlab", ticketStore: "gitlab" } }]);
    assert.equal(vue.element("espace").textContent, "halle");
  });

  test("a gitlab.com link pasted is read by its path, then opened; what is not a project is said under the field", async () => {
    const vue = await theApp({ lireUnProjetGitLab: (path) => ({ depot: path, base: "dev" }) });
    await openTheAddition(vue);
    await paste(vue, "https://gitlab.com/autrui/groupe/outil.git");
    assert.deepEqual(vue.dernier("lireUnProjetGitLab"), ["autrui/groupe/outil"]);
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["outil", "autrui/groupe/outil", "dev", { services: { codeHost: "gitlab", ticketStore: "gitlab" } }]);
    const again = await theApp();
    await openTheAddition(again);
    await paste(again, "gitlab.com/seul");
    await repos();
    assert.equal(screen(again).dessous("p").find((pose) => pose.dataset.ligne === "erreur")?.textContent, NOT_ONE_PROJECT);
    assert.equal(calls(again, "ouvrirDUneStation"), 0);
  });

  test("a clone GitLab refuses for want of a sign-in offers the GitLab sign-in, and the opening starts again once signed in", async () => {
    let opened = 0;
    const vue = await theApp({
      ouvrirDUneStation: (name, repository, base, where) =>
        ++opened === 1
          ? { state: "failed", project: name, repository, cause: "sign-in-required", reason: "This computer is not signed in to GitLab, so chef/cantine-gl cannot be cloned.", action: { id: "gitlab-sign-in", label: "Sign in to GitLab", command: ["glab", "auth", "login"] } }
          : { state: "open", project: name, repository, folder: `/home/chef/Brigade/${name}`, cloned: true },
      seConnecterAGitLab: () => ({ connecte: true }),
    });
    await openTheAddition(vue);
    button(screen(vue), "GitLab").click();
    await repos();
    button(screen(vue), "chef/cantine-gl").click();
    await repos();
    assert.ok(buttons(vue).includes(SIGN_IN_GITLAB));
    assert.equal(buttons(vue).includes(ITSELF_CONNECT), false);
    button(screen(vue), SIGN_IN_GITLAB).click();
    await repos();
    assert.equal(opened, 2, "the opening the sign-in held started again");
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["cantine-gl", "chef/cantine-gl", "main", { services: { codeHost: "gitlab", ticketStore: "gitlab" } }]);
  });
});

describe("tickets follow the code; mixing is one deliberate extra choice", () => {
  test("code on GitLab, tickets on GitHub: the second pick lists GitHub's repositories and the project is opened with both", async () => {
    const vue = await theApp();
    await openTheAddition(vue);
    button(screen(vue), "GitLab").click();
    await repos();
    assert.ok(buttons(vue).includes(MIX), "the mix is offered, quietly, under the list");
    button(screen(vue), MIX).click();
    await repos();
    button(screen(vue), "chef/cantine-gl").click();
    await repos();
    assert.equal(calls(vue, "ouvrirDUneStation"), 0, "the code is picked, the tickets' project is still to pick");
    assert.ok(texts(vue).includes(TICKETS_WHERE("github")));
    assert.deepEqual(listed(vue), GITHUB_REPOSITORIES.map(({ depot }) => depot));
    button(screen(vue), "chef/parade").click();
    await repos();
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["cantine-gl", "chef/cantine-gl", "main", { services: { codeHost: "gitlab", ticketStore: "github" }, ticketsRepo: "chef/parade" }]);
  });

  test("code on GitHub, tickets on GitLab — with the GitLab sign-in asked there; « back » gives the code pick up", async () => {
    let signedIn = false;
    const vue = await theApp({ compteGitLab: () => (signedIn ? { login: "chef" } : { nonConnecte: true }), seConnecterAGitLab: () => ({ page: "https://gitlab.com/x" }) });
    await openTheAddition(vue);
    button(screen(vue), MIX).click();
    await repos();
    button(screen(vue), "chef/parade").click();
    await repos();
    assert.ok(buttons(vue).includes(SIGN_IN_GITLAB), "the provider that holds the tickets asks for its own sign-in");
    button(screen(vue), GO_BACK).click();
    await repos();
    assert.deepEqual(listed(vue), GITHUB_REPOSITORIES.map(({ depot }) => depot));
    button(screen(vue), "chef/parade").click();
    await repos();
    signedIn = true;
    vue.dire("surConnexionGitLab", { connecte: true });
    await repos();
    button(screen(vue), "atelier/team/halle").click();
    await repos();
    assert.deepEqual(vue.dernier("ouvrirDUneStation"), ["parade", "chef/parade", "main", { services: { codeHost: "github", ticketStore: "gitlab" }, ticketsRepo: "atelier/team/halle" }]);
  });
});

describe("the project's row says which provider holds what", () => {
  const chipsOf = (vue: Played) => vue.element("tous").dessous("span").filter((one) => one.className === "puce").map((one) => [one.textContent, one.title]);
  const rowsWith = async (project: Project) => {
    const vue = await theApp();
    vue.dire("surConfiguration", forTheBar({ chemin: PATH, projets: [project] }), []);
    await repos();
    return vue;
  };

  test("one chip when one service holds both; two, tickets and code, when they are mixed; none on a GitHub project", async () => {
    assert.deepEqual(chipsOf(await rowsWith({ nom: "cantine", dossier: "/x/cantine", depot: "chef/cantine-gl", tickets: "gitlab", code: "gitlab" })), [["GitLab · tickets and code", "GitLab holds this project's tickets and its code"]]);
    assert.deepEqual(chipsOf(await rowsWith({ nom: "palais", dossier: "/x/palais", depot: "chef/palais", tickets: "gitlab" })), [["Tickets", "The tickets are on GitLab"], ["Code", "The code is on GitHub"]]);
    assert.deepEqual(chipsOf(await rowsWith({ nom: "halle", dossier: "/x/halle", depot: "chef/halle", code: "gitlab" })), [["Tickets", "The tickets are on GitHub"], ["Code", "The code is on GitLab"]]);
    assert.deepEqual(chipsOf(await rowsWith({ nom: "parade", dossier: "/x/parade", depot: "chef/parade" })), []);
  });
});
