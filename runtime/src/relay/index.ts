// The relay: the process that carries an agent in place of the kitchen, so it outlives the kitchen (`relais.ts`, launched for each
// agent), and the masks that hide secrets and credentials in all an agent says before anything keeps or publishes it.
export {
  signalerLArbre as signalTree, // Sends a signal to a process and all it launched; resolves once they are dead.
} from "./arbre.ts";
export {
  masquerIdentifiants as maskCredentials, // A text with whatever has the shape of a Claude credential, or a held token, masked.
  retenirJeton as holdToken, // Holds a token's value: from then on it is masked in every text kept or published.
} from "./identifiants.ts";
export {
  lignesMasquees as maskedLines, // Masks a stream line by line, so a value cut between two chunks never escapes the mask.
} from "./lignes-masquees.ts";
export {
  masqueDesSecrets as secretsMask, // Masks each secret's value by its name (`[secret:<name>]`) in a text.
} from "./masque.ts";
export type {
  ConsigneDuRelais as RelayInstruction, // What the kitchen hands the relay on its input, in one JSON line: the agent's launch and its secrets.
  FinDuRelais as RelayEnd, // What the relay writes when the agent is dead: its code, signal, error and masks.
} from "./relais.ts";
