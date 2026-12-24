// What an agent on a GitLab project may never run: the CLI's merge command (only the pass merges).
export const DENIED_GITLAB: readonly string[] = ["glab mr merge"];
