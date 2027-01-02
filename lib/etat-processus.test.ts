// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, describe, expect, it, vi } from "vitest";
import { etatDuProcessus } from "./etat-processus";

const NOMS = ["essai-compteur", "essai-a", "essai-b", "essai-copies"];

afterEach(() => {
  const partage = globalThis as unknown as Record<symbol, unknown>;
  for (const nom of NOMS) delete partage[Symbol.for(`humanix.${nom}`)];
});

describe("etatDuProcessus", () => {
  it("fabrique l'état au premier appel et rend le même ensuite", () => {
    const creer = vi.fn(() => ({ compte: 0 }));

    const premier = etatDuProcessus("essai-compteur", creer);
    premier.compte += 1;
    const second = etatDuProcessus("essai-compteur", creer);

    expect(second).toBe(premier);
    expect(second.compte).toBe(1);
    expect(creer).toHaveBeenCalledTimes(1);
  });

  it("garde un état par nom", () => {
    const a = etatDuProcessus("essai-a", () => new Map<string, number>());
    const b = etatDuProcessus("essai-b", () => new Map<string, number>());

    a.set("x", 1);

    expect(b).not.toBe(a);
    expect(b.size).toBe(0);
  });

  it("rend le même état à deux copies du module", async () => {
    // Next compile séparément les routes, les pages et l'instrumentation :
    // chacune reçoit sa copie de ce fichier, et de ceux qui l'appellent.
    vi.resetModules();
    const routes = await import("./etat-processus");
    vi.resetModules();
    const pages = await import("./etat-processus");
    expect(pages.etatDuProcessus).not.toBe(routes.etatDuProcessus);

    const vuDesRoutes = routes.etatDuProcessus("essai-copies", () => new Set());
    const vuDesPages = pages.etatDuProcessus("essai-copies", () => new Set());

    expect(vuDesPages).toBe(vuDesRoutes);
    expect(etatDuProcessus("essai-copies", () => new Set())).toBe(vuDesRoutes);
  });

  it("range l'état sur globalThis, sous un symbole partagé au nom préfixé", () => {
    // La forme de la clé est une convention : un état rangé à la main sous
    // Symbol.for("humanix.<nom>") et celui-ci sont le même.
    const etat = etatDuProcessus("essai-a", () => ({}));
    const partage = globalThis as unknown as Record<symbol, unknown>;

    expect(partage[Symbol.for("humanix.essai-a")]).toBe(etat);
  });
});
