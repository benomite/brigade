// The kitchen's word on a ticket whose take failed (#5611): the kitchen writes it (take-failure.ts), a Ready card reads it back
// (app/src/board/kitchen-board.ts) to say the take failed and why, instead of a silent wait.
export const takeFailedText = (tries: number, max: number, reason: string): string => `The take failed (try ${tries}/${max}): ${reason}`;

// The reason of a take-failed comment; null for any other comment.
export const takeFailedReason = (body: string): string | null => /^The take failed(?: \(try \d+\/\d+\))?: ([\s\S]+)$/.exec(body.trim())?.[1]?.trim() ?? null;
