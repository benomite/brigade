import { spawn } from "../shared/index.ts";
import { userInfo } from "node:os";
import { TokenMask, type LaunchResult, type LaunchMode } from "./connect.ts";
import { SYSTEMD_PATH } from "./systemd-path.ts";
import { creationFileOf } from "../engine/index.ts";

const ACCOUNT = "brigade";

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

export type Show = { afficher: (text: string) => void; delaiMuet: number };

export function run(command: string, args: string[], env: Record<string, string>, mode: LaunchMode | boolean, show?: Show): Promise<LaunchResult> {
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
