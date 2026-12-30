export const takeFailedReason = (body: string): string | null => /^The take failed(?: \(try \d+\/\d+\))?: ([\s\S]+)$/.exec(body.trim())?.[1]?.trim() ?? null;
