// The reviews of « parade » in Settings (#5980): one row per review — the files it covers, the proof it asks for, who judges — one of each kind of proof.
import { reglagesDeCuisine } from "./reglages-cuisine-commun.ts";

export const ecran = reglagesDeCuisine(
  "Les reviews de « parade » sous Settings (#5980) : une rangée par review, ses fichiers → sa preuve → son juge, une de chaque sorte de preuve",
  JSON.stringify({
    reviews: [
      { paths: ["runtime/src/lock/", ".github/"], proof: null, judge: "chef" },
      { paths: ["app/src/vue/", "app/src/colors.ts"], proof: "capture", judge: "chef" },
      { paths: ["app/src/voice/"], proof: "sample", judge: "alice", reference: "docs/voice/reference.png" },
      { paths: ["app/android/"], proof: "build", judge: "alice" },
      { paths: [], proof: null, judge: "pass" },
    ],
  }),
);
