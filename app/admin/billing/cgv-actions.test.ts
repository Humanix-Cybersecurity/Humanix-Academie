// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Qui accepte les CGV en vigueur au nom d'une organisation deja abonnee, et
// ce qui en reste.
//
// Les CGV disent que le contrat de sous-traitance « est accepte avec les
// presentes CGV lors de la commande » pour les offres souscrites en ligne.
// Une organisation abonnee avant leur version 1.1 n'a pas pu l'accepter
// ainsi : son compte ADMIN le fait depuis /admin/billing. C'est un
// engagement contractuel : seul ce compte le prend, sur une case cochee, et
// la phrase acceptee est gardee au journal d'audit.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { CGV_VERSION } from "@/lib/legal/versions";
import { phraseAcceptationCgv } from "@/lib/legal/contrat-sous-traitance";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => session() }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

// En vrai, redirect() ne rend jamais la main : il leve. La doublure aussi.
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
  paymentProvider: string | null;
  cgvVersion: string | null;
  cgvAcceptedAt: Date | null;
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

import { accepterCgvEnVigueur } from "./cgv-actions";

function formulaire(champs: Record<string, string> = {}): FormData {
  const f = new FormData();
  for (const [cle, valeur] of Object.entries(champs)) f.set(cle, valeur);
  return f;
}

function connecter(role: string | null) {
  session.mockResolvedValue(
    role
      ? { user: { id: "u1", email: "camille@entreprise.example", role } }
      : null,
  );
}

/** Lance l'action et rend l'adresse vers laquelle elle redirige. */
async function accepter(champs: Record<string, string> = { accepte: "on" }) {
  try {
    await accepterCgvEnVigueur(formulaire(champs));
  } catch (e) {
    if (e instanceof Redirection) return e.vers;
    throw e;
  }
  throw new Error("l'action n'a pas redirige");
}

beforeEach(() => {
  session.mockReset();
  audit.mockReset();
  base.ecritures = 0;
  base.organisation = {
    id: "t1",
    name: "Entreprise Exemple",
    paymentProvider: "mollie",
    cgvVersion: null,
    cgvAcceptedAt: null,
  };
});

describe("le compte ADMIN d'une organisation abonnee en ligne", () => {
  it("accepte la version en vigueur : version et date sont ecrites", async () => {
    connecter("ADMIN");
    const avant = Date.now();
    expect(await accepter()).toBe("/admin/billing?cgv=acceptees#cgv");
    expect(base.organisation!.cgvVersion).toBe(CGV_VERSION);
    expect(base.organisation!.cgvAcceptedAt!.getTime()).toBeGreaterThanOrEqual(
      avant,
    );
    expect(base.ecritures).toBe(1);
  });

  it("le journal d'audit garde qui, quelle version, et la phrase acceptee", async () => {
    connecter("ADMIN");
    await accepter();
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      tenantId: "t1",
      actor: {
        userId: "u1",
        email: "camille@entreprise.example",
        role: "ADMIN",
      },
      target: { type: "cgv", id: "t1", label: "Entreprise Exemple" },
      metadata: {
        version: CGV_VERSION,
        versionPrecedente: null,
        texte: phraseAcceptationCgv("Entreprise Exemple"),
      },
    });
  });

  it("remplace une version anterieure, et le journal dit laquelle", async () => {
    connecter("ADMIN");
    base.organisation!.cgvVersion = "1.0";
    base.organisation!.cgvAcceptedAt = new Date("2026-08-17T10:00:00Z");
    expect(await accepter()).toBe("/admin/billing?cgv=acceptees#cgv");
    expect(base.organisation!.cgvVersion).toBe(CGV_VERSION);
    expect(base.organisation!.cgvAcceptedAt!.getFullYear()).toBeGreaterThan(
      2025,
    );
    expect(base.organisation!.cgvAcceptedAt).not.toEqual(
      new Date("2026-08-17T10:00:00Z"),
    );
    expect(audit.mock.calls[0][0]).toMatchObject({
      metadata: { versionPrecedente: "1.0" },
    });
  });

  it("deja acceptee : rien n'est reecrit, la date d'origine reste", async () => {
    connecter("ADMIN");
    const origine = new Date("2026-10-01T08:00:00Z");
    base.organisation!.cgvVersion = CGV_VERSION;
    base.organisation!.cgvAcceptedAt = origine;
    expect(await accepter()).toBe("/admin/billing?cgv=deja#cgv");
    expect(base.organisation!.cgvAcceptedAt).toBe(origine);
    expect(base.ecritures).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });
});

describe("ce qui ne vaut pas acceptation", () => {
  it.each<Record<string, string>>([
    {},
    { accepte: "" },
    { accepte: "true" },
    { accepte: "1" },
  ])("sans la case cochee, rien n'est ecrit : %j", async (champs) => {
    connecter("ADMIN");
    expect(await accepter(champs)).toBe("/admin/billing?cgv=a-cocher#cgv");
    expect(base.ecritures).toBe(0);
    expect(audit).not.toHaveBeenCalled();
  });

  it.each(["RSSI", "MANAGER", "LEARNER", null])(
    "un compte %s ne s'engage pas au nom de l'organisation",
    async (role) => {
      connecter(role);
      expect(await accepter()).toBe("/admin");
      expect(base.ecritures).toBe(0);
      expect(audit).not.toHaveBeenCalled();
    },
  );

  it("l'operateur de la plateforme non plus : il serait juge et partie", async () => {
    connecter("SUPERADMIN");
    expect(await accepter()).toBe("/admin");
    expect(base.ecritures).toBe(0);
  });

  it.each([null, "", "virement"])(
    "une organisation qui n'a pas souscrit en ligne (%j) : son contrat se signe a part",
    async (paymentProvider) => {
      connecter("ADMIN");
      base.organisation!.paymentProvider = paymentProvider;
      expect(await accepter()).toBe("/admin/billing?cgv=hors-ligne#cgv");
      expect(base.ecritures).toBe(0);
      expect(audit).not.toHaveBeenCalled();
    },
  );

  it("une organisation introuvable : rien", async () => {
    connecter("ADMIN");
    base.organisation = null;
    expect(await accepter()).toBe("/admin");
    expect(audit).not.toHaveBeenCalled();
  });
});
