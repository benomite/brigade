export const TOKEN_ROLES = ["cook", "pass", "manager", "supervisor", "closer"] as const;
export type TokenRole = (typeof TOKEN_ROLES)[number];
export type PeriodOfTokens = { roles: Record<TokenRole, number>; noTicket: Record<TokenRole, number>; total: number; work: { merged: number; sentBack: number; reworked: number } };
