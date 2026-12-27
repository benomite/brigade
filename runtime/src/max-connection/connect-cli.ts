import { spawn } from "../shared/index.ts";
import { accessSync, chmodSync, constants, existsSync, lstatSync, mkdirSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { inProcess, Output, type Call, SYSTEMD_PATH, connectMax, ConnectionNotMade, TokenMask, type LaunchResult, type LaunchMode } from "./index.ts";
import { TOKEN_FILE_VARIABLE, creationFileOf } from "../engine/index.ts";

const ACCOUNT = "brigade";
const SUCCESS = 0, FAILURE = 1, REFUSAL = 2;

export type Machine = {
  compte: string;
  jeton: string;
  creation: string;
  environnement: string;
  redemarrer: () => Promise<LaunchResult>;
  path: string;
  lien: string;
  installeur: string;
  home: (account: string) => Promise<string | null>;
  root: () => boolean;
  utilisateur: () => string;
  afficher: (text: string) => void;
  delaiMuet: number;
};

export const SERVER: Machine = {
  compte: ACCOUNT,
  jeton: "/etc/brigade/claude-token",
  creation: creationFileOf("/etc/brigade/claude-token"),
  environnement: "/etc/brigade/jeton.env",
  redemarrer: () => run("systemctl", ["restart", "brigade-station.service"], { PATH: SYSTEMD_PATH }, false),
  path: SYSTEMD_PATH,
  lien: "/usr/local/bin/claude",
  installeur: "curl -fsSL https://claude.ai/install.sh | bash",
  home: async (account) => {
    const { code, sortie: output } = await run("getent", ["passwd", account], {}, false);
    return code === 0 ? (output.trim().split(":")[5] ?? null) || null : null;
  },
  root: () => process.getuid?.() === 0,
  utilisateur: () => userInfo().username,
  afficher: (text) => void process.stdout.write(text),
  delaiMuet: 3 * 60_000,
};

type Show = { afficher: (text: string) => void; delaiMuet: number };

function run(command: string, args: string[], env: Record<string, string>, mode: LaunchMode | boolean, show?: Show): Promise<LaunchResult> {
  return new Promise((resolve) => {
    const inherited = mode === true || mode === "herite";
    const child = spawn(command, args, { env, stdio: inherited ? "inherit" : mode === "affiche" ? ["inherit", "pipe", "pipe"] : ["ignore", "pipe", "pipe"] });
    let output = "", silent = false;
    const mask = mode === "affiche" && show ? new TokenMask() : null;
    const timer = mask && show ? setTimeout(() => ((silent = true), child.kill("SIGTERM")), show.delaiMuet) : null;
    const read = (block: Buffer) => {
      if (timer) clearTimeout(timer);
      const text = block.toString();
      output += text;
      const visible = mask?.passer(text);
      if (visible) show?.afficher(visible);
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.on("error", (error: NodeJS.ErrnoException) => {
      if (timer) clearTimeout(timer);
      resolve({ code: error.code === "ENOENT" ? 127 : 126, sortie: `${output}${error.message}` });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      const remains = mask?.fin();
      if (remains) show?.afficher(remains);
      resolve(silent ? { code, sortie: output, muet: silent } : { code, sortie: output });
    });
  });
}

function inPath(name: string, path: string): string | null {
  for (const directory of path.split(delimiter)) {
    const candidate = join(directory, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {}
  }
  return null;
}

export async function principal({ args, dire: tell, redire }: Call, machine: Machine = SERVER): Promise<void> {
  const refuse = (reason: string): never => {
    redire(`brigade : connexion Max refusée — ${reason}`);
    throw new Output(REFUSAL);
  };
  if (args.length > 0) refuse(`argument inconnu « ${args[0]} » — l'étape n'en prend aucun`);
  const root = machine.root();
  if (!root && machine.utilisateur() !== machine.compte) refuse(`elle se fait en root (sudo), ou sous le compte ${machine.compte} : c'est lui qui porte la connexion Max de la station`);
  const home = (await machine.home(machine.compte)) ?? refuse(`le compte ${machine.compte} n'existe pas — la station est-elle installée ?`);

  const env = { HOME: home, PATH: machine.path, LANG: "C.UTF-8" };
  const launch = (command: string, arguments_: string[], mode: LaunchMode) =>
    root
      ? run("runuser", ["-u", machine.compte, "--", "env", "-i", ...Object.entries(env).map(([name, value]) => `${name}=${value}`), command, ...arguments_], { PATH: SYSTEMD_PATH }, mode, machine)
      : run(command, arguments_, env, mode, machine);

  const tidy = async (token: string, creation: string) => {
    try {
      mkdirSync(dirname(machine.jeton), { recursive: true, mode: 0o750 });
      const set = (file: string, content: string, mode: number) => {
        writeFileSync(file, content, { mode });
        chmodSync(file, mode);
      };
      set(machine.jeton, `${token}\n`, 0o600);
      set(machine.creation, `${creation}\n`, 0o644);
      set(machine.environnement, `${TOKEN_FILE_VARIABLE}=${machine.jeton}\n`, 0o644);
      if (root) {
        const chown = await run("chown", [`${machine.compte}:`, dirname(machine.jeton), machine.jeton, machine.creation], { PATH: SYSTEMD_PATH }, false);
        if (chown.code !== 0) throw new Error(`chown a rendu ${chown.code ?? "un signal"} — ${lastLine(chown.sortie)}`);
        const relaunch = await machine.redemarrer();
        if (relaunch.code !== 0) throw new Error(`la station ne redémarre pas (code ${relaunch.code ?? "signal"}) — ${lastLine(relaunch.sortie)}`);
      }
    } catch (error) {
      throw new ConnectionNotMade(`le jeton ne se range pas dans ${machine.jeton} — ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  try {
    if (inPath("claude", machine.path) === null) {
      const local = join(home, ".local/bin/claude");
      if (!root) throw new ConnectionNotMade(`\`claude\` n'est pas dans le PATH des unités de la station (${machine.path}) : en root, l'étape l'y pose`);
      if (!existsSync(local)) {
        tell(`installation de \`claude\` sous le compte ${machine.compte}, par l'installeur officiel`);
        const installs = await launch("bash", ["-c", machine.installeur], "herite");
        if (installs.code !== 0 || !existsSync(local)) throw new ConnectionNotMade(`l'installeur de \`claude\` a échoué (code ${installs.code ?? "signal"}) — sa sortie est au-dessus`);
      }
      try {
        if (lstatSync(machine.lien, { throwIfNoEntry: false })?.isSymbolicLink()) unlinkSync(machine.lien);
        symlinkSync(local, machine.lien);
      } catch (error) {
        throw new ConnectionNotMade(`\`claude\` ne se relie pas dans ${machine.lien} — ${error instanceof Error ? error.message : String(error)}`);
      }
      tell(`\`claude\` relié dans le PATH des unités : ${machine.lien} → ${local}`);
    }

    await connectMax({ lancer: launch, claude: "claude", jetonRange: () => Boolean(statSync(machine.jeton, { throwIfNoEntry: false })?.size), ranger: tidy, dire: tell });
    throw new Output(SUCCESS);
  } catch (error) {
    if (!(error instanceof ConnectionNotMade)) throw error;
    redire(`brigade : connexion Max non faite — ${error.message}`);
    throw new Output(FAILURE);
  }
}

const lastLine = (output: string) => output.trim().split("\n").findLast((line) => line.trim() !== "")?.trim() ?? "";

if (import.meta.main) await inProcess((call) => principal(call));
