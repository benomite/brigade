// Un faux document pour les modules de la vue qu'on joue seuls : ce qu'ils créent est un `Fake`.
import { Fake } from "./false-vue.ts";

export const documentOfFakes = { createElement: (balise: string) => new Fake(balise), createElementNS: (_namespace: string, balise: string) => new Fake(balise) } as unknown as Document;
