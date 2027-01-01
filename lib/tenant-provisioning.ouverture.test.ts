// SPDX-License-Identifier: AGPL-3.0-or-later
//
// verifierOuverture dit AVANT le paiement ce que provisionTenantWithAdmin
// dira APRES. Ces tests tiennent l'accord des deux.
//
// Une regle que l'ouverture applique et que le controle oublie laisse un
// premier paiement encaisse, un abonnement cree, et aucun espace en face.
// Chaque cas est donc joue deux fois : par le controle, puis par l'ouverture.
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  // Les ecritures que ces tests regardent.
  const regardees = {
    tenant: { create: vi.fn() },
    user: { create: vi.fn(), update: vi.fn() },
  };
  // La transaction de l'ouverture peut ecrire ailleurs : le double accepte
  // toute autre ecriture. Ces tests jugent l'avis rendu ; ce que l'ouverture
  // ecrit se juge dans tenant-provisioning.test.ts.
  const autreEcriture = vi.fn(async () => ({ count: 0 }));
  const tx = new Proxy(regardees, {
    get(tables, table) {
      if (typeof table !== "string" || table === "then") return undefined;
      const connues: Record<string, unknown> =
        (tables as Record<string, Record<string, unknown>>)[table] ?? {};
      return new Proxy(connues, {
        get: (methodes, methode) =>
          typeof methode === "string" && methode !== "then"
            ? (methodes[methode] ?? autreEcriture)
            : undefined,
      });
    },
  });
  return {
    userFindUnique: vi.fn(),
    tenantFindUnique: vi.fn(),
    tenantFindFirst: vi.fn(),
    transaction: vi.fn(),
    tx,
    autreEcriture,
  };
});

vi.mock("@/lib/db", () => ({
  db: {
    user: { findUnique: m.userFindUnique },
    tenant: { findUnique: m.tenantFindUnique, findFirst: m.tenantFindFirst },
    $transaction: m.transaction,
  },
}));
vi.mock("@/lib/audit", () => ({
  auditLog: vi.fn(async () => true),
  AuditActions: new Proxy({}, { get: (_t, prop) => String(prop) }),
}));

import {
  planOuvreUnEspace,
  provisionTenantWithAdmin,
  verifierOuverture,
  type RefusAvantOuverture,
} from "./tenant-provisioning";
import { COMMUNITY_TENANT_SLUG } from "./tenant-community";
import type { PlanId } from "./plans";

type Compte = { id: string; name: string | null; tenant: { slug: string } };

type Cas = {
  titre: string;
  email?: string;
  organisation?: string;
  plan?: PlanId;
  /** Le compte que l'adresse a deja, s'il y en a un. */
  compte?: Compte;
  /** Les adresses d'espace deja prises : une liste, ou toutes. */
  prises?: string[] | "toutes";
  attendu: "ok" | RefusAvantOuverture;
  /** L'adresse d'espace que l'ouverture retient, quand le cas la juge. */
  adresseRetenue?: string;
};

const CAS: Cas[] = [
  {
    titre: "adresse neuve, nom ordinaire, offre Pro",
    attendu: "ok",
    adresseRetenue: "entreprise-exemple",
  },
  {
    titre: "adresse qui a un compte dans la Communaute",
    compte: {
      id: "u-communaute",
      name: null,
      tenant: { slug: COMMUNITY_TENANT_SLUG },
    },
    attendu: "ok",
  },
  {
    titre: "nom accentue : il reste des lettres latines",
    organisation: "Société Générale d'Électricité",
    attendu: "ok",
  },
  {
    titre: "nom deja porte par un espace : l'adresse prend un suffixe",
    prises: ["entreprise-exemple"],
    attendu: "ok",
    adresseRetenue: "entreprise-exemple-1",
  },
  {
    titre: "adresse sans extension de domaine",
    email: "direction@entreprise",
    attendu: "invalid_email",
  },
  {
    titre: "adresse coupee par une espace",
    email: "dir ection@entreprise.example",
    attendu: "invalid_email",
  },
  {
    titre: "adresse a deux arobases",
    email: "direction@siege@entreprise.example",
    attendu: "invalid_email",
  },
  {
    titre: "adresse demesuree",
    email: `${"a".repeat(250)}@entreprise.example`,
    attendu: "invalid_email",
  },
  { titre: "offre Starter", plan: "starter", attendu: "invalid_plan" },
  {
    titre: "offre Starter et adresse mal formee : l'adresse est dite d'abord",
    plan: "starter",
    email: "direction@entreprise",
    attendu: "invalid_email",
  },
  {
    titre: "adresse qui a deja un compte dans un espace client",
    compte: { id: "u-client", name: "Camille", tenant: { slug: "braver" } },
    attendu: "email_already_on_other_tenant",
  },
  {
    titre: "nom sans lettre latine ni chiffre",
    organisation: "Ελληνική Εταιρεία",
    attendu: "community_slug_collision",
  },
  {
    titre: "nom fait de ponctuation",
    organisation: "!!! ???",
    attendu: "community_slug_collision",
  },
  {
    titre: "nom reserve a la Communaute",
    organisation: "Humanix Community",
    attendu: "community_slug_collision",
  },
  {
    titre: "nom dont toutes les adresses d'espace sont prises",
    prises: "toutes",
    attendu: "community_slug_collision",
  },
];

function demande(cas: Cas) {
  return {
    email: cas.email ?? "direction@entreprise.example",
    organizationName: cas.organisation ?? "Entreprise Exemple",
    plan: cas.plan ?? ("pro" as PlanId),
  };
}

function poserLaBase(cas: Cas) {
  m.userFindUnique.mockResolvedValue(cas.compte ?? null);
  m.tenantFindUnique.mockImplementation(
    async ({ where }: { where: { slug: string } }) => {
      const prise =
        cas.prises === "toutes" || (cas.prises ?? []).includes(where.slug);
      return prise ? { id: `espace-${where.slug}` } : null;
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  m.tenantFindFirst.mockResolvedValue(null);
  m.tx.tenant.create.mockResolvedValue({ id: "espace-neuf" });
  m.tx.user.create.mockResolvedValue({ id: "compte-neuf" });
  m.tx.user.update.mockResolvedValue({ id: "compte-rattache" });
  m.transaction.mockImplementation(async (fn: (tx: typeof m.tx) => unknown) =>
    fn(m.tx),
  );
});

describe("le controle et l'ouverture disent la meme chose", () => {
  describe.each(CAS)("$titre", (cas) => {
    it(`le controle repond ${cas.attendu}`, async () => {
      poserLaBase(cas);
      const avis = await verifierOuverture(demande(cas));
      expect(avis).toEqual(
        cas.attendu === "ok"
          ? { ok: true }
          : { ok: false, reason: cas.attendu },
      );
    });

    it("l'ouverture repond pareil", async () => {
      poserLaBase(cas);
      const r = await provisionTenantWithAdmin({
        ...demande(cas),
        paymentCustomerId: "cst_essai",
        paymentSubscriptionId: "sub_essai",
        source: "mollie-webhook",
      });
      if (cas.attendu === "ok") {
        expect(r.ok).toBe(true);
      } else {
        expect(r).toEqual({ ok: false, reason: cas.attendu });
      }
      if (cas.adresseRetenue) {
        expect(m.tx.tenant.create).toHaveBeenCalledWith(
          expect.objectContaining({
            data: expect.objectContaining({ slug: cas.adresseRetenue }),
          }),
        );
      }
    });
  });
});

describe("le controle ne fait que lire", () => {
  it("n'ouvre aucune transaction, quel que soit le cas", async () => {
    for (const cas of CAS) {
      poserLaBase(cas);
      await verifierOuverture(demande(cas));
    }
    expect(m.transaction).not.toHaveBeenCalled();
    expect(m.tx.tenant.create).not.toHaveBeenCalled();
    expect(m.tx.user.create).not.toHaveBeenCalled();
    expect(m.tx.user.update).not.toHaveBeenCalled();
    expect(m.autreEcriture).not.toHaveBeenCalled();
  });

  it.each([
    ["une adresse mal formee", { email: "direction@entreprise" }],
    ["l'offre Starter", { plan: "starter" as PlanId }],
  ])("refuse %s sans lire la base", async (_titre, surcharge) => {
    const avis = await verifierOuverture({
      ...demande({ titre: "", attendu: "ok" }),
      ...surcharge,
    });
    expect(avis.ok).toBe(false);
    expect(m.userFindUnique).not.toHaveBeenCalled();
    expect(m.tenantFindUnique).not.toHaveBeenCalled();
  });

  it("cherche le compte sous l'adresse normalisee, comme l'ouverture", async () => {
    poserLaBase({ titre: "", attendu: "ok" });
    await verifierOuverture({
      ...demande({ titre: "", attendu: "ok" }),
      email: "  Direction@Entreprise.Example ",
    });
    expect(m.userFindUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "direction@entreprise.example" },
      }),
    );
  });

  // Une base qui ne repond pas n'est pas un accord : c'est a l'appelant de
  // ne pas ouvrir le paiement.
  it("laisse remonter une panne de la base", async () => {
    m.userFindUnique.mockRejectedValue(new Error("base injoignable"));
    await expect(
      verifierOuverture(demande({ titre: "", attendu: "ok" })),
    ).rejects.toThrow("base injoignable");
  });
});

describe("planOuvreUnEspace", () => {
  it("Starter n'ouvre pas d'espace payant", () => {
    expect(planOuvreUnEspace("starter")).toBe(false);
  });

  it.each(["pro", "enterprise"] as PlanId[])("%s en ouvre un", (plan) => {
    expect(planOuvreUnEspace(plan)).toBe(true);
  });
});
