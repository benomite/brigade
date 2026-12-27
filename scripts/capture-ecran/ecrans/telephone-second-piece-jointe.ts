import type { SecondOfPhone } from "../../../runtime/src/shared/second-of-phone.ts";
import { ecranDuSecond, ETATS } from "./telephone-second-commun.ts";

const PHOTO = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#20324a"/><rect x="40" y="50" width="240" height="30" rx="6" fill="#e8c547"/><rect x="40" y="100" width="240" height="30" rx="6" fill="#c2c9d6"/><text x="48" y="145" fill="#e06666" font-size="16">Invalid SIRET</text></svg>')}`;

const ETAT: SecondOfPhone = {
  ...ETATS.fil,
  limite: { octets: 5 * 1024 * 1024, pieces: 4 },
  messages: [
    { id: "a", de: "chef", ou: "phone", at: ETATS.fil.messages[0]!.at, texte: "The message sits above the form on my phone: here is the screen and the error log.", etat: "answered", pieces: [{ nom: "screen.jpg", octets: 2_400_000, vignette: PHOTO }, { nom: "error.log", octets: 18_000 }] },
    { id: "b", de: "second", ou: "station", at: ETATS.fil.messages[1]!.at, texte: "I see it: the message is drawn above the SIRET field, not under it. I will move it." },
  ],
};

export const ecran = ecranDuSecond("Le téléphone, l'écran Second avec une pièce jointe : un bouton Attach et un bouton Camera avant Send, la photo envoyée en vignette dans le fil et l'autre fichier par son nom (#6408)", ETAT);
