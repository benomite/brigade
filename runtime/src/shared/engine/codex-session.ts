// Whether this computer is signed in to Codex: what `codex login status` says (it exits 0 when signed in), without calling the model. The
// app reads it for its prerequisites and its first launch, in Codex's place when the station cooks on Codex.
import { execFile } from "../sans-invite.ts";

export type CodexSession = "connectee" | "absente" | "introuvable" | "inconnue";

export const sessionOfCodex = (env: NodeJS.ProcessEnv): Promise<CodexSession> =>
  new Promise((render) =>
    execFile(env.BRIGADE_CODEX_BIN || "codex", ["login", "status"], { env, timeout: 30_000, windowsHide: true }, (error) => {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      render(error === null ? "connectee" : code === "ENOENT" ? "introuvable" : typeof code === "number" ? "absente" : "inconnue");
    }),
  );

