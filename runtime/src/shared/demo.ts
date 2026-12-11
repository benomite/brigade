// Les types du suivi du ticket de démonstration, lus par la vue et par le main.
export type Step = "queued" | "cooking" | "pr-open" | "ready" | "merged";
export type Followed = { state: "followed"; step: Step; pr?: number } | { state: "failed"; reason: string };
