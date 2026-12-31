import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const AUTONOMY_PAGE = "https://benomite.github.io/brigade/autonomie.html";
const ISOLATION = /each cook is isolated to its project,? behind its network filter/i;
const TRUSTED_AUTHORS = /only text from trusted authors reaches an agent/i;
const STANCE = /the code runs lights out, the product stays the chef's/i;

const readme = read("README.md");
const readmeFirstScreen = readme.slice(0, readme.indexOf("<img src=\"docs/marketing/readme-demo/"));

test("the README's first screen names the category, a live autonomy figure linked to its page, the security model and the stance", () => {
  assert.match(readmeFirstScreen, /\*\*Brigade is a secure software factory\.\*\*/);
  const badge = readmeFirstScreen.match(/\[!\[[^\]]+\]\((https:\/\/img\.shields\.io\/badge\/dynamic\/json\?[^)]+)\)\]\(([^)]+)\)/);
  assert.ok(badge, "a live figure is a shields.io dynamic badge read from the published autonomie.json, linked to the autonomy page");
  const figure = new URL(badge[1]!);
  assert.equal(figure.searchParams.get("url"), "https://benomite.github.io/brigade/autonomie.json");
  assert.match(figure.searchParams.get("query") ?? "", /^\$\.figures\.(servedWithoutHuman|medianLeadTime|sendBackRate|mergedPullRequests)\.value$/);
  assert.equal(badge[2], AUTONOMY_PAGE);
  assert.match(readmeFirstScreen, ISOLATION);
  assert.match(readmeFirstScreen, TRUSTED_AUTHORS);
  assert.match(readmeFirstScreen, STANCE);
});

test("the README explains the kitchen's words once: no other passage defines the chef, the second, the rail, a cook or the pass", () => {
  const paragraphs = readme.split("\n\n");
  const definitions = paragraphs.filter((paragraph) => /\*\*(chef|second|rail|cook|pass)\*\*/.test(paragraph));
  assert.equal(definitions.length, 1, "keep the bold words in the one « The kitchen's words, once » paragraph and point to it elsewhere");
  assert.match(definitions[0]!, /^The kitchen's words, once: /);
});

const home = read("site/index.html");
const homeFirstScreen = home.slice(0, home.indexOf('class="rail"'));

test("the home page's title and first screen say it is a secure software factory, with the security model, the stance and the live figures", () => {
  assert.match(home.match(/<title>([^<]+)<\/title>/)?.[1] ?? "", /secure software factory/);
  assert.match(homeFirstScreen, /<h1>[^<]+<\/h1>\s*<p class="lead">A secure software factory\./);
  assert.match(homeFirstScreen, ISOLATION);
  assert.match(homeFirstScreen, TRUSTED_AUTHORS);
  assert.match(homeFirstScreen, STANCE);
  assert.match(homeFirstScreen, /<a href="autonomie\.html">/);
});

test("the home page's brakes list carries the security lines", () => {
  const brakes = home.match(/<ul class="brakes">([\s\S]*?)<\/ul>/)?.[1] ?? "";
  assert.match(brakes, /<li><strong>Each cook is isolated to its project<\/strong>, behind its network filter/);
  assert.match(brakes, /<li><strong>Only text from trusted authors reaches an agent<\/strong>/);
});

const compared = read("site/compared.html");
const sectionOf = (title: string) => {
  const start = compared.indexOf(`<h2>${title}</h2>`);
  assert.ok(start >= 0, `compared.html has a « ${title} » section`);
  return compared.slice(start, compared.indexOf("<h2>", start + 1));
};

test("the comparison page quotes each software factory of the survey with its source URL and the date it was read", () => {
  for (const factory of ["StrongDM Attractor", "DeepSeek dsh-superagent"]) {
    const section = sectionOf(factory);
    assert.match(section, /<p>Read on \d{4}-\d{2}-\d{2} from <a href="https:\/\/github\.com\/[^"]+">/, `${factory}: say where and when it was read`);
    const claims = [...section.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => m[1]!).filter((claim) => !/^It is under the /.test(claim));
    assert.ok(claims.length >= 2);
    for (const claim of claims) {
      assert.match(claim, /"[^"]+"/, `${factory}: a claim is quoted from its source`);
      assert.match(claim, /<a href="https:\/\/[^"]+">/, `${factory}: a quoted claim links the page it was read on`);
    }
  }
  assert.match(sectionOf("StrongDM Attractor"), /Sandboxing is out of scope/);
  assert.match(sectionOf("DeepSeek dsh-superagent"), /without approval/);
});

test("the comparison page links the public autonomy figures instead of saying none exist", () => {
  assert.match(sectionOf("Autonomy figures"), /<a href="autonomie\.html">/);
  assert.doesNotMatch(compared, /not published yet|once they exist/);
});

test("llms.txt describes the comparison page as it now reads", () => {
  const line = read("site/llms.txt").split("\n").find((l) => l.includes("(https://benomite.github.io/brigade/compared.html)")) ?? "";
  for (const named of ["StrongDM Attractor", "DeepSeek dsh-superagent", "Orchestrator", "Paradev", "quoted", "autonomy figures"]) assert.ok(line.includes(named), named);
});

test("no sentence of the README or the site ties Brigade to one code host", () => {
  const site = readdirSync(join(ROOT, "site"), { recursive: true, encoding: "utf8" }).filter((f) => /\.(html|txt)$/.test(f)).map((f) => `site/${f}`);
  const tied = /GitHub[- ]native|GitHub[- ]only|only (on )?GitHub\b|on your GitHub issues|your GitHub issues and pull requests|just GitHub and|GitHub repository and a Claude/i;
  for (const path of ["README.md", ...site, "site/cooked-by-brigade/projects.json"]) assert.doesNotMatch(read(path), tied, `${path} names one code host as Brigade's own: name the code hosts served today, GitHub or GitLab (gitlab.com)`);
  for (const text of [readmeFirstScreen, homeFirstScreen]) assert.match(text, /GitHub, or GitLab \(gitlab\.com\)|GitHub or GitLab \(gitlab\.com\)/);
});
