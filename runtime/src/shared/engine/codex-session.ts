import { execFile } from "../sans-invite.ts";

export type CodexSession = "connectee" | "absente" | "introuvable" | "inconnue";

export const sessionOfCodex = (env: NodeJS.ProcessEnv): Promise<CodexSession> =>
  new Promise((render) =>
    execFile(env.BRIGADE_CODEX_BIN || "codex", ["login", "status"], { env, timeout: 30_000, windowsHide: true }, (error) => {
      const code = (error as NodeJS.ErrnoException | null)?.code;
      render(error === null ? "connectee" : code === "ENOENT" ? "introuvable" : typeof code === "number" ? "absente" : "inconnue");
    }),
  );

export async function prerequisiteOfCodex(env: NodeJS.ProcessEnv): Promise<{ id: "codex"; name: string; state: "ready" | "missing" | "signed-out" | "unknown"; action?: { kind: "words"; words: string } }> {
  const session = await sessionOfCodex(env);
  const state = ({ connectee: "ready", introuvable: "missing", absente: "signed-out", inconnue: "unknown" } as const)[session];
  const words = session === "introuvable" ? "Install the Codex CLI (npm install -g @openai/codex)." : "Run `codex login` in a terminal, with your ChatGPT account.";
  return { id: "codex", name: "Codex", state, ...(state === "ready" ? {} : { action: { kind: "words", words } }) };
}
