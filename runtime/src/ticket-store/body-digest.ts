import { createHash } from "node:crypto";

export const bodyDigest = (title: string, body: string): string => createHash("sha256").update(`${title}\0${body}`).digest("hex");
