// Ce que joue la commande de parking du second (parking.ts) : les deux mêmes fonctions que les boutons de l'app — `parquer`
// (vue/wait/wait-github.ts) et `deparquer` (actions-github.ts) —, écrites sur l'issue du ticket, sur tout dépôt
// GitHub, sans commande ni shell de la box, par le jeton du `gh` de ce poste. Un ticket parqué ou déparqué par le second
// est donc dans l'état exact où l'app le met. Les mots de la commande, ses vérifications et ses codes de sortie sont ceux de la
// station (runtime/src/shared/second/parking-command.ts) : seul ce qui écrit sur le ticket diffère.
import { unpark } from "../actions-github.ts";
import type { ClientOfThePriority } from "../priority.ts";
import { park } from "../vue/wait/wait-github.ts";
import { playParking, type World as Shared } from "../../../runtime/src/shared/second/parking-command.ts";
export { context } from "../../../runtime/src/shared/second/parking-command.ts";

// Ce que la commande touche : le client GitHub du poste, le jour du poste — qui borne la date —, et ses deux sorties.
// `clientGitLab` : le client de gitlab.com, pour un projet dont les tickets y sont (`--gitlab`, que le crochet donne au second).
export type World = { client: ClientOfThePriority; clientGitLab?: ClientOfThePriority; aujourdhui: Date; dire: (line: string) => void; redire: (line: string) => void };

// Joue le geste que les mots nomment ; rend le code de sortie.
export function principal(all: readonly string[], { client: clientGitHub, clientGitLab, aujourdhui: today, dire: tell, redire }: World): Promise<number> {
  const clientOf = (gitlab: boolean) => (gitlab ? clientGitLab : clientGitHub);
  const world: Shared = {
    park: (gitlab, repository, ticket, input, day) => { const client = clientOf(gitlab); return client === undefined ? null : park(repository, ticket, input, day, client); },
    unpark: (gitlab, repository, ticket) => { const client = clientOf(gitlab); return client === undefined ? null : unpark(repository, ticket, client); },
    today,
    tell,
    retell: redire,
  };
  return playParking(all, world);
}
