// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le contrat de sous-traitance signe hors du produit : qui en note la date,
// et ce qui en reste.
//
// Pour les contrats Enterprise et les revendeurs, les CGV disent que le
// contrat « est signe avant la mise en service » : il n'y a rien a accepter
// en ligne. La piece signee reste chez Humanix. L'operateur de la plateforme
// en note la date et la reference, que l'export de conformite lit comme une
// preuve (lib/conformite/preuves.ts).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// La garde de la console, que chaque action appelle en première instruction.
// Ses propres cas sont dans lib/acces-console.test.ts ; ici elle admet
// l'opérateur ou renvoie ailleurs, comme elle le fait pour une page.
const garde = vi.fn();
vi.mock("@/lib/acces-console", () => ({ exigerSuperAdmin: () => garde() }));

const VERS_LA_CLE = "/connexion?step-up=1&next=/superadmin";

class Redirection extends Error {
  constructor(readonly vers: string) {
    super(`redirection vers ${vers}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (vers: string) => {
    throw new Redirection(vers);
  },
}));

const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
  AuditActions: { TENANT_UPDATED: "TENANT_UPDATED" },
}));

type Organisation = {
  id: string;
  name: string;
  slug: string;
  dpaSignedAt: Date | null;
  dpaReference: string | null;
  dpaRecordedAt: Date | null;
  dpaRecordedBy: string | null;
};
const base = { organisation: null as Organisation | null, ecritures: 0 };

vi.mock("@/lib/db", () => ({
  db: {
    tenant: {
      findUnique: async (a: { where: { id: string } }) =>
        base.organisation?.id === a.where.id ? { ...base.organisation } : null,
      update: async (a: {
        where: { id: string };
        data: Partial<Organisation>;
      }) => {
        base.ecritures += 1;
        return Object.assign(base.organisation!, a.data);
      },
    },
  },
}));

import {
  enregistrerContratSousTraitance,
  retirerContratSousTraitance,
} from "./contrat-actions";

function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) f.set(cle, valeur);
  return f;
}

function connecter(role: "SUPERADMIN" | null) {
  if (role === null) {
    garde.mockImplementation(async () => {
      throw new Redirection(VERS_LA_CLE);
    });
    return;
  }
  garde.mockResolvedValue({
    session: {
      user: { id: "op1", email: "operateur@humanix.example", role },
    },
    userId: "op1",
  });
}

async function versOu(action: () => Promise<void>): Promise<string> {
  try {
    await action();
  } catch (e) {
    if (e instanceof Redirection) return e.vers;
    throw e;
  }
  throw new Error("l'action n'a pas redirige");
}

const SAISIE = {
  tenantId: "t1",
  date: "2026-08-17",
  reference: "DPA signé, classeur 2026-08",
};

beforeEach(() => {
  garde.mockReset();
  audit.mockReset();
  base.ecritures = 0;
  base.organisation = {
    id: "t1",
    name: "Entreprise Exemple",
    slug: "entreprise-exemple",
    dpaSignedAt: null,
    dpaReference: null,
    dpaRecordedAt: null,
    dpaRecordedBy: null,
  };
});

describe("l'operateur note un contrat signe hors du produit", () => {
  it("la date de signature, la reference, et qui l'a note", async () => {
    connecter("SUPERADMIN");
    const avant = Date.now();
    expect(
      await versOu(() => enregistrerContratSousTraitance(formulaire(SAISIE))),
    ).toBe("/superadmin/tenants/t1?msg=contrat-enregistre#contrat");
    expect(base.organisation).toMatchObject({
      dpaSignedAt: new Date("2026-08-17T00:00:00.000Z"),
      dpaReference: "DPA signé, classeur 2026-08",
      dpaRecordedBy: "operateur@humanix.example",
    });
    expect(base.organisation!.dpaRecordedAt!.getTime()).toBeGreaterThanOrEqual(
      avant,
    );
  });

  it("le journal d'audit garde la date, la reference et ce qui etait note avant", async () => {
    connecter("SUPERADMIN");
    base.organisation!.dpaSignedAt = new Date("2026-08-01T00:00:00.000Z");
    base.organisation!.dpaReference = "ancienne";
    await versOu(() => enregistrerContratSousTraitance(formulaire(SAISIE)));
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      tenantId: "t1",
      actor: {
        userId: "op1",
        email: "operateur@humanix.example",
        role: "SUPERADMIN",
      },
      target: { type: "contrat_sous_traitance", id: "t1" },
      metadata: {
        signeLe: "2026-08-17",
        reference: "DPA signé, classeur 2026-08",
        avant: { signeLe: "2026-08-01", reference: "ancienne" },
      },
    });
  });

  it.each([
    [{ ...SAISIE, date: "17/08/2026" }, "format AAAA-MM-JJ"],
    [{ ...SAISIE, date: "2999-01-01" }, "dans le futur"],
    [{ ...SAISIE, reference: "  " }, "Référence attendue"],
  ])("une saisie refusee n'ecrit rien : %j", async (champs, motif) => {
    connecter("SUPERADMIN");
    const vers = await versOu(() =>
      enregistrerContratSousTraitance(formulaire(champs)),
    );
    expect(vers.startsWith("/superadmin/tenants/t1?error=")).toBe(true);
    expect(decodeURIComponent(vers)).toContain(motif);
    expect(vers.endsWith("#contrat")).toBe(true);
    expect(base.ecritures).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it("une organisation introuvable : refus, rien n'est ecrit", async () => {
    connecter("SUPERADMIN");
    const vers = await versOu(() =>
      enregistrerContratSousTraitance(
        formulaire({ ...SAISIE, tenantId: "inconnu" }),
      ),
    );
    expect(vers).toBe("/superadmin/tenants");
    expect(base.ecritures).toBe(0);
  });
});

describe("l'operateur retire une note erronee", () => {
  beforeEach(() => {
    base.organisation!.dpaSignedAt = new Date("2026-08-17T00:00:00.000Z");
    base.organisation!.dpaReference = "DPA-2026-003";
    base.organisation!.dpaRecordedAt = new Date("2026-12-02T09:00:00.000Z");
    base.organisation!.dpaRecordedBy = "operateur@humanix.example";
  });

  it("les quatre colonnes sont videes, et le journal dit ce qui etait note", async () => {
    connecter("SUPERADMIN");
    expect(
      await versOu(() =>
        retirerContratSousTraitance(formulaire({ tenantId: "t1" })),
      ),
    ).toBe("/superadmin/tenants/t1?msg=contrat-retire#contrat");
    expect(base.organisation).toMatchObject({
      dpaSignedAt: null,
      dpaReference: null,
      dpaRecordedAt: null,
      dpaRecordedBy: null,
    });
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      target: { type: "contrat_sous_traitance", id: "t1" },
      metadata: {
        signeLe: null,
        reference: null,
        avant: { signeLe: "2026-08-17", reference: "DPA-2026-003" },
      },
    });
  });

  it("rien de note : rien a retirer, rien au journal", async () => {
    connecter("SUPERADMIN");
    base.organisation!.dpaSignedAt = null;
    base.organisation!.dpaReference = null;
    expect(
      await versOu(() =>
        retirerContratSousTraitance(formulaire({ tenantId: "t1" })),
      ),
    ).toBe("/superadmin/tenants/t1?msg=contrat-absent#contrat");
    expect(base.ecritures).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("la fiche de l'organisation propose ces deux actions", () => {
  const fiche = readFileSync(
    join(process.cwd(), "app/superadmin/tenants/[id]/page.tsx"),
    "utf8",
  );

  it("avec les champs que les actions lisent", () => {
    expect(fiche).toContain("action={enregistrerContratSousTraitance}");
    expect(fiche).toContain("action={retirerContratSousTraitance}");
    const section = fiche.slice(fiche.indexOf('id="contrat"'));
    for (const champ of ['name="tenantId"', 'name="date"', 'name="reference"'])
      expect(section, champ).toContain(champ);
    expect(section).toMatch(/type="date"[\s\S]{0,80}name="date"/);
  });

  it("et connait chaque message que les actions renvoient", () => {
    const actions = readFileSync(
      join(process.cwd(), "app/superadmin/tenants/[id]/contrat-actions.ts"),
      "utf8",
    );
    const codes = [...actions.matchAll(/\?msg=([a-z-]+)/g)].map((m) => m[1]);
    expect([...new Set(codes)].sort()).toEqual([
      "contrat-absent",
      "contrat-enregistre",
      "contrat-retire",
    ]);
    for (const code of codes)
      expect(fiche, code).toContain(`msg === "${code}"`);
  });

  it("dit ce que lit l'export, par la meme regle que lui", () => {
    expect(fiche).toContain("preuveDuContrat(tenantMeta)");
    expect(fiche).toContain("CGV_PREMIERE_VERSION_AVEC_CONTRAT");
  });
});

describe("seul l'opérateur de la plateforme, clé présentée", () => {
  it("une action que la garde refuse répond comme une page : rien n'est noté, rien n'est retiré", async () => {
    connecter(null);
    base.organisation!.dpaSignedAt = new Date("2026-08-17T00:00:00.000Z");
    base.organisation!.dpaReference = "DPA-2026-003";
    expect(
      await versOu(() => enregistrerContratSousTraitance(formulaire(SAISIE))),
    ).toBe(VERS_LA_CLE);
    expect(
      await versOu(() =>
        retirerContratSousTraitance(formulaire({ tenantId: "t1" })),
      ),
    ).toBe(VERS_LA_CLE);
    expect(base.ecritures).toBe(0);
    expect(base.organisation!.dpaReference).toBe("DPA-2026-003");
    expect(audit).not.toHaveBeenCalled();
  });
});
