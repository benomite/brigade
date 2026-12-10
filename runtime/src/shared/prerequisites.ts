// Le geste d'une pièce qui manque : une page à ouvrir, un geste que l'app lance (l'id que la vue appelle), ou les mots de ce qu'il faut faire.
export type ActionOfPrerequisite = { kind: "install"; page: string; label: string } | { kind: "app"; id: "github-sign-in" | "claude-login"; label: string } | { kind: "words"; words: string };
export type StateOfPrerequisite = {
  id: "git" | "gh" | "claude";
  name: string;
  state: "ready" | "missing" | "signed-out" | "unknown";
  // Le compte GitHub connecté, pour `gh`.
  login?: string;
  detail?: string;
  action?: ActionOfPrerequisite;
};
export type Prerequisites = { ready: boolean; items: StateOfPrerequisite[] };
export type ResultOfClaudeLogin = { state: "logged-in" } | { state: "cancelled" } | { state: "failed"; reason: string; detail?: string };
