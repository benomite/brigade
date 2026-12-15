// Connecter cet ordinateur à GitHub d'un bouton (#1434) : le geste de l'app (`signInToGitHub`), lancé tel quel,
// sans terminal. Le code que `gh` donne revient à la vue ; sa page s'ouvre — par `gh` quand il attend Entrée, par
// l'app sinon ; la fin, réussie ou non, est dite. Un second clic pendant qu'il attend ne lance rien de plus.
// Contre un faux `gh` qui écrit ce que le vrai écrit, et attend qu'on le laisse finir.
// Puis (#4084) un `gh` récent ou illisible, sans terminal, jugé en quelques secondes ; et (#4511) un `gh` qui échoue, jugé par l'app.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test, type TestContext } from "node:test";
import { explainSignInFailure, failureOfGh, holdConnectionGitHub, readTheAccountGitHub, signInToGitHub, type EndOfConnection, type StartOfConnection } from "../src/account/connection-github.ts";
import { WITHOUT_POSIX } from "./helpers/posix.ts";

const directory = (t: TestContext) => {
  const created = mkdtempSync(join(tmpdir(), "brigade-app-connexion-"));
  t.after(() => rmSync(created, { recursive: true, force: true }));
  return created;
};

// Un fait, attendu : jamais une durée. La garde ne sert qu'à ce qu'un test cassé le dise.
async function until(done: () => boolean, guard = 60_000) {
  const end = Date.now() + guard;
  while (!done()) {
    if (Date.now() > end) assert.fail("le fait attendu n'est pas arrivé");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

// A stand-in program: a shell script that writes what `body` says, and exits as it says.
const program = (t: TestContext, body: string) => {
  const path = join(directory(t), "gh");
  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
};

// Rend ce que la vue recevrait, ou dit que le bouton tourne encore au bout de quelques secondes.
const inSomeSeconds = (promise: Promise<StartOfConnection>) =>
  Promise.race([promise, new Promise<never>((_, rejeter) => setTimeout(() => rejeter(new Error("le bouton tourne encore après 10 s")), 10_000))]);

// `interactif` : il attend Entrée pour ouvrir la page lui-même, et note ce qu'il a lu ; sinon, il donne l'adresse.
function oneFakeGh(t: TestContext, { interactif, code = 0, sansCode: withoutCode = false, parole = "First copy your one-time code: A1B2-C3D4" }: { interactif: boolean; code?: number; sansCode?: boolean; parole?: string }) {
  const folder = directory(t);
  const gh = join(folder, "gh");
  const page = interactif ? 'printf "Press Enter to open https://github.com/login/device in your browser... " >&2\nread ligne\necho "entree" >> "$D/lu"' : 'echo "Open this URL to continue in your web browser: https://github.com/login/device" >&2';
  const gives = withoutCode ? 'echo "error connecting to api.github.com" >&2\nexit 1' : `printf '\\033[0;33m!\\033[0m \\033[1m${parole}\\033[0m\\n' >&2\n${page}`;
  writeFileSync(gh, `#!/bin/sh\nD="${folder}"\necho "$@" >> "$D/appels"\n${gives}\nwhile [ ! -f "$D/fin" ]; do sleep 0.05; done\necho "✓ Logged in as chef" >&2\nexit ${code}\n`);
  chmodSync(gh, 0o755);
  const lines = (file: string) => (existsSync(join(folder, file)) ? readFileSync(join(folder, file), "utf8").trim().split("\n") : []);
  return { gh, appels: () => lines("appels"), lu: () => lines("lu"), finir: () => writeFileSync(join(folder, "fin"), "") };
}

function oneConnection(gh: string) {
  const openEntries: string[] = [];
  const ends: EndOfConnection[] = [];
  const connect = holdConnectionGitHub({ commande: async () => signInToGitHub(gh), env: process.env, ouvrir: (address) => openEntries.push(address), apres: (end) => ends.push(end) });
  return { connecter: connect, ouvertes: openEntries, fins: ends };
}

test("le libellé récent de `gh` (« One-time code (ABCD-1234) copied to clipboard ») est lu, la page ouverte par l'app", { skip: WITHOUT_POSIX }, async (t) => {
  const fake = oneFakeGh(t, { interactif: false, parole: "One-time code (67C7-98FD) copied to clipboard" });
  const { connecter: connect, ouvertes: openEntries } = oneConnection(fake.gh);
  assert.deepEqual(await connect(), { code: "67C7-98FD", page: "https://github.com/login/device" });
  assert.deepEqual(openEntries, ["https://github.com/login/device"]);
  fake.finir();
});

test("`gh` attend Entrée : l'app la lui donne — il ouvre la page —, le code revient sans ses couleurs ; fini, c'est dit", { skip: WITHOUT_POSIX }, async (t) => {
  const fake = oneFakeGh(t, { interactif: true });
  const { connecter: connect, ouvertes: openEntries, fins: ends } = oneConnection(fake.gh);
  assert.deepEqual(await connect(), { code: "A1B2-C3D4", page: "https://github.com/login/device" });
  assert.deepEqual(fake.appels(), [signInToGitHub(fake.gh).slice(1).join(" ")]);
  assert.deepEqual(fake.appels(), ["auth login --hostname github.com --web --git-protocol https --scopes workflow"]);
  await until(() => fake.lu().length === 1);
  assert.deepEqual(openEntries, []);
  // Un second clic pendant qu'il attend : le même code, rien de lancé de plus.
  assert.deepEqual(await connect(), { code: "A1B2-C3D4", page: "https://github.com/login/device" });
  assert.equal(fake.appels().length, 1);
  fake.finir();
  await until(() => ends.length === 1);
  assert.deepEqual(ends, [{ connecte: true }]);
});

test("`gh` sans terminal donne l'adresse : c'est l'app qui ouvre la page", { skip: WITHOUT_POSIX }, async (t) => {
  const fake = oneFakeGh(t, { interactif: false });
  const { connecter: connect, ouvertes: openEntries, fins: ends } = oneConnection(fake.gh);
  assert.deepEqual(await connect(), { code: "A1B2-C3D4", page: "https://github.com/login/device" });
  assert.deepEqual(openEntries, ["https://github.com/login/device"]);
  fake.finir();
  await until(() => ends.length === 1);
  // Fini, un clic relance.
  const relaunch = oneFakeGh(t, { interactif: false, code: 1 });
  relaunch.finir();
  const suite = oneConnection(relaunch.gh);
  assert.equal("code" in (await suite.connecter()), true);
  await until(() => suite.fins.length === 1);
  assert.deepEqual(suite.fins, [{ refus: "GitHub sign-in did not work. Try again.", nouvelEssai: true, detail: "! First copy your one-time code: A1B2-C3D4\nOpen this URL to continue in your web browser: https://github.com/login/device\n✓ Logged in as chef" }]);
});

test("un `gh` qui échoue avant de donner un code, ou absent : le refus en une phrase, le détail à part", { skip: WITHOUT_POSIX }, async (t) => {
  const fake = oneFakeGh(t, { interactif: false, sansCode: true });
  assert.deepEqual(await oneConnection(fake.gh).connecter(), { refus: "GitHub cannot be reached from this computer. Check its network connection, then try again.", nouvelEssai: true, detail: "error connecting to api.github.com" });
  const absent = join(directory(t), "gh");
  const rendered = await oneConnection(absent).connecter();
  assert.equal("refus" in rendered && rendered.refus, `The GitHub CLI (\`${absent}\`) is not installed on this computer, so brigade cannot sign you in to GitHub.`);
});

test("un `gh` récent qui formule autrement son code et sa page : le code revient et la page s'ouvre", { skip: WITHOUT_POSIX }, async (t) => {
  const gh = program(t, `echo "! Your device code is: WXYZ-5678" >&2\necho "  Go to https://github.com/login/device and enter it." >&2\nsleep 30`);
  const openEntries: string[] = [];
  const connect = holdConnectionGitHub({ commande: async () => signInToGitHub(gh), env: process.env, ouvrir: (a) => openEntries.push(a), apres: () => undefined });
  const start = await inSomeSeconds(connect());
  assert.deepEqual(start, { code: "WXYZ-5678", page: "https://github.com/login/device" });
  assert.deepEqual(openEntries, ["https://github.com/login/device"]);
});

test("un `gh` illisible qui reste en vie : un refus en une phrase, ce que `gh` a dit en détail", { skip: WITHOUT_POSIX }, async (t) => {
  const gh = program(t, `echo "Quelque chose d'inattendu: ZZZ" >&2\nsleep 30`);
  const connect = holdConnectionGitHub({ commande: async () => signInToGitHub(gh), env: process.env, ouvrir: () => undefined, apres: () => undefined });
  const start = await inSomeSeconds(connect());
  assert.ok("refus" in start, "un refus, pas une attente");
  assert.equal(start.refus.trim().split("\n").length, 1);
  assert.match(start.refus, /\.$/);
  assert.match(start.detail ?? "", /Quelque chose d'inattendu: ZZZ/);
});

test("un `gh` récent, sans terminal : le code, la page, puis la fin de la connexion, sans que personne n'ait rien tapé", { skip: WITHOUT_POSIX }, async (t) => {
  const gh = program(t, `[ -t 0 ] && exit 3\necho "! Your device code is: WXYZ-5678" >&2\necho "  Go to https://github.com/login/device and enter it." >&2\nsleep 1\necho "Logged in as chef" >&2`);
  const ends: EndOfConnection[] = [];
  const connect = holdConnectionGitHub({ commande: async () => signInToGitHub(gh), env: process.env, ouvrir: () => undefined, apres: (end) => ends.push(end) });
  const start = await inSomeSeconds(connect());
  assert.deepEqual(start, { code: "WXYZ-5678", page: "https://github.com/login/device" });
  const end = Date.now() + 15_000;
  while (ends.length === 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(ends, [{ connecte: true }]);
});

describe("a `gh` that fails, judged by the app", () => {
  const judged = (code: string | number | null, errors: string, killed = false) => failureOfGh("gh", 30_000, { code, killed, message: "Command failed" }, errors);

  test("no account is the step to take; no `gh`, no network, a limit, a timeout are causes", () => {
    assert.deepEqual(judged(4, "To get started with GitHub CLI, please run:  gh auth login"), { state: "sign-in-required" });
    assert.deepEqual(judged("ENOENT", ""), { state: "unavailable", cause: "gh-missing", link: "https://cli.github.com", detail: "Command failed" });
    assert.deepEqual(judged(1, "error connecting to api.github.com"), { state: "unavailable", cause: "network", detail: "error connecting to api.github.com" });
    assert.deepEqual(judged(1, "API rate limit exceeded"), { state: "unavailable", cause: "rate-limit", detail: "API rate limit exceeded" });
    assert.deepEqual(judged(null, "", true), { state: "unavailable", cause: "timeout", detail: "Command failed" });
    assert.deepEqual(judged(1, "HTTP 500: boom"), { state: "unavailable", cause: "github", detail: "HTTP 500: boom" });
  });

  test("the sign-in is `gh auth login` in the browser, over HTTPS", () => {
    assert.deepEqual(signInToGitHub("gh"), ["gh", "auth", "login", "--hostname", "github.com", "--web", "--git-protocol", "https", "--scopes", "workflow"]);
  });

  test("the account is read with the app's own judgment when the main process passes none", { skip: WITHOUT_POSIX }, async (t) => {
    const signedOut = program(t, "echo 'To get started with GitHub CLI, please run:  gh auth login' >&2\nexit 4");
    assert.deepEqual(await readTheAccountGitHub({ gh: signedOut, env: process.env }), { nonConnecte: true });
    const offline = program(t, "echo 'error connecting to api.github.com' >&2\nexit 1");
    const readOne = await readTheAccountGitHub({ gh: offline, env: process.env });
    assert.ok("refus" in readOne && /cannot be reached/.test(readOne.refus));
  });
});


test("a `gh` exiting 1 with HTTP 503 says GitHub is not answering and offers Try again; a refused sign-in has its own sentence; no sentence shows `code 1` or `HTTP`", { skip: WITHOUT_POSIX }, async (t) => {
  const down = await oneConnection(program(t, `echo "HTTP 503: Service Unavailable (https://github.com/login/device/code)" >&2\nexit 1`)).connecter();
  assert.deepEqual(down, { refus: "GitHub is not answering right now. Try again in a minute.", nouvelEssai: true, detail: "HTTP 503: Service Unavailable (https://github.com/login/device/code)" });
  const refused = await oneConnection(program(t, `echo "access_denied" >&2\nexit 1`)).connecter();
  assert.ok("refus" in refused);
  assert.equal(refused.refus, "GitHub sign-in was refused or cancelled. Try again, and accept it on the GitHub page.");
  for (const said of ["HTTP 503", "access_denied", "error connecting to api.github.com", "boom", ""]) {
    for (const signal of [null, "SIGTERM"]) {
      const { refus } = explainSignInFailure(said, signal);
      assert.doesNotMatch(refus, /code 1|HTTP/);
    }
  }
});
