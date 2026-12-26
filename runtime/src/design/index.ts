// Design: the review a human judges and the proof the pass makes for it. A delivery that changes what a review covers gets its
// proof (the project's tool run on the base and on the head, the screens that differ), then is merged, or asked of its judge.
export {
  capturesGate, // What the pass is told of a delivery's proof, or null when the delivery was refused and no pass judges it.
  proofRefusals, // A refusal that cites the kitchen's own proof as missing: the pass judges again, told so, with no try counted.
  sketchesDelivery, // A cook's `SKETCHES:` delivery, checked in the clone and kept to be published as sketches.
} from "./captures.ts";
export {
  inert, // A Brigade marker in a text an agent wrote, made inert: it shows, and never counts.
  mergeOrAsk, // A delivery the pass approved: merged, unless a review held by a human covers it and its judge has not approved this change.
  onChefAnswer, // A ticket its judge answered: merged, or back to a cook with the judge's words.
  type ChefKitchen, // What the chef's approval needs of the kitchen: its gestures, git, clone, settings and log.
} from "./chef-approval.ts";
export {
  PROOF_DIR, // The folder a proof tool draws in: `.brigade-proof`.
  proofAgain, // A card waiting for the chef whose proof could not be made goes back to the pass, which makes it again.
  proofMaker, // Makes a delivery's proof before the pass, in the background; the review is held until it ends.
  type ProofRun, // Runs a proof tool in a folder, in the agents' sandbox: null when it ran, else why not.
} from "./proof.ts";
export {
  changesSettings, // Whether a delivery changes `.brigade/kitchen.json`: the one that may repair a file the kitchen cannot read.
  saySettingsHold, // Says once on a ticket that its pass waits for an unreadable `.brigade/kitchen.json`.
  watchSettings, // Reads `.brigade/kitchen.json` on the base at each turn; unreadable, nothing is judged or merged.
} from "./settings-of-base.ts";
