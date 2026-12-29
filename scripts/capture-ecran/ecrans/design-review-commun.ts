// What the design review scenarios share (#4911): fictional PNG screens drawn in code, the facts of a project whose ticket #41
// waits for the chef's design review, and the review as the bridge's `readDesign` returns it.
import { deflateSync } from "node:zlib";
import type { DesignSeen } from "../../../app/src/design-review/read-review.ts";
import type { Facts } from "../../../app/src/facts.ts";
import { configuration, cuisine, demarrage, type Donnees, MAINTENANT, type Rendu } from "./commun.ts";
import { PROJETS } from "./cuisine-figee.ts";
import { demarrageDuTelephone } from "./telephone-commun.ts";

// A 320x200 screen (or the given size, like a real tall capture): a bar, a card and the number of lines of text it holds, in the given color.
export function picture(color: [number, number, number], lines: number, [width, height]: [number, number] = [320, 200]): { data: string } {
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3, 0xf4);
    row[0] = 0;
    for (let x = 0; x < width; x++) {
      const bar = y < 28;
      const card = y > 48 && y < 48 + 20 + lines * 22 && x > 24 && x < width - 24;
      const text = card && (y - 48) % 22 > 12 && y > 68 && x < width - 60;
      const pixel = bar ? color : text ? [120, 120, 130] : card ? [255, 255, 255] : [236, 236, 240];
      row.set(pixel, 1 + x * 3);
    }
    rows.push(row);
  }
  const chunk = (kind: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(kind, 4, "ascii");
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(checksum(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  return { data: `data:image/png;base64,${png.toString("base64")}` };
}

function checksum(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return (value ^ 0xffffffff) >>> 0;
}

const BEFORE = picture([90, 120, 200], 2);
const AFTER = picture([242, 153, 74], 3);
export const BLOB = { before: BEFORE, after: AFTER };

const URL_OF_THE_TICKET = "https://github.com/chef/parade/issues/41";
export const SCREENS = [
  { name: "Saved cards", note: "A card now shows its last four digits.", before: BEFORE, after: AFTER },
  { name: "Card form", note: "New screen: each error sits under its field.", before: null, after: AFTER },
  { name: "Old banner", note: "Removed with the old payment page.", before: BEFORE, after: null },
];

type ReviewSeen = Extract<DesignSeen, { kind: "review" }>;

export const seen = (screens: DesignSeen extends infer S ? (S extends { kind: "review"; screens: infer L } ? L : never) : never = SCREENS, diagram: ReviewSeen["diagram"] = null): DesignSeen => ({
  kind: "review",
  request: { kind: "review", pr: 7, head: "a".repeat(40), images: "b".repeat(64), change: "none" },
  title: "Saved cards",
  asked: "Show the last four digits of a saved card, and keep the form errors under their field.",
  prUrl: "https://github.com/chef/parade/pull/7",
  reasons: "Protected files: app/src/colors.ts",
  diagram,
  screens,
});

const factsOf = (design: "review" | "sketches"): Facts => ({
  etat: "ouverte",
  lu: "2026-10-13T10:04:11.000Z",
  compteurs: { rail: 0, auTravail: 0, aLaPass: 0, attend: 1, livres24h: 0 },
  kitchenBoard: { columns: [] },
  attend: [{ ticket: 41, titre: "Saved cards", url: URL_OF_THE_TICKET, chef: { sorte: "parked:chef", texte: design === "review" ? "Review the design of PR #7\nProtected files: app/src/colors.ts" : "Choose a direction for the saved cards", design } }],
});
const renduOf = (design: "review" | "sketches"): Rendu => ({ facts: factsOf(design), status: ["project    parade", "kitchen    open", "", "rail       none", ""].join("\n"), station: "" });

// The desktop start (parade open) or the phone's, with what `readDesign` and `answerDesign` give.
export function donnees(design: unknown, phone = false, answer: unknown = { sent: true }): () => Donnees {
  return () => ({
    maintenant: MAINTENANT,
    reponses: {
      demarrage: phone ? { ...demarrageDuTelephone({ github: { compte: "benomite" } }), configuration: configuration([PROJETS[0]!]) } : demarrage(configuration(PROJETS)),
      readDesign: design,
      answerDesign: answer,
    },
    envois: cuisine({ parade: renduOf((design as { kind?: string })?.kind === "sketches" ? "sketches" : "review") }),
  });
}
