// La commande de parking du second : parquer et déparquer un ticket sur son issue, sur tout dépôt GitHub, sans
// commande ni shell de la box, par les deux mêmes fonctions que les boutons de l'app (action-of-parking.ts) et le jeton du
// `gh` de ce poste. Le second la lance sous la forme que son début de session lui donne :
//   node parking.ts park <owner>/<repo>#<n> --who <who> --what <what> --until <YYYY-MM-DD>
//   node parking.ts unpark <owner>/<repo>#<n>
// Le crochet de son début de session la joue aussi (`context <depot>`, hook-of-parking.ts) : il en rend la forme
// exacte, et sort toujours en 0 — il ne bloque jamais la session.
import { clientOfThePriority, sendByFetch } from "../priority.ts";
import { clientGitHub, byFetch } from "../account/board/client.ts";
import { tokenOfGh } from "../account/board/token-gh.ts";
import { clientGitLab, tokenOfGlab } from "../account/board/client-gitlab.ts";
import { EVENT } from "../../../runtime/src/shared/second/hook-of-the-file.ts";
import { context, principal } from "./action-of-parking.ts";

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args[0] === "context") {
    try {
      process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: EVENT, additionalContext: context(args[1] ?? "", process.execPath, import.meta.filename, undefined, args[2]) } })}\n`);
    } catch {}
    process.exit(0);
  }
  const token = tokenOfGh({ gh: process.env.BRIGADE_GH_BIN || "gh", delaiMs: 10_000 });
  const client = clientOfThePriority({ jeton: token, appeler: clientGitHub({ jeton: token, envoyer: byFetch() }), envoyer: sendByFetch() });
  const tokenGitLab = tokenOfGlab({ glab: process.env.BRIGADE_GLAB_BIN || "glab", delaiMs: 10_000 });
  const clientOfGitLab = clientOfThePriority({ jeton: tokenGitLab, appeler: clientGitLab({ jeton: tokenGitLab, envoyer: byFetch() }), envoyer: sendByFetch(), provider: "gitlab" });
  process.exitCode = await principal(args, { client, clientGitLab: clientOfGitLab, aujourdhui: new Date(), dire: (line) => console.log(line), redire: (line) => console.error(line) });
}
