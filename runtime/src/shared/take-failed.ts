export const takeFailedText = (tries: number, max: number, reason: string): string => `The take failed (try ${tries}/${max}): ${reason}`;

export const takeFailedReason = (body: string): string | null => /^The take failed(?: \(try \d+\/\d+\))?: ([\s\S]+)$/.exec(body.trim())?.[1]?.trim() ?? null;
