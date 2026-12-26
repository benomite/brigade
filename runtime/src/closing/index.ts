// Closing: the closer, the kitchen's periodic closing pass. Once enough merges reached the base, it observes the base (dead code,
// duplicated passages, drift) and opens one closing issue for the cooks to prune.
export {
  closerOf, // The closer of a project: at most once a day and never while one is open, the closing issue opened from what it observed.
} from "./closer.ts";
