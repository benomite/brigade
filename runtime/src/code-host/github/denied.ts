// What an agent on a GitHub project may never run: the CLI's merge command (only the pass merges).
export const DENIED_GITHUB: readonly string[] = ["gh pr merge"];
