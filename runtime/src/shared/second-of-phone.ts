type Where = "phone" | "computer" | "station";

export type PieceOfSecond = { nom: string; octets: number; vignette?: string };

export type MessageOfSecond = {
  id: string;
  de: "chef" | "second";
  ou: Where;
  at: string;
  texte: string;
  etat?: "waiting" | "answered" | "failed";
  raison?: string;
  pieces?: PieceOfSecond[];
};
export type SecondOfPhone = {
  projet: string;
  lue: boolean;
  messages: MessageOfSecond[];
  attend: boolean;
  enEnvoi?: string;
  envoi?: { texte: string; raison: string };
  lecture?: string;
  pause?: string;
  sansStation?: boolean;
  limite?: { octets: number; pieces: number };
};
