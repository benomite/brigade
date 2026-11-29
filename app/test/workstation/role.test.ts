// Ce qu'est l'app sur sa machine : une station sur un ordinateur, un poste sur un téléphone.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PRINCIPAL, roleOf, PHONES } from "../../src/workstation/role.ts";

const RUNTIME = join(import.meta.dirname, "../../../runtime");

test("sur un ordinateur — Mac, Windows, Linux de bureau —, l'app est une station : elle lance le point d'entrée du runtime à côté d'elle", () => {
  for (const platform of ["darwin", "win32", "linux", "freebsd"]) {
    assert.deepEqual(roleOf({ plateforme: platform, runtime: RUNTIME, env: {} }), { role: "station", principal: join(RUNTIME, "src/kitchen/main.ts") }, platform);
  }
});

test("sur un téléphone, l'app est un poste : elle pilote, elle ne cuit pas", () => {
  for (const platform of PHONES) {
    const role = roleOf({ plateforme: platform, runtime: RUNTIME, env: {} });
    assert.deepEqual(role, { role: "poste", pourquoi: "a phone pilots, it does not cook" }, platform);
  }
});

test("sans runtime à côté d'elle, ou avec BRIGADE_APP_STATION=0, l'app d'un ordinateur est un poste, et dit pourquoi", () => {
  assert.deepEqual(roleOf({ plateforme: "linux", runtime: "/nulle/part", env: {} }), { role: "poste", pourquoi: `no station runtime beside the app (${join("/nulle/part", PRINCIPAL)})` });
  assert.deepEqual(roleOf({ plateforme: "linux", runtime: RUNTIME, env: { BRIGADE_APP_STATION: "0" } }), { role: "poste", pourquoi: "BRIGADE_APP_STATION=0" });
  assert.equal(roleOf({ plateforme: "linux", runtime: RUNTIME, env: { BRIGADE_APP_STATION: "1" } }).role, "station");
});

test("la station d'un ordinateur est celle d'un serveur : le même point d'entrée que le service du paquet Debian", () => {
  const unite = readFileSync(join(RUNTIME, "paquet/systemd/brigade-station.service"), "utf8");
  const [, launches] = /^ExecStart=\S+ (\S+)$/m.exec(unite) ?? [];
  // L'unité écrit le chemin à la façon de la box ; `join` le dit à celle de ce poste.
  assert.equal(join(launches ?? ""), PRINCIPAL);
});
