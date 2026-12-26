export type Appel = { args: string[]; env: Record<string, string | undefined>; dire: (ligne: string) => void; redire: (ligne: string) => void };

export type Commande = (appel: Appel) => void | Promise<void>;

export class Sortie {
  readonly code: number;
  constructor(code: number) {
    this.code = code;
  }
}

export async function enProcess(commande: Commande): Promise<void> {
  try {
    await commande({ args: process.argv.slice(2), env: process.env, dire: (ligne) => console.log(ligne), redire: (ligne) => console.error(ligne) });
  } catch (erreur) {
    if (!(erreur instanceof Sortie)) throw erreur;
    process.exitCode = erreur.code;
  }
}
