export type Lancement = { code: number | null; sortie: string; muet?: boolean };

export type ModeDeLancement = "herite" | "affiche" | "silencieux";

export type OptionsConnexion = {
  lancer: (commande: string, args: string[], mode: ModeDeLancement) => Promise<Lancement>;
  claude: string;
  jetonRange: () => boolean;
  ranger: (jeton: string, creation: string) => Promise<void>;
  dire: (ligne: string) => void;
  maintenant?: () => Date;
};

export class ConnexionNonFaite extends Error {
  override name = "ConnexionNonFaite";
}

const JETON = /sk-ant-[A-Za-z0-9_-]{20,}/;
const CODES_ECRAN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function extraireLeJeton(sortie: string): string | null {
  return JETON.exec(sortie.replace(CODES_ECRAN, ""))?.[0] ?? null;
}

const DEBUT = "sk-ant-";
const JETON_ENTIER = /sk-ant-[A-Za-z0-9_-]{20,}(?=[^A-Za-z0-9_-])/g;
const JETON_OUVERT = /sk-ant-[A-Za-z0-9_-]*$/;

export class MasqueDuJeton {
  private garde = "";

  passer(bloc: string): string {
    const tout = (this.garde + bloc).replace(JETON_ENTIER, `${DEBUT}…`);
    let tenu = JETON_OUVERT.exec(tout)?.index ?? tout.length;
    for (let n = DEBUT.length - 1; n > 0 && tenu === tout.length; n--) if (tout.endsWith(DEBUT.slice(0, n))) tenu = tout.length - n;
    this.garde = tout.slice(tenu);
    return tout.slice(0, tenu);
  }

  fin(): string {
    const reste = this.garde;
    this.garde = "";
    return reste.startsWith(DEBUT) ? `${DEBUT}…` : reste;
  }
}

export async function connecterMax(options: OptionsConnexion): Promise<void> {
  const { lancer, claude, dire } = options;
  const maintenant = options.maintenant ?? (() => new Date());

  if (options.jetonRange()) return dire("connexion Max déjà faite : le jeton de la station est rangé, rien à refaire");
  dire("connexion Max — `claude setup-token` va te donner un lien : ouvre-le, connecte-toi avec ton compte Claude Max, puis recopie ici le code qu'il affiche. Il ne se fait qu'une fois");
  const creation = maintenant().toISOString();
  const lance = await lancer(claude, ["setup-token"], "affiche");
  if (lance.muet) throw new ConnexionNonFaite("`claude setup-token` n'a rien affiché : pas de lien de connexion — relance l'étape pour réessayer");
  if (lance.code === 127) throw new ConnexionNonFaite(`« ${claude} » ne se lance pas sous le compte de la station`);
  if (lance.code !== 0) throw new ConnexionNonFaite(`\`claude setup-token\` a rendu ${lance.code ?? "un signal"} : la connexion n'a pas abouti — relance l'étape pour réessayer`);
  const jeton = extraireLeJeton(lance.sortie);
  if (jeton === null) throw new ConnexionNonFaite("`claude setup-token` est fini, mais n'a donné aucun jeton que l'étape sache lire — relance l'étape pour réessayer");

  await options.ranger(jeton, creation);
  dire("connexion Max faite : le jeton est rangé, lisible du seul compte de la station, avec sa date de création à côté — la station n'a plus à se reconnecter");
}
