// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les actions serveur et les routes de la console de la plateforme contrôlent
// leur accès comme ses pages.
//
// lib/acces-console.test.ts lit les sources : chaque action, chaque route
// commence par la garde. Ici on les appelle toutes, à travers la vraie garde,
// et on regarde ce qui se passe quand elle refuse : la réponse est celle
// d'une page, et rien n'est lu ni écrit.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { etat, espion } = vi.hoisted(() => {
  const etat = {
    session: null as unknown,
    cles: 1,
    preuve: undefined as string | undefined,
    /** Ce que la base répond, par « table.méthode ». Rien par défaut. */
    reponses: {} as Record<string, unknown>,
    /** Lectures et écritures en base, hors de la garde. */
    tables: [] as string[],
    /** Tout ce qui sort : journal, courrier, facturation, génération. */
    appels: [] as string[],
    journal: [] as unknown[],
  };
  const espion =
    (nom: string, rendu: unknown = null) =>
    async () => {
      etat.appels.push(nom);
      return rendu;
    };
  return { etat, espion };
});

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
vi.mock("next/cache", () => ({
  revalidatePath: () => {
    etat.appels.push("revalidatePath");
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nom: string) =>
      nom === "wac_fresh" && etat.preuve !== undefined
        ? { value: etat.preuve }
        : undefined,
  }),
}));

// La garde est la vraie. On lui fournit ce qu'elle lit : la session, le
// nombre de clés enregistrées et la preuve de clé.
vi.mock("@/lib/auth", () => ({ auth: async () => etat.session }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantAccess: async () => null,
}));
vi.mock("@/lib/webauthn", () => ({
  WEBAUTHN_FRESH_COOKIE: "wac_fresh",
  // La vraie preuve est signée et datée (lib/preuves-de-connexion.test.ts).
  // Celle de l'essai dit seulement pour quel compte elle vaut.
  verifyFreshAuth: (preuve: string, userId: string) =>
    preuve === `preuve-de-${userId}`,
}));
vi.mock("@/lib/db", () => {
  const table = (nom: string) =>
    new Proxy(
      {},
      {
        get: (_cible, methode) =>
          typeof methode === "string"
            ? async () => {
                const cle = `${nom}.${methode}`;
                etat.tables.push(cle);
                return etat.reponses[cle] ?? null;
              }
            : undefined,
      },
    );
  return {
    db: new Proxy(
      {},
      {
        get: (_cible, nom) => {
          if (typeof nom !== "string") return undefined;
          // Seule lecture de la garde : elle ne compte pas parmi les autres.
          if (nom === "webAuthnCredential") {
            return { count: async () => etat.cles };
          }
          if (nom === "$transaction") {
            return async () => {
              etat.tables.push("$transaction");
              return null;
            };
          }
          return table(nom);
        },
      },
    ),
  };
});

vi.mock("@/lib/audit", () => ({
  auditLog: async (ligne: unknown) => {
    etat.appels.push("auditLog");
    etat.journal.push(ligne);
    return true;
  },
  AuditActions: new Proxy({}, { get: (_cible, nom) => String(nom) }),
}));
vi.mock("@/lib/catalog-seeder", () => ({}));
vi.mock("@/lib/catalog-runner", () => ({
  reseedCatalogViaTsx: espion("reseedCatalogViaTsx"),
}));
vi.mock("@/lib/tenant-provisioning", () => ({
  provisionTenantWithAdmin: espion("provisionTenantWithAdmin"),
}));
vi.mock("@/lib/invite-email", () => ({
  sendInviteMagicLink: espion("sendInviteMagicLink", { ok: true }),
}));
vi.mock("@/lib/facturation/rattrapage", () => ({
  paiementsAFacturer: espion("paiementsAFacturer", []),
}));
vi.mock("@/lib/facturation/notification", () => ({
  notifierCoordonneesRequises: espion("notifierCoordonneesRequises"),
  notifierFactureEmise: espion("notifierFactureEmise"),
}));
vi.mock("@/lib/facturation/coordonnees", () => ({
  validerCoordonnees: () => {
    etat.appels.push("validerCoordonnees");
    return { ok: false, erreurs: {} };
  },
}));
vi.mock("@/lib/facturation/vies", () => ({
  verifierTvaIntra: espion("verifierTvaIntra"),
}));
vi.mock("@/lib/facturation/au-paiement", () => ({
  facturerPaiement: espion("facturerPaiement"),
}));
vi.mock("@/lib/reseller/facturation", () => ({
  facturerRevendeur: espion("facturerRevendeur"),
  referenceFactureRevendeur: () => "reference",
}));
vi.mock("@/lib/anssi/admins-inventory", () => ({
  listPrivilegedAccounts: espion("listPrivilegedAccounts", []),
  toCsv: () => "adresse;role\n",
}));
vi.mock("@react-pdf/renderer", () => ({
  renderToBuffer: espion("renderToBuffer", new Uint8Array([1])),
}));
vi.mock("@/lib/reseller/devis-pdf", () => ({ DevisRevendeurPdf: () => null }));

import * as devis from "@/app/api/superadmin/devis-revendeur/route";
import * as exportInventaire from "./admins-by-tenant/export.csv/route";
import * as catalogue from "./catalog/actions";
import * as creation from "./tenants/actions";
import * as fiche from "./tenants/[id]/actions";
import * as administrateurs from "./tenants/[id]/admins/actions";
import * as contrats from "./tenants/[id]/contrat-actions";

const MODULES: Record<string, Record<string, unknown>> = {
  "app/api/superadmin/devis-revendeur/route.tsx": devis,
  "app/superadmin/admins-by-tenant/export.csv/route.ts": exportInventaire,
  "app/superadmin/catalog/actions.ts": catalogue,
  "app/superadmin/tenants/[id]/actions.ts": fiche,
  "app/superadmin/tenants/[id]/admins/actions.ts": administrateurs,
  "app/superadmin/tenants/[id]/contrat-actions.ts": contrats,
  "app/superadmin/tenants/actions.ts": creation,
};

type Appelable = (...arguments_: unknown[]) => Promise<unknown>;

/** Chaque fonction exportée : une action serveur, ou la méthode d'une route. */
const POINTS_D_ENTREE = Object.entries(MODULES).flatMap(([fichier, module]) =>
  Object.entries(module)
    .filter(([, valeur]) => typeof valeur === "function")
    .map(([nom, fonction]) => ({
      nom: `${fichier} : ${nom}`,
      appeler: fonction as Appelable,
    })),
);

const VERS_LA_CLE = "/connexion?step-up=1&next=/superadmin";
const OPERATEUR = {
  user: {
    id: "op1",
    email: "operateur@humanix.example",
    role: "SUPERADMIN",
    tenantId: "t-plateforme",
  },
  expires: "",
};

beforeEach(() => {
  etat.session = null;
  etat.cles = 1;
  etat.preuve = undefined;
  etat.reponses = {};
  etat.tables = [];
  etat.appels = [];
  etat.journal = [];
});

describe("l'essai couvre toute la console", () => {
  const RACINE = process.cwd();

  function fichiersDeCode(dossier: string): string[] {
    const resultat: string[] = [];
    const parcourir = (d: string) => {
      for (const entree of readdirSync(d)) {
        const chemin = path.join(d, entree);
        if (statSync(chemin).isDirectory()) parcourir(chemin);
        else if (/\.tsx?$/.test(entree) && !/\.test\.tsx?$/.test(entree))
          resultat.push(chemin);
      }
    };
    parcourir(path.join(RACINE, dossier));
    return resultat;
  }

  it("chaque fichier d'actions et chaque route de la console est appelé ici", () => {
    // Un fichier d'actions s'ouvre par la directive, après ses commentaires.
    const DIRECTIVE =
      /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/;
    const surLeDisque = ["app/superadmin", "app/api/superadmin"]
      .flatMap(fichiersDeCode)
      .filter(
        (f) =>
          /[\\/]route\.tsx?$/.test(f) ||
          DIRECTIVE.test(readFileSync(f, "utf8")),
      )
      .map((f) => path.relative(RACINE, f).split(path.sep).join("/"))
      .sort();
    expect(Object.keys(MODULES).sort()).toEqual(surLeDisque);
  });

  it("dix-huit actions et deux routes au moins", () => {
    expect(POINTS_D_ENTREE.length).toBeGreaterThanOrEqual(20);
  });
});

const REFUS = [
  {
    cas: "sans session",
    poser: () => {
      etat.session = null;
    },
    vers: VERS_LA_CLE,
  },
  {
    cas: "avec un rôle d'administration d'espace",
    poser: () => {
      etat.session = {
        user: { id: "a1", role: "ADMIN", tenantId: "t1" },
        expires: "",
      };
      etat.preuve = "preuve-de-a1";
    },
    vers: "/admin",
  },
  {
    cas: "sans clé de sécurité enregistrée",
    poser: () => {
      etat.session = OPERATEUR;
      etat.cles = 0;
      etat.preuve = "preuve-de-op1";
    },
    vers: "/profil/securite?force-webauthn=1",
  },
  {
    cas: "sans preuve de clé",
    poser: () => {
      etat.session = OPERATEUR;
    },
    vers: VERS_LA_CLE,
  },
  {
    cas: "avec la preuve de clé d'un autre compte",
    poser: () => {
      etat.session = OPERATEUR;
      etat.preuve = "preuve-de-op2";
    },
    vers: VERS_LA_CLE,
  },
];

describe.each(REFUS)("$cas", ({ poser, vers }) => {
  it.each(POINTS_D_ENTREE)(
    "$nom répond comme une page et ne touche à rien",
    async ({ appeler }) => {
      poser();
      const issue = await appeler(new FormData(), new FormData(), "ADMIN").then(
        () => "l'appel a abouti",
        (erreur: unknown) => erreur,
      );
      expect(issue).toBeInstanceOf(Redirection);
      expect((issue as Redirection).vers).toBe(vers);
      expect(etat.tables).toEqual([]);
      expect(etat.appels).toEqual([]);
    },
  );
});

describe("avec une session de la plateforme, une clé enregistrée et sa preuve récente", () => {
  beforeEach(() => {
    etat.session = OPERATEUR;
    etat.preuve = "preuve-de-op1";
  });

  it("une action passe la garde et lit la base", async () => {
    await expect(
      administrateurs.revokeExternalAdminMembership("t1", "u2"),
    ).resolves.toEqual({ ok: false, error: "not_found" });
    expect(etat.tables).toEqual(["tenantMembership.findUnique"]);
  });

  it("le journal nomme le compte que la garde a contrôlé", async () => {
    etat.reponses["tenantMembership.findUnique"] = {
      role: "ADMIN",
      user: { email: "externe@entreprise.example" },
    };
    await expect(
      administrateurs.revokeExternalAdminMembership("t1", "u2"),
    ).resolves.toEqual({ ok: true });
    expect(etat.tables).toEqual([
      "tenantMembership.findUnique",
      "tenantMembership.delete",
    ]);
    expect(etat.journal).toHaveLength(1);
    expect(etat.journal[0]).toMatchObject({
      action: "TENANT_MEMBERSHIP_REVOKED",
      tenantId: "t1",
      actor: {
        userId: "op1",
        email: "operateur@humanix.example",
        role: "SUPERADMIN",
      },
    });
  });

  it("une action de formulaire passe la garde et lit sa saisie", async () => {
    // Sans organisation désignée, l'action s'arrête sur sa propre règle :
    // elle a donc dépassé la garde.
    await expect(fiche.deactivateTenant(new FormData())).rejects.toThrow(
      "tenantId requis",
    );
    expect(etat.tables).toEqual([]);
  });

  it("la route d'export répond", async () => {
    const reponse = await exportInventaire.GET();
    expect(reponse.status).toBe(200);
    expect(reponse.headers.get("Content-Type")).toContain("text/csv");
    expect(etat.appels).toEqual(["listPrivilegedAccounts"]);
  });

  it("la route du devis lit ses paramètres", async () => {
    const reponse = await devis.GET(
      new Request("https://humanix.example/api/superadmin/devis-revendeur"),
    );
    expect(reponse.status).toBe(400);
    expect(etat.appels).toEqual([]);
  });
});
