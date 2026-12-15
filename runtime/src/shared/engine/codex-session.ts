// Whether this computer is signed in to Codex: what `codex login status` says (it exits 0 when signed in), without calling the model. The
// app reads it for its prerequisites and its first launch, in Codex's place when the station cooks on Codex.
import { execFile } from "../../sans-invite.ts";

export type CodexSession = "connectee" | "absente" | "introuvable" | "inconnue";

export const sessionOfCodex = (env: NodeJS.ProcessEnv): Promise<CodexSession> =>
  new Promise((render) =>
    execFile(env.BRIGADE_CODEX_BIN || "codex", ["login", "status"], { env, timeout: 30_000, windowsHide: true }, (error) => {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      render(error === null ? "connectee" : code === "ENOENT" ? "introuvable" : typeof code === "number" ? "absente" : "inconnue");
    }),
  );

// Its piece of the newcomer's prerequisites.
export async function prerequisiteOfCodex(env: NodeJS.ProcessEnv): Promise<{ id: "codex"; name: string; state: "ready" | "missing" | "signed-out" | "unknown"; action?: { kind: "words"; words: string } }> {
  const session = await sessionOfCodex(env);
  const state = ({ connectee: "ready", introuvable: "missing", absente: "signed-out", inconnue: "unknown" } as const)[session];
  const words = session === "introuvable" ? "Install the Codex CLI (npm install -g @openai/codex)." : "Run `codex login` in a terminal, with your ChatGPT account.";
  return { id: "codex", name: "Codex", state, ...(state === "ready" ? {} : { action: { kind: "words", words } }) };
}
