export const authorizesBrigade = (ticket: string): boolean => /(^|[^\w./-])\.claude\/brigade\/[\w][\w.-]*/.test(ticket);
