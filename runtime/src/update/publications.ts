import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { VERSION } from "./versions.ts";

export const LABEL = "station-";
export const packageOf = (arch: string) => `brigade-station_${arch}.deb`;

export type Publication = { version: string; paquet: string; empreinte: string | null };

export type Publications = {
  nom: string;
  lister(): Promise<Publication[]>;
  telecharger(publication: Publication, file: string): Promise<void>;
};

const LIST_DELAY_MS = 60_000, PACKAGE_DELAY_MS = 10 * 60_000;

type Release = { tag_name?: unknown; draft?: unknown; prerelease?: unknown; body?: unknown; assets?: Array<{ name?: unknown; browser_download_url?: unknown; digest?: unknown }> };

export function readPublicationsGitHub(releases: unknown, arch: string): Publication[] {
  if (!Array.isArray(releases)) throw new Error("GitHub n'a pas rendu une liste de releases");
  return (releases as Release[]).flatMap((release) => {
    if (typeof release.tag_name !== "string" || !release.tag_name.startsWith(LABEL) || release.draft === true || release.prerelease === true) return [];
    const version = release.tag_name.slice(LABEL.length);
    const pkg = release.assets?.find((asset) => asset.name === packageOf(arch));
    if (!VERSION.test(version) || typeof pkg?.browser_download_url !== "string") return [];
    const fingerprint = typeof pkg.digest === "string" && /^sha256:[0-9a-f]{64}$/.test(pkg.digest) ? pkg.digest.slice("sha256:".length) : null;
    return [{ version, paquet: pkg.browser_download_url, empreinte: fingerprint }];
  });
}

function fromGitHub(repository: string, arch: string): Publications {
  const headers = { accept: "application/vnd.github+json", "user-agent": "brigade-station" };
  return {
    nom: `les releases de ${repository}`,
    async lister() {
      const answer = await fetch(`https://api.github.com/repos/${repository}/releases?per_page=100`, { headers: headers, signal: AbortSignal.timeout(LIST_DELAY_MS) });
      if (!answer.ok) throw new Error(`GitHub a répondu ${answer.status} à la liste des releases de ${repository}`);
      return readPublicationsGitHub(await answer.json(), arch);
    },
    async telecharger(publication, file) {
      const answer = await fetch(publication.paquet, { headers: { "user-agent": headers["user-agent"] }, signal: AbortSignal.timeout(PACKAGE_DELAY_MS) });
      if (!answer.ok) throw new Error(`le paquet de ${publication.version} ne se télécharge pas (${answer.status}, ${publication.paquet})`);
      const content = Buffer.from(await answer.arrayBuffer());
      const readEntry = createHash("sha256").update(content).digest("hex");
      if (publication.empreinte !== null && readEntry !== publication.empreinte) throw new Error(`le paquet de ${publication.version} n'a pas l'empreinte publiée (${readEntry.slice(0, 12)}…, attendu ${publication.empreinte.slice(0, 12)}…)`);
      writeFileSync(`${file}.part`, content);
      renameSync(`${file}.part`, file);
    },
  };
}

function fromDirectory(directory: string, arch: string): Publications {
  return {
    nom: `le répertoire ${directory}`,
    async lister() {
      if (!existsSync(directory)) throw new Error(`le répertoire des versions publiées (${directory}) n'existe pas`);
      return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const pkg = join(directory, entry.name, packageOf(arch));
        return !entry.isDirectory() || !VERSION.test(entry.name) || !existsSync(pkg) ? [] : [{ version: entry.name, paquet: pkg, empreinte: null }];
      });
    },
    async telecharger(publication, file) {
      try {
        copyFileSync(publication.paquet, `${file}.part`);
        renameSync(`${file}.part`, file);
      } catch (error) {
        rmSync(`${file}.part`, { force: true });
        throw new Error(`le paquet de ${publication.version} ne se copie pas (${publication.paquet}) : ${(error as Error).message}`);
      }
    },
  };
}

export function publications(source: string | undefined, arch: string): Publications {
  if (source === undefined || source === "") throw new Error("BRIGADE_MISE_A_JOUR_SOURCE is not set — say where the published versions are: github:<owner>/<repo> (the GitHub account and repository that publish brigade), or the path of a directory");
  if (isAbsolute(source)) return fromDirectory(source, arch);
  const repository = /^github:([\w.-]+\/[\w.-]+)$/.exec(source)?.[1];
  if (repository === undefined) throw new Error(`BRIGADE_MISE_A_JOUR_SOURCE=${source.slice(0, 80)} — attendu github:<owner>/<repo>, ou le chemin d'un répertoire`);
  return fromGitHub(repository, arch);
}
