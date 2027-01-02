// SPDX-License-Identifier: AGPL-3.0-or-later
//
// /souscrire mene au paiement. Elle ne doit y mener que pour une offre dont
// le paiement ouvre un espace : pour les autres, le premier paiement serait
// encaisse et l'ouverture refuserait ensuite.
//
// La regle n'est pas recopiee dans la page : elle suit planOuvreUnEspace, qui
// reste REELLE ici.
import { beforeEach, describe, expect, it, vi } from "vitest";

const { renvoi } = vi.hoisted(() => ({ renvoi: vi.fn() }));

vi.mock("next/navigation", () => ({ redirect: renvoi }));
vi.mock("next/link", () => ({ default: () => null }));
vi.mock("@/lib/audit", () => ({
  auditLog: vi.fn(),
  AuditActions: new Proxy({}, { get: (_t, p) => String(p) }),
}));

import SouscrirePage from "./page";

/** Comme dans Next, un renvoi interrompt le rendu de la page. */
function page(params: { plan?: string; billing?: string }) {
  return SouscrirePage({ searchParams: Promise.resolve(params) });
}

beforeEach(() => {
  vi.clearAllMocks();
  renvoi.mockImplementation((vers: string) => {
    throw new Error(`renvoi vers ${vers}`);
  });
});

describe("/souscrire", () => {
  it.each([{ plan: "starter" }, { plan: "starter", billing: "annual" }])(
    "renvoie l'offre Starter vers l'inscription, sans formulaire de paiement (%o)",
    async (params) => {
      await expect(page(params)).rejects.toThrow("renvoi vers");
      expect(renvoi.mock.calls).toEqual([["/signup?plan=starter"]]);
    },
  );

  it("ouvre la page pour l'offre Pro", async () => {
    const rendu = await page({ plan: "pro" });
    expect(renvoi).not.toHaveBeenCalled();
    expect(rendu).toBeTruthy();
  });

  it("renvoie toujours l'offre Enterprise vers la demande de devis", async () => {
    await expect(page({ plan: "enterprise" })).rejects.toThrow("renvoi vers");
    expect(renvoi.mock.calls).toEqual([
      ["/demande-abonnement?type=enterprise"],
    ]);
  });

  it.each([{ plan: "platine" }, {}])(
    "renvoie une offre inconnue ou absente vers la grille (%o)",
    async (params) => {
      await expect(page(params)).rejects.toThrow("renvoi vers");
      expect(renvoi.mock.calls).toEqual([["/tarifs"]]);
    },
  );
});
