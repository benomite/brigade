import { spawn } from "../../shared/index.ts";
import { mkdirSync } from "node:fs";
import { userInfo } from "node:os";
import { inProcess, Output, type Call, SYSTEMD_PATH } from "../../max-connection/index.ts";
import { CODEX_HOME_VARIABLE, signInToCodex, SignInNotDone, type Launcher } from "./sign-in.ts";

const ACCOUNT = "brigade";
const FOLDER = "/var/lib/brigade-codex";

export type Machine = { compte: string; dossier: string; root: () => boolean; utilisateur: () => string; launch: (root: boolean, account: string) => Launcher; chown: (account: string, folder: string) => Promise<{ code: number | null; output: string }> };

const launchFor = (root: boolean, account: string): Launcher => (command, args, env, entry) =>
  new Promise((resolve) => {
    const [cmd, argv] = root ? ["runuser", ["-u", account, "--", "env", "-i", `PATH=${SYSTEMD_PATH}`, ...Object.entries(env).map(([n, v]) => `${n}=${v}`), command, ...args]] as const : [command, args] as const;
    const child = spawn(cmd, [...argv], { env: root ? { PATH: SYSTEMD_PATH } : { ...process.env, ...env }, stdio: [entry === undefined ? "inherit" : "pipe", "pipe", "pipe"] });
    let output = "";
    const read = (block: Buffer) => {
      output += block.toString();
      if (entry === undefined) process.stdout.write(block);
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    if (entry !== undefined) child.stdin?.end(entry);
    child.on("error", (error: NodeJS.ErrnoException) => resolve({ code: error.code === "ENOENT" ? 127 : 126, output: `${output}${error.message}` }));
    child.on("close", (code) => resolve({ code, output }));
  });

const chownFor = (account: string, folder: string) =>
  new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn("chown", [`${account}:`, folder], { env: { PATH: SYSTEMD_PATH }, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout?.on("data", (block: Buffer) => (output += block.toString()));
    child.stderr?.on("data", (block: Buffer) => (output += block.toString()));
    child.on("error", (error) => resolve({ code: 126, output: error.message }));
    child.on("close", (code) => resolve({ code, output }));
  });

export const SERVER: Machine = { compte: ACCOUNT, dossier: FOLDER, root: () => process.getuid?.() === 0, utilisateur: () => userInfo().username, launch: launchFor, chown: chownFor };

async function readKey(read: () => Promise<string>): Promise<string> {
  return (await read()).trim();
}

export async function principal({ args, env, dire: tell, redire }: Call, machine: Machine = SERVER, readEntry: () => Promise<string> = async () => {
  let text = "";
  for await (const block of process.stdin) text += block;
  return text;
}): Promise<void> {
  const refuse = (reason: string): never => {
    redire(`brigade : connexion Codex refusée — ${reason}`);
    throw new Output(2);
  };
  const withKey = args[0] === "--with-api-key";
  if (args.length > (withKey ? 1 : 0)) refuse(`argument inconnu « ${args[withKey ? 1 : 0]} » — seul --with-api-key est admis`);
  const root = machine.root();
  if (!root && machine.utilisateur() !== machine.compte) refuse(`elle se fait en root (sudo), ou sous le compte ${machine.compte} : c'est lui qui porte la connexion Codex de la station`);
  const key = withKey ? await readKey(readEntry) : undefined;
  if (withKey && !key) refuse("aucune clé OpenAI sur l'entrée standard");
  const folder = env[CODEX_HOME_VARIABLE] || machine.dossier;
  if (root) {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const chown = await machine.chown(machine.compte, folder);
    if (chown.code !== 0) {
      redire(`brigade : connexion Codex non faite — chown a rendu ${chown.code ?? "un signal"} — ${chown.output.trim().split("\n").pop() ?? ""}`);
      throw new Output(1);
    }
  }
  try {
    await signInToCodex({ launch: machine.launch(root, machine.compte), codex: "codex", folder, ...(key ? { key } : {}), say: tell });
  } catch (error) {
    if (!(error instanceof SignInNotDone)) throw error;
    redire(`brigade : connexion Codex non faite — ${error.message}`);
    throw new Output(1);
  }
  throw new Output(0);
}

if (import.meta.main) await inProcess((call) => principal(call));
