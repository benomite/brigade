import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { VERSION } from "./versions.ts";

export const ETIQUETTE = "station-";
export const paquetDe = (arch: string) => `brigade-station_${arch}.deb`;

export type Publication = { version: string; paquet: string; empreinte: string | null };

export type Publications = {
  nom: string;
  lister(): Promise<Publication[]>;
  telecharger(publication: Publication, fichier: string): Promise<void>;
};

const DELAI_LISTE_MS = 60_000, DELAI_PAQUET_MS = 10 * 60_000;

type Release = { tag_name?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; assets?: Array<{ name?: unknown; browser_download_url?: unknown; digest?: unknown }> };

export function lirePublicationsGitHub(releases: unknown, arch: string): Publication[] {
  if (!Array.isArray(releases)) throw new Error("GitHub n'a pas rendu une liste de releases");
  return (releases as Release[]).flatMap((release) => {
    if (typeof release.tag_name !== "string" || !release.tag_name.startsWith(ETIQUETTE) || release.draft === true || release.prerelease === true) return [];
    const version = release.tag_name.slice(ETIQUETTE.length);
    const paquet = release.assets?.find((asset) => asset.name === paquetDe(arch));
    if (!VERSION.test(version) || typeof paquet?.browser_download_url !== "string") return [];
    const empreinte = typeof paquet.digest === "string" && /^sha256:[0-9a-f]{64}$/.test(paquet.digest) ? paquet.digest.slice("sha256:".length) : null;
    return [{ version, paquet: paquet.browser_download_url, empreinte }];
  });
}

function depuisGitHub(depot: string, arch: string): Publications {
  const entetes = { accept: "application/vnd.github+json", "user-agent": "brigade-station" };
  return {
    nom: `les releases de ${depot}`,
    async lister() {
      const reponse = await fetch(`https://api.github.com/repos/${depot}/releases?per_page=100`, { headers: entetes, signal: AbortSignal.timeout(DELAI_LISTE_MS) });
      if (!reponse.ok) throw new Error(`GitHub a répondu ${reponse.status} à la liste des releases de ${depot}`);
      return lirePublicationsGitHub(await reponse.json(), arch);
    },
    async telecharger(publication, fichier) {
      const reponse = await fetch(publication.paquet, { headers: { "user-agent": entetes["user-agent"] }, signal: AbortSignal.timeout(DELAI_PAQUET_MS) });
      if (!reponse.ok) throw new Error(`le paquet de ${publication.version} ne se télécharge pas (${reponse.status}, ${publication.paquet})`);
      const contenu = Buffer.from(await reponse.arrayBuffer());
      const lue = createHash("sha256").update(contenu).digest("hex");
      if (publication.empreinte !== null && lue !== publication.empreinte) throw new Error(`le paquet de ${publication.version} n'a pas l'empreinte publiée (${lue.slice(0, 12)}…, attendu ${publication.empreinte.slice(0, 12)}…)`);
      writeFileSync(`${fichier}.part`, contenu);
      renameSync(`${fichier}.part`, fichier);
    },
  };
}

function depuisRepertoire(repertoire: string, arch: string): Publications {
  return {
    nom: `le répertoire ${repertoire}`,
    async lister() {
      if (!existsSync(repertoire)) throw new Error(`le répertoire des versions publiées (${repertoire}) n'existe pas`);
      return readdirSync(repertoire, { withFileTypes: true }).flatMap((entree) => {
        const paquet = join(repertoire, entree.name, paquetDe(arch));
        return !entree.isDirectory() || !VERSION.test(entree.name) || !existsSync(paquet) ? [] : [{ version: entree.name, paquet, empreinte: null }];
      });
    },
    async telecharger(publication, fichier) {
      try {
        copyFileSync(publication.paquet, `${fichier}.part`);
        renameSync(`${fichier}.part`, fichier);
      } catch (erreur) {
        rmSync(`${fichier}.part`, { force: true });
        throw new Error(`le paquet de ${publication.version} ne se copie pas (${publication.paquet}) : ${(erreur as Error).message}`);
      }
    },
  };
}

export function publications(source: string | undefined, arch: string): Publications {
  if (source === undefined || source === "") throw new Error("BRIGADE_MISE_A_JOUR_SOURCE is not set — say where the published versions are: github:<owner>/<repo> (the GitHub account and repository that publish brigade), or the path of a directory");
  if (isAbsolute(source)) return depuisRepertoire(source, arch);
  const depot = /^github:([\w.-]+\/[\w.-]+)$/.exec(source)?.[1];
  if (depot === undefined) throw new Error(`BRIGADE_MISE_A_JOUR_SOURCE=${source.slice(0, 80)} — attendu github:<owner>/<repo>, ou le chemin d'un répertoire`);
  return depuisGitHub(depot, arch);
}
