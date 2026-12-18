// Whether a ticket authorizes its cook to write the project's own kitchen files, `.claude/brigade/<file>` (`worktree-setup.sh`,
// `gates.sh`): the ticket names such a file by its path. Only that folder opens (`crochet-brigade.ts`); settings, hooks and skills
// under `.claude/` stay protected.
export const authorizesBrigade = (ticket: string): boolean => /(^|[^\w./-])\.claude\/brigade\/[\w][\w.-]*/.test(ticket);
