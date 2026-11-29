// The site's install and download links (#4064): they open the latest app release, every repository URL resolves, and the
// install section tells the app is unsigned and what the first use looks like.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const RACINE = join(import.meta.dirname, "../..");
const SITE = join(RACINE, "site");
const fichiers = readdirSync(SITE, { recursive: true, encoding: "utf8" }).filter((f) => /\.(html|txt|xml|js)$/.test(f));
const lire = (f: string) => readFileSync(join(SITE, f), "utf8");
const urlsDepot = (texte: string) => [...texte.matchAll(/https:\/\/github\.com\/benomite\/brigade[^\s"'<>)\]]*/g)].map((m) => m[0]);

// A URL that opens the latest app release: `releases/latest` (the station is never « latest ») or an app-v tag.
const VERS_L_APP = /^https:\/\/github\.com\/benomite\/brigade\/releases\/(?:latest|tag\/app-v\d+\.\d+\.\d+)$/;

test("every download link of the page and its downloadUrl open the latest app release", () => {
  const index = lire("index.html");
  const liens = [...index.matchAll(/<a[^>]*id="download-[^"]*"[^>]*href="([^"]*)"/g)].map((m) => m[1] ?? "");
  const structure = [...index.matchAll(/"downloadUrl":\s*"([^"]*)"/g)].map((m) => m[1] ?? "");
  assert.ok(liens.length >= 2);
  assert.ok(structure.length >= 1);
  for (const url of [...liens, ...structure]) assert.match(url, VERS_L_APP);
});

test("`releases/latest` really is the app: the station release is published as not latest", () => {
  const station = readFileSync(join(RACINE, ".github/workflows/publier-station.yml"), "utf8");
  assert.match(station, /--latest=false/);
  assert.doesNotMatch(lire("index.html"), /releases\/tag\/station/);
});

const index = lire("index.html");
const corps = index.replace(/<script[\s\S]*?<\/script>/g, "");

test("the install text says the app is unsigned and that Mac and Windows refuse it first", () => {
  assert.match(corps, /unsigned/i);
  assert.match(corps, /\bMac\b/);
  assert.match(corps, /\bWindows\b/);
  assert.match(corps, /refuse|warn|block/i);
});

test("the unsigned warning points to docs/installation.md", () => {
  const section = corps.slice(corps.search(/<h2>Install Brigade/));
  const avertissement = section.search(/unsigned/i);
  assert.ok(avertissement >= 0, "the install section says the app is unsigned");
  assert.match(section, /href="https:\/\/github\.com\/benomite\/brigade\/blob\/main\/docs\/installation\.md[^"]*"/);
  assert.ok(existsSync(join(RACINE, "docs/installation.md")));
});

const debut = index.search(/<h2>Install Brigade/);
const section = index.slice(debut, index.indexOf("</section>", debut)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the first-use steps follow the app's screens in order", () => {
  const ordre = [/GitHub/, /Claude/, /owner\/repo|repository/i, /station/i, /Start the kitchen/, /setup (pull request|PR)/i];
  let depuis = 0;
  for (const motif of ordre) {
    const reste = section.slice(depuis);
    const trouve = reste.search(motif);
    assert.ok(trouve >= 0, `${motif} comes after the previous screen`);
    depuis += trouve + 1;
  }
});

test("the setup PR comes before the newcomer's own issue, and the existing fire label is named", () => {
  const miseEnPlace = section.search(/setup (pull request|PR)/i);
  const sonTicket = section.search(/your (own )?(issue|ticket)|open an issue/i);
  assert.ok(miseEnPlace >= 0 && sonTicket > miseEnPlace);
  assert.match(section, /`?\bfire\b`?/);
  assert.match(section, /already exists|existing/i);
});

const BASE = "https://github.com/benomite/brigade";
const MOTIFS_DE_RELEASE = [/^\/releases\/latest$/, /^\/releases\/tag\/app-v\d+\.\d+\.\d+$/, /^\/releases\/download\/station\/[\w.-]+$/];
const AUTRES = [/^$/, /^\/discussions$/, /^\/issues$/, /^\/issues\/new$/, /^\/issues\/new\/choose$/, /^\/issues\/\d+$/, /^\/pull\/\d+$/, /^\/pulls$/];

test("every repository URL in site/ is an existing path or a known release pattern", () => {
  let vus = 0;
  for (const f of fichiers) {
    for (const url of urlsDepot(lire(f))) {
      vus++;
      const chemin = url.slice(BASE.length).replace(/[#?].*$/, "").replace(/\/$/, "");
      const fichier = chemin.match(/^\/(?:blob|tree)\/main\/(.+)$/);
      if (fichier) assert.ok(existsSync(join(RACINE, fichier[1] ?? "")), `${f}: ${url} does not exist`);
      else assert.ok([...MOTIFS_DE_RELEASE, ...AUTRES].some((m) => m.test(chemin)), `${f}: ${url} matches no known pattern`);
    }
  }
  assert.ok(vus > 0);
});

test("the install guide link resolves and the page no longer sends the reader to the bare list", () => {
  assert.ok(existsSync(join(RACINE, "docs/installation.md")));
  assert.match(lire("index.html"), /blob\/main\/docs\/installation\.md/);
  assert.doesNotMatch(lire("index.html"), /brigade\/releases["#?]/);
});
