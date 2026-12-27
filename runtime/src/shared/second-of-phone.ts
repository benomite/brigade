type Where = "phone" | "computer" | "station";

export type MessageOfSecond = {
  id: string;
  de: "chef" | "second";
  ou: Where;
  at: string;
  texte: string;
  etat?: "waiting" | "answered" | "failed";
  raison?: string;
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
};
