export type LaunchResult = { code: number | null; sortie: string; muet?: boolean };

export type LaunchMode = "herite" | "affiche" | "silencieux";

export type ConnectionOptions = {
  lancer: (command: string, args: string[], mode: LaunchMode) => Promise<LaunchResult>;
  claude: string;
  jetonRange: () => boolean;
  ranger: (token: string, creation: string) => Promise<void>;
  dire: (line: string) => void;
  maintenant?: () => Date;
};

export class ConnectionNotMade extends Error {
  override name = "ConnexionNonFaite";
}

const TOKEN = /sk-ant-[A-Za-z0-9_-]{20,}/;
const SCREEN_CODES = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function extractToken(output: string): string | null {
  return TOKEN.exec(output.replace(SCREEN_CODES, ""))?.[0] ?? null;
}

const START = "sk-ant-";
const WHOLE_TOKEN = /sk-ant-[A-Za-z0-9_-]{20,}(?=[^A-Za-z0-9_-])/g;
const OPEN_TOKEN = /sk-ant-[A-Za-z0-9_-]*$/;

export class TokenMask {
  private garde = "";

  passer(block: string): string {
    const all = (this.garde + block).replace(WHOLE_TOKEN, `${START}…`);
    let held = OPEN_TOKEN.exec(all)?.index ?? all.length;
    for (let n = START.length - 1; n > 0 && held === all.length; n--) if (all.endsWith(START.slice(0, n))) held = all.length - n;
    this.garde = all.slice(held);
    return all.slice(0, held);
  }

  fin(): string {
    const remains = this.garde;
    this.garde = "";
    return remains.startsWith(START) ? `${START}…` : remains;
  }
}

export async function connectMax(options: ConnectionOptions): Promise<void> {
  const { lancer: launch, claude, dire: tell } = options;
  const now = options.maintenant ?? (() => new Date());

  if (options.jetonRange()) return tell("connexion Max déjà faite : le jeton de la station est rangé, rien à refaire");
  tell("connexion Max — `claude setup-token` va te donner un lien : ouvre-le, connecte-toi avec ton compte Claude Max, puis recopie ici le code qu'il affiche. Il ne se fait qu'une fois");
  const creation = now().toISOString();
  const launches = await launch(claude, ["setup-token"], "affiche");
  if (launches.muet) throw new ConnectionNotMade("`claude setup-token` n'a rien affiché : pas de lien de connexion — relance l'étape pour réessayer");
  if (launches.code === 127) throw new ConnectionNotMade(`« ${claude} » ne se lance pas sous le compte de la station`);
  if (launches.code !== 0) throw new ConnectionNotMade(`\`claude setup-token\` a rendu ${launches.code ?? "un signal"} : la connexion n'a pas abouti — relance l'étape pour réessayer`);
  const token = extractToken(launches.sortie);
  if (token === null) throw new ConnectionNotMade("`claude setup-token` est fini, mais n'a donné aucun jeton que l'étape sache lire — relance l'étape pour réessayer");

  await options.ranger(token, creation);
  tell("connexion Max faite : le jeton est rangé, lisible du seul compte de la station, avec sa date de création à côté — la station n'a plus à se reconnecter");
}
