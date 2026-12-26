// What the phone's Second screen shows of a project (#6407): the conversation of the channel (conversation.ts) as the phone's main side
// builds it (app/src/account/second/second-phone.ts) and the view draws it (app/src/vue/second-phone/). Types only, shared by both.
import type { Where } from "./conversation.ts";

export type MessageOfSecond = {
  id: string;
  de: "chef" | "second";
  ou: Where;
  at: string;
  texte: string;
  // A chef message: waiting for an answer, answered, or failed with the station's reason. Absent for the second's.
  etat?: "waiting" | "answered" | "failed";
  raison?: string;
};
// What the screen of one project shows. `lue`: a reading came back. `lecture`: why the last reading failed. `envoi`: a send that did
// not go through, with the text kept. `pause`: the quota pause, until when (ISO). `sansStation`: the stations were read and none that serves
// the project is running.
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
