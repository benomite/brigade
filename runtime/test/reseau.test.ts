// Le réseau d'un projet : sa liste blanche, ce que son dépôt y déclare, et ce
// qui fait passer un process par la porte. Aucune connexion ne sort d'ici.
import assert from "node:assert/strict";
import { projectNetwork } from "../src/shared/tools-declaration.ts";
import { describe, test } from "node:test";
import { autorise, REGLES_DE_BASE, STATION_RULES, reglesDuProjet, variablesDeRelais } from "../src/reseau.ts";

// A project declares its hosts as tools of `.brigade/tools.json`, one tool a host, as many as it names.
const declared = (...hosts: string[]) => projectNetwork(JSON.stringify({ tools: hosts.map((host, i) => ({ name: `t${i}`, command: "t.sh", hosts: [host] })) }));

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
    const { hosts: hotes, problems: problemes } = declared("registry.npmjs.org", "cdn.playwright.dev", "playwright.download.prss.microsoft.com");
    assert.deepEqual(problemes, []);
    const regles = reglesDuProjet(hotes);
    for (const hote of ["cdn.playwright.dev", "playwright.download.prss.microsoft.com"]) assert.equal(autorise(regles, hote, 443), true, hote);
    for (const hote of ["playwright.dev", "prss.microsoft.com", "microsoft.com"]) assert.equal(autorise(regles, hote, 443), false, hote);
    assert.equal(autorise(REGLES_DE_BASE, "cdn.playwright.dev", 443), false);
  });

  test("le dépôt déclare ses registres : un hôte par ligne, ses sous-domaines par `*.`, un autre port par `:port`", () => {
    const { hosts: hotes, problems: problemes } = declared("registry.npmjs.org", "*.pythonhosted.org", "base.exemple.test:5432", "registry.npmjs.org");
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
    const { hosts: hotes, problems: problemes } = declared("*", "*.com", "10.0.0.1", "https://exemple.test/chemin", "exemple.test:99999", "localhost", "bon.exemple.test");
    assert.deepEqual(hotes, ["bon.exemple.test"]);
    assert.equal(problemes.length, 6);
    assert.match(problemes[0] ?? "", /^tool 1 of `[^`]+`: host “\*”: not a host/);
    assert.match(problemes[4] ?? "", /that port does not exist/);
  });

  test("tout ce qui est lancé passe par la porte, sauf la boucle locale", () => {
    const variables = variablesDeRelais(18443);
    for (const nom of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"]) assert.equal(variables[nom], "http://127.0.0.1:18443");
    assert.equal(variables.NO_PROXY, "localhost,127.0.0.1,::1");
    assert.equal(variables.NODE_USE_ENV_PROXY, "1");
  });
});
