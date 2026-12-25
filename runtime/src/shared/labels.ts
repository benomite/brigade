// The labels the kitchen keeps its state in. The app reads the same labels from GitHub, so they live in the shared folder.
export const LABELS = {
  ready: "fire", taken: "taken", inPass: "in-pass", parked: "parked", parkedChef: "parked:chef",
  // Beside `parked:chef`: the pass approved its pull request, which waits for the chef's merge.
  approved: "approved",
  // After a merge that changed screens whose proof was made: the chef may look at them; nothing waits for it.
  look: "look:chef",
  idea: "idea", epic: "epic", human: "human",
} as const;
