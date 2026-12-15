import { execFile } from "node:child_process";
import { bodyRead, DELAY_MS, type CallGitHub } from "./board/client.ts";

// Le `GET` de l'API de GitHub par le `gh` du poste — son compte, son jeton, son réseau. Un refus de GitHub est une réponse (son code, son
// corps) ; un `gh` absent, arrêté ou sans code HTTP lève. La lecture de ce qui attend le chef fait plusieurs vagues d'appels : tous
// partagent une échéance, `delaiMs` après la création de l'appel, et un appel qui la passe lève comme un GitHub muet.
export function callByGh(gh: string, delayMs: number = DELAY_MS): CallGitHub {
  const deadline = Date.now() + delayMs;
  const silent = () => new Error(`no answer in ${Math.round(delayMs / 1000)} s`);
  return (path) =>
    new Promise((resolve, rejeter) => {
      const remains = deadline - Date.now();
      if (remains <= 0) return rejeter(silent());
      execFile(gh, ["api", path.replace(/^\//, "")], { windowsHide: true, timeout: remains, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" } }, (error, output, errors) => {
        if (error === null) return resolve({ status: 200, data: bodyRead(output) });
        const http = /\(HTTP (\d{3})\)/.exec(errors)?.[1];
        if (http !== undefined) return resolve({ status: Number(http), data: bodyRead(output) });
        if (error.killed === true) return rejeter(silent());
        if ((error as { code?: unknown }).code === "ENOENT") return rejeter(new Error(`\`${gh}\` is not on this computer`));
        rejeter(new Error(errors.trim().split("\n").at(-1) || error.message));
      });
    });
}
