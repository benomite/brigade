// The Codex sign-in step of a server station, beside the Max one (`connexion-max/connecter-cli.ts`), run by
// `deploy/installer-station.sh` when the station is to cook on Codex (`BRIGADE_STATION_CODEX=1`), and replayed to sign in again:
//
//   sudo /usr/lib/brigade-station/node/bin/node /usr/lib/brigade-station/runtime/src/engine/codex/connect-cli.ts [--with-api-key]
//
// Without argument: the ChatGPT subscription (the device flow of `codex login`, its link shown). With `--with-api-key`: an
// OpenAI key, read on the standard input, never on the command line. As root it runs `codex` under the station's account.
//
// Exit codes: 0 signed in (or already), 1 sign-in not done (said in a line), 2 refused (not root nor the station's account, or an argument).
import { spawn } from "../../shared/sans-invite.ts";
import { mkdirSync } from "node:fs";
import { userInfo } from "node:os";
import { enProcess, Sortie, type Appel } from "../../appel.ts";
import { SYSTEMD_PATH } from "../../systemd-path.ts";
import { CODEX_HOME_VARIABLE, signInToCodex, SignInNotDone, type Launcher } from "./sign-in.ts";

const COMPTE = "brigade";
const DOSSIER = "/var/lib/brigade-codex";

export type Machine = { compte: string; dossier: string; root: () => boolean; utilisateur: () => string; launch: (root: boolean, compte: string) => Launcher; chown: (compte: string, folder: string) => Promise<{ code: number | null; output: string }> };

// Runs a command (under the station's account when root), shows what it says, and keeps it; a missing binary is 127, as a shell says it.
const launchFor = (root: boolean, compte: string): Launcher => (commande, args, env, entree) =>
  new Promise((resoudre) => {
    const [cmd, argv] = root ? ["runuser", ["-u", compte, "--", "env", "-i", `PATH=${SYSTEMD_PATH}`, ...Object.entries(env).map(([n, v]) => `${n}=${v}`), commande, ...args]] as const : [commande, args] as const;
    const enfant = spawn(cmd, [...argv], { env: root ? { PATH: SYSTEMD_PATH } : { ...process.env, ...env }, stdio: [entree === undefined ? "inherit" : "pipe", "pipe", "pipe"] });
    let output = "";
    const lire = (bloc: Buffer) => {
      output += bloc.toString();
      if (entree === undefined) process.stdout.write(bloc);
    };
    enfant.stdout?.on("data", lire);
    enfant.stderr?.on("data", lire);
    if (entree !== undefined) enfant.stdin?.end(entree);
    enfant.on("error", (erreur: NodeJS.ErrnoException) => resoudre({ code: erreur.code === "ENOENT" ? 127 : 126, output: `${output}${erreur.message}` }));
    enfant.on("close", (code) => resoudre({ code, output }));
  });

// Gives the folder to the station's account, so that `codex` run under it can write its credential there.
const chownFor = (compte: string, folder: string) =>
  new Promise<{ code: number | null; output: string }>((resoudre) => {
    const enfant = spawn("chown", [`${compte}:`, folder], { env: { PATH: SYSTEMD_PATH }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    enfant.stdout?.on("data", (bloc: Buffer) => (output += bloc.toString()));
    enfant.stderr?.on("data", (bloc: Buffer) => (output += bloc.toString()));
    enfant.on("error", (erreur) => resoudre({ code: 126, output: erreur.message }));
    enfant.on("close", (code) => resoudre({ code, output }));
  });

export const SERVER: Machine = { compte: COMPTE, dossier: DOSSIER, root: () => process.getuid?.() === 0, utilisateur: () => userInfo().username, launch: launchFor, chown: chownFor };

async function lireLaCle(lire: () => Promise<string>): Promise<string> {
  return (await lire()).trim();
}

export async function principal({ args, env, dire, redire }: Appel, machine: Machine = SERVER, lireEntree: () => Promise<string> = async () => {
  let texte = "";
  for await (const bloc of process.stdin) texte += bloc;
  return texte;
}): Promise<void> {
  const refuser = (motif: string): never => {
    redire(`brigade : connexion Codex refusée — ${motif}`);
    throw new Sortie(2);
  };
  const avecCle = args[0] === "--with-api-key";
  if (args.length > (avecCle ? 1 : 0)) refuser(`argument inconnu « ${args[avecCle ? 1 : 0]} » — seul --with-api-key est admis`);
  const root = machine.root();
  if (!root && machine.utilisateur() !== machine.compte) refuser(`elle se fait en root (sudo), ou sous le compte ${machine.compte} : c'est lui qui porte la connexion Codex de la station`);
  const key = avecCle ? await lireLaCle(lireEntree) : undefined;
  if (avecCle && !key) refuser("aucune clé OpenAI sur l'entrée standard");
  const folder = env[CODEX_HOME_VARIABLE] || machine.dossier;
  if (root) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const chown = await machine.chown(machine.compte, folder);
    if (chown.code !== 0) {
      redire(`brigade : connexion Codex non faite — chown a rendu ${chown.code ?? "un signal"} — ${chown.output.trim().split("\n").pop() ?? ""}`);
      throw new Sortie(1);
    }
  }
  try {
    await signInToCodex({ launch: machine.launch(root, machine.compte), codex: "codex", folder, ...(key ? { key } : {}), say: dire });
  } catch (erreur) {
    if (!(erreur instanceof SignInNotDone)) throw erreur;
    redire(`brigade : connexion Codex non faite — ${erreur.message}`);
    throw new Sortie(1);
  }
  throw new Sortie(0);
}

if (import.meta.main) await enProcess((appel) => principal(appel));
