// Le réseau d'un projet : sa liste blanche, ce que son dépôt y déclare, et ce
// qui fait passer un process par la porte. Aucune connexion ne sort d'ici.
import assert from "node:assert/strict";
import { projectNetwork } from "../src/shared/legacy-network-file.ts";
import { describe, test } from "node:test";
import { autorise, configReseau, REGLES_DE_BASE, STATION_RULES, reglesDuProjet, sonderLeFiltre, variablesDeRelais, type Envoyer } from "../src/reseau.ts";
import { InvalidConfig } from "../src/invalid-config.ts";

// Un envoi qui finit comme le test le dit — ou ne finit pas.
const envoi = (fin: { erreur?: string } | "muet"): Envoyer => (_adresse, _port, rendu) => {
  if (fin !== "muet") queueMicrotask(() => rendu(fin.erreur === undefined ? null : Object.assign(new Error(fin.erreur), { code: fin.erreur })));
};

describe("le réseau du projet", { concurrency: 8 }, () => {
  test("le socle laisse passer Anthropic et GitHub, sous-domaines compris, sur 443 et 80 — et rien d'autre", () => {
    for (const hote of ["api.anthropic.com", "claude.ai", "github.com", "api.github.com", "objects.githubusercontent.com", "API.GitHub.com."]) {
      assert.equal(autorise(REGLES_DE_BASE, hote, 443), true, hote);
    }
    assert.equal(autorise(REGLES_DE_BASE, "github.com", 80), true);
    for (const [hote, port] of [["registry.npmjs.org", 443], ["github.com", 22], ["github.com.pirate.test", 443], ["pasgithub.com", 443], ["1.1.1.1", 443]] as const) {
      assert.equal(autorise(REGLES_DE_BASE, hote, port), false, `${hote}:${port}`);
    }
  });

  test("gitlab.com ne s'ouvre qu'à un projet dont un service est GitLab ; un projet GitHub garde exactement ses règles", () => {
    const github = { ticketStore: "github", codeHost: "github" };
    assert.deepEqual(reglesDuProjet([], github), REGLES_DE_BASE);
    assert.deepEqual(reglesDuProjet([]), REGLES_DE_BASE);
    for (const hote of ["gitlab.com", "api.gitlab.com"]) assert.equal(autorise(reglesDuProjet([], github), hote, 443), false, hote);
    for (const services of [{ ticketStore: "gitlab", codeHost: "gitlab" }, { ticketStore: "gitlab", codeHost: "github" }, { ticketStore: "github", codeHost: "gitlab" }]) {
      const regles = reglesDuProjet([], services);
      for (const hote of ["gitlab.com", "api.gitlab.com"]) assert.equal(autorise(regles, hote, 443), true, hote);
      assert.equal(autorise(regles, "gitlab.com.pirate.test", 443), false);
      assert.equal(autorise(regles, "github.com", 443), true);
      assert.deepEqual(regles.filter((regle) => regle.origine === "gitlab").map((regle) => regle.hote), ["gitlab.com"]);
    }
  });

  test("seule la porte de la station laisse passer le stockage des journaux de GitHub ; un cook ne l'atteint pas (#5561)", () => {
    assert.equal(autorise(STATION_RULES, "productionresultssa3.blob.core.windows.net", 443), true);
    for (const hote of ["windows.net", "core.windows.net", "blob.core.windows.net.pirate.test"]) assert.equal(autorise(STATION_RULES, hote, 443), false, hote);
    for (const hote of ["productionresultssa3.blob.core.windows.net", "blob.core.windows.net", "pirate.blob.core.windows.net"]) assert.equal(autorise(REGLES_DE_BASE, hote, 443), false, hote);
  });

  test("un projet Playwright déclare les hôtes de téléchargement des navigateurs : ils passent la porte, et rien d'autre avec eux (#5450)", () => {
    const { hosts: hotes, problems: problemes } = projectNetwork(null, "registry.npmjs.org\ncdn.playwright.dev\nplaywright.download.prss.microsoft.com\n");
    assert.deepEqual(problemes, []);
    const regles = reglesDuProjet(hotes);
    for (const hote of ["cdn.playwright.dev", "playwright.download.prss.microsoft.com"]) assert.equal(autorise(regles, hote, 443), true, hote);
    for (const hote of ["playwright.dev", "prss.microsoft.com", "microsoft.com"]) assert.equal(autorise(regles, hote, 443), false, hote);
    assert.equal(autorise(REGLES_DE_BASE, "cdn.playwright.dev", 443), false);
  });

  test("le dépôt déclare ses registres : un hôte par ligne, ses sous-domaines par `*.`, un autre port par `:port`", () => {
    const { hosts: hotes, problems: problemes } = projectNetwork(null, "# les registres du projet\nregistry.npmjs.org\n\n*.Pythonhosted.org\nbase.exemple.test:5432\nregistry.npmjs.org\n");
    assert.deepEqual(hotes, ["registry.npmjs.org", "*.pythonhosted.org", "base.exemple.test:5432"]);
    assert.deepEqual(problemes, []);

    const regles = reglesDuProjet(hotes);
    assert.equal(autorise(regles, "registry.npmjs.org", 443), true);
    assert.equal(autorise(regles, "autre.npmjs.org", 443), false);
    assert.equal(autorise(regles, "files.pythonhosted.org", 443), true);
    assert.equal(autorise(regles, "pythonhosted.org", 443), true);
    assert.equal(autorise(regles, "base.exemple.test", 5432), true);
    assert.equal(autorise(regles, "base.exemple.test", 443), false);
    assert.equal(autorise(regles, "api.anthropic.com", 443), true);
  });

  test("une ligne qui ouvrirait autre chose qu'un hôte n'ouvre rien, et se dit", () => {
    const { hosts: hotes, problems: problemes } = projectNetwork(null, "*\n*.com\n10.0.0.1\nhttps://exemple.test/chemin\nexemple.test:99999\nlocalhost\nbon.exemple.test\n");
    assert.deepEqual(hotes, ["bon.exemple.test"]);
    assert.equal(problemes.length, 6);
    assert.match(problemes[0] ?? "", /^line 1 of `[^`]+` \(“\*”\): not a host/);
    assert.match(problemes[4] ?? "", /that port does not exist/);
  });

  test("le port de la porte n'a pas de défaut, et ne s'écrit pas à moitié", () => {
    assert.equal(configReseau({}), null);
    assert.equal(configReseau({ BRIGADE_PROXY_PORT: "18443" }), 18443);
    for (const brut of ["0", "70000", "porte", "1.5"]) assert.throws(() => configReseau({ BRIGADE_PROXY_PORT: brut }), InvalidConfig, brut);
  });

  test("tout ce qui est lancé passe par la porte, sauf la boucle locale", () => {
    const variables = variablesDeRelais(18443);
    for (const nom of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"]) assert.equal(variables[nom], "http://127.0.0.1:18443");
    assert.equal(variables.NO_PROXY, "localhost,127.0.0.1,::1");
    assert.equal(variables.NODE_USE_ENV_PROXY, "1");
  });
});

// Hors du `describe` qui joue ses tests de front : l'horloge simulée est celle
// de tout le process, et le tick des runtimes des autres tests s'y arrêterait.
test("le filtre de l'unité tient si le noyau refuse l'envoi — pas s'il part ; et ce qui ne prouve rien ne conclut rien", async (t) => {
  assert.equal(await sonderLeFiltre(envoi({ erreur: "EPERM" })), true);
  assert.equal(await sonderLeFiltre(envoi({})), false);
  // Aucune route, ou un envoi qui ne rend jamais : ni oui, ni non. Le délai de
  // la sonde (deux secondes) passe sur l'horloge du test, rendue avant la fin.
  assert.equal(await sonderLeFiltre(envoi({ erreur: "ENETUNREACH" })), null);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const muette = sonderLeFiltre(envoi("muet"));
  t.mock.timers.tick(2000);
  t.mock.timers.reset();
  assert.equal(await muette, null);
});
