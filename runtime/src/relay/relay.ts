import { spawn, type ChildProcess, attempt, writeWhole } from "../shared/index.ts";
import { signalTree, maskCredentials, maskedLines, secretsMask } from "./index.ts";
import { createWriteStream, realpathSync, rmSync, type WriteStream } from "node:fs";
import { basename, dirname } from "node:path";
import type { Readable } from "node:stream";
import { ENGINES } from "../engine/index.ts";

export type RelayInstruction = {
  commande: string;
  args: string[];
  entree?: string;
  cwd?: string;
  env: NodeJS.ProcessEnv;
  flux: string;
  pid: string;
  fin: string;
  secrets: Record<string, string>;
  graceMs: number;
  temporaire?: string;
};

export type RelayEnd = { code: number | null; signal: string | null; erreur: string | null; masques: number };

function relay(instruction: RelayInstruction): void {
  for (const one of ENGINES) one.retainCredential(instruction.env);
  const maskSecrets = Object.keys(instruction.secrets).length === 0 ? null : secretsMask(instruction.secrets);
  let masked = 0;
  const mask = (text: string) => {
    const readOne = maskCredentials(maskSecrets?.(text) ?? text);
    masked += readOne.masques;
    return readOne.texte;
  };

  let child: ChildProcess | null = null;
  let dead = false;
  let grace: NodeJS.Timeout | undefined;
  let launch = Date.now();
  const sendSignal = (signal: NodeJS.Signals): Promise<void> => (dead || child?.pid === undefined ? Promise.resolve() : signalTree(child.pid, signal, { depuis: launch }));
  let stopRequest = false;
  const stop = () => {
    if (stopRequest) return;
    stopRequest = true;
    void sendSignal("SIGTERM");
    grace = setTimeout(() => void sendSignal("SIGKILL"), instruction.graceMs);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", () => {});
  process.on("SIGHUP", () => {});

  const finish = (end: Omit<RelayEnd, "masques">) => {
    const { temporaire: temporary = "" } = instruction;
    if (basename(dirname(temporary)) === "brigade-cc" && attempt(() => realpathSync(dirname(temporary)), null) === dirname(temporary)) attempt(() => rmSync(temporary, { recursive: true, force: true }), undefined);
    try {
      writeWhole(instruction.fin, JSON.stringify({ ...end, masques: masked }));
    } catch {}
    process.exit(0);
  };

  try {
    launch = Date.now();
    child = spawn(instruction.commande, instruction.args, {
      cwd: instruction.cwd,
      env: instruction.env,
      detached: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin?.on("error", () => {});
    child.stdin?.end(instruction.entree);
  } catch (error) {
    finish({ code: null, signal: null, erreur: error instanceof Error ? error.message : String(error) });
    return;
  }
  const launches = child;
  if (launches.pid !== undefined) {
    try {
      writeWhole(instruction.pid, String(launches.pid));
    } catch {}
  }

  const files = [createWriteStream(instruction.flux, { flags: "a" }), createWriteStream(`${instruction.flux}.stderr`, { flags: "a" })] as const;
  const keep = (pipe: Readable, file: WriteStream) => {
    file.on("error", () => {});
    const lines = maskedLines(mask, (text) => void (file.writable && file.write(text)));
    let finished = false;
    const close = () => {
      if (!finished) (finished = true, lines.vider(), file.end());
    };
    pipe.on("data", (piece: Buffer) => lines.recevoir(piece));
    pipe.on("end", close);
    return close;
  };
  const close = [keep(launches.stdout as Readable, files[0]), keep(launches.stderr as Readable, files[1])];

  const conclude = (code: number | null, signal: string | null, error: string | null) => {
    if (dead) return;
    const cleaned = sendSignal("SIGKILL");
    dead = true;
    clearTimeout(grace);
    let expected = files.length + 1;
    let safetyTimer: NodeJS.Timeout | undefined;
    const oneLess = () => {
      if (--expected > 0) return;
      clearTimeout(safetyTimer);
      finish({ code, signal, erreur: error });
    };
    safetyTimer = setTimeout(() => {
      launches.stdout?.destroy();
      launches.stderr?.destroy();
      for (const file of close) file();
    }, instruction.graceMs);
    void cleaned.then(oneLess);
    for (const file of files) {
      if (file.closed) oneLess();
      else file.once("close", oneLess);
    }
  };
  launches.once("error", (error) => conclude(null, null, error.message));
  launches.once("exit", (code, signal) => conclude(code, signal, null));
}

if (import.meta.main) {
  const pieces: Buffer[] = [];
  process.stdin.on("data", (piece: Buffer) => pieces.push(piece));
  process.stdin.on("end", () => relay(JSON.parse(Buffer.concat(pieces).toString("utf8")) as RelayInstruction));
}
