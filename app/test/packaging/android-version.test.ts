// La ligne d'une version plus haute sur le téléphone (#5232) : le pont tel que la construction le pose, avec la version
// de l'APK, et l'avis d'update/opinion.ts posé à côté de la vue, devant un GitHub que CapacitorHttp rendrait — puis la
// vue jouée sur ce pont. Au lancement, puis tous les quarts d'heure : « Brigade X is running — Y is out — Download », le
// lien de l'`.apk` ouvert dans le navigateur du téléphone ; rien sans version plus haute, sans `.apk`, ou GitHub muet.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { demarrageDuPont, poserLaVue } from "../../packaging/android.ts";
import { playTheVue, repos } from "../helpers/false-vue.ts";

const API = "https://api.github.com/repos/benomite/brigade";
const BASE = "https://github.com/benomite/brigade/releases/download";
const apk = (version: string) => `${BASE}/app-v${version}/Brigade-${version}-android.apk`;
// Une release publiée : ses paquets, avec ou sans `.apk`.
const release = (version: string, withApk = true) => ({
  assets: [`Brigade-${version}.dmg`, `Brigade-Setup-${version}.exe`, ...(withApk ? [`Brigade-${version}-android.apk`] : [])].map((name) => ({ name, browser_download_url: `${BASE}/app-v${version}/${name}` })),
});

// La vue posée pour Capacitor, avec la version de l'APK 1.11.1, une fois pour ce fichier.
const SET = mkdtempSync(join(tmpdir(), "brigade-app-apk-version-"));
after(() => rmSync(SET, { recursive: true, force: true }));
let setOne: Promise<string> | undefined;
const theVueSet = () => (setOne ??= demarrageDuPont().then((startup) => (poserLaVue(startup, join(SET, "www"), undefined, "1.11.1"), join(SET, "www"))));

type Call = { plugin: string; methode: string; options: Record<string, unknown> };
// Le pont posé, joué comme dans la WebView : chaque appel au natif est noté et reçoit ce que `natif` rend. Ses minuteries
// de quart d'heure sont notées, jouées à la main par le test.
async function phone(native: (call: Call) => unknown) {
  const calls: Call[] = [];
  const intervals: { faire: () => void; ms: number }[] = [];
  const window: Record<string, unknown> = {
    localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    setTimeout,
    setInterval: (faire: () => void, ms: number) => intervals.push({ faire, ms }),
    Capacitor: {
      nativePromise: async (plugin: string, methode: string, options: Record<string, unknown>) => {
        const call = { plugin, methode, options: JSON.parse(JSON.stringify(options)) };
        calls.push(call);
        return native(call);
      },
    },
  };
  const www = await theVueSet();
  window.location = { href: pathToFileURL(join(www, "src", "vue", "index.html")).href };
  vm.runInNewContext(readFileSync(join(www, "android", "pont.js"), "utf8"), { window, URL }, { importModuleDynamically: vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER });
  const pont = window.brigade as Record<string, (...args: unknown[]) => Promise<unknown>>;
  return { pont, appels: calls, minuteries: intervals };
}

// GitHub tel que CapacitorHttp le rend : les étiquettes `app-v` publiées et chaque release ; le navigateur du téléphone
// s'ouvre sans rien dire.
function github(releases: Record<string, ReturnType<typeof release>>) {
  return ({ plugin, options }: Call) => {
    if (plugin === "Pont") return {};
    const url = String(options.url);
    if (url === `${API}/git/matching-refs/tags/app-v`) return { status: 200, headers: {}, data: Object.keys(releases).map((version) => ({ ref: `refs/tags/app-v${version}` })) };
    const version = decodeURIComponent(url.split(`${API}/releases/tags/app-v`)[1] ?? "");
    return version in releases ? { status: 200, headers: {}, data: JSON.stringify(releases[version]) } : { status: 404, headers: {}, data: { message: "Not Found" } };
  };
}

// La vue jouée sur le pont du téléphone : ce que le pont dit par `surAvisDeVersion` lui arrive.
async function vueOn(pont: Record<string, (...args: unknown[]) => Promise<unknown>>) {
  const json = async (promise: Promise<unknown>) => JSON.parse(JSON.stringify((await promise) ?? null)) ?? undefined;
  const vue = await playTheVue({
    demarrage: () => json(pont.demarrage!()),
    espace: () => [],
    avisDeVersion: () => json(pont.avisDeVersion!()),
    telechargerVersion: async (url: string) => (await pont.telechargerVersion!(url)) === true,
  });
  void pont.surAvisDeVersion!((avis: unknown) => vue.dire("surAvisDeVersion", JSON.parse(JSON.stringify(avis ?? null)) ?? undefined));
  await repos();
  const place = vue.element("nouvelle-version");
  const sentence = () => [...place.descendants()].find(({ className }) => className === "phrase")?.textContent;
  const link = () => [...place.descendants()].find(({ className }) => className === "telecharger") as unknown as { href: string; click(): void } | undefined;
  return { vue, lieu: place, phrase: sentence, lien: link };
}

const opened = (calls: Call[]) => calls.filter(({ plugin, methode }) => plugin === "Pont" && methode === "ouvrir").map(({ options }) => options.url);
const reads = (calls: Call[]) => calls.filter(({ plugin }) => plugin === "CapacitorHttp");

test("une release plus haute porte un .apk : la ligne du desktop, « Download » ouvre ce .apk dans le navigateur du téléphone", async () => {
  const { pont, appels: calls, minuteries: intervals } = await phone(github({ "1.11.1": release("1.11.1"), "1.11.2": release("1.11.2") }));
  const { lieu: place, phrase: sentence, lien: link } = await vueOn(pont);
  assert.equal(place.hidden, false);
  assert.equal(sentence(), "Brigade 1.11.1 is running — 1.11.2 is out — Download");
  assert.equal(link()?.href, apk("1.11.2"));
  // Lu à l'API de GitHub seule, sans le jeton du coffre.
  for (const { options } of reads(calls)) {
    assert.match(String(options.url), /^https:\/\/api\.github\.com\//);
    assert.equal(options.method, "GET");
    assert.equal((options.headers as Record<string, string>).Authorization, undefined);
  }
  link()?.click();
  await repos();
  assert.deepEqual(opened(calls), [apk("1.11.2")]);
  // Le pont n'ouvre que le lien de l'avis.
  assert.equal(await pont.telechargerVersion!("https://example.com/autre.apk"), false);
  assert.deepEqual(opened(calls), [apk("1.11.2")]);
  // Une seule minuterie, d'un quart d'heure, même si la vue redemande l'avis.
  await pont.avisDeVersion!();
  assert.deepEqual(intervals.map(({ ms }) => ms), [15 * 60 * 1000]);
});

test("le téléphone relit les releases tous les quarts d'heure : une version sortie app ouverte s'affiche, une lecture ratée ne dit rien", async () => {
  const releases: Record<string, ReturnType<typeof release>> = { "1.11.1": release("1.11.1") };
  let down = false;
  const answer = github(releases);
  const { pont, appels: calls, minuteries: intervals } = await phone((call) => {
    if (down && call.plugin === "CapacitorHttp") throw new Error('Unable to resolve host "api.github.com"');
    return answer(call);
  });
  const { vue, lieu: place, phrase: sentence } = await vueOn(pont);
  assert.equal(place.hidden, true);
  assert.equal(reads(calls).length, 1);
  // GitHub injoignable : rien, et aucune erreur.
  down = true;
  intervals[0]!.faire();
  await repos();
  await pont.avisDeVersion!();
  await repos();
  assert.equal(place.hidden, true);
  assert.equal(vue.element("avis").hidden, true);
  // Un quart d'heure plus tard, 1.11.2 est sortie.
  down = false;
  releases["1.11.2"] = release("1.11.2");
  intervals[0]!.faire();
  await pont.avisDeVersion!();
  await repos();
  assert.equal(sentence(), "Brigade 1.11.1 is running — 1.11.2 is out — Download");
  // GitHub qui répond mal ensuite ne retire pas la ligne, ni n'y ajoute rien.
  const before = calls.length;
  down = true;
  intervals[0]!.faire();
  await pont.avisDeVersion!();
  await repos();
  assert.ok(calls.length > before);
  assert.equal(sentence(), "Brigade 1.11.1 is running — 1.11.2 is out — Download");
});

for (const [name, releases] of [
  ["aucune version plus haute", { "1.11.0": release("1.11.0"), "1.11.1": release("1.11.1") }],
  ["une version plus haute sans .apk", { "1.11.1": release("1.11.1"), "1.11.2": release("1.11.2", false) }],
] as const) {
  test(`${name} : aucune ligne`, async () => {
    const { pont } = await phone(github(releases));
    assert.equal(await pont.avisDeVersion!(), undefined);
    const { lieu: place, lien: link } = await vueOn(pont);
    assert.equal(place.hidden, true);
    assert.equal(link(), undefined);
  });
}

test("GitHub qui refuse (403, réponse illisible) : aucune ligne, et rien ne lève", async () => {
  for (const answer of [{ status: 403, headers: {}, data: { message: "API rate limit exceeded" } }, { status: 200, headers: {}, data: "<html>" }]) {
    const { pont } = await phone(({ plugin }) => (plugin === "Pont" ? {} : answer));
    assert.equal(await pont.avisDeVersion!(), undefined);
    const { lieu: place } = await vueOn(pont);
    assert.equal(place.hidden, true);
  }
});

test("une vue posée sans version construite ne lit rien", async () => {
  const www = join(SET, "sans-version");
  poserLaVue(await demarrageDuPont(), www);
  assert.match(readFileSync(join(www, "android", "pont.js"), "utf8"), /^const VERSION = null;$/m);
  assert.match(readFileSync(join(await theVueSet(), "android", "pont.js"), "utf8"), /^const VERSION = "1\.11\.1";$/m);
});
