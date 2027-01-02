// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Supprimer un compte : une seule porte, et les trois chemins qui la prennent.
//
// Une ligne de liste de destinataires porte en clair l'adresse, le nom et le
// service d'une personne. Le schéma la détache quand le compte est supprimé,
// il ne la supprime pas : `supprimerCompte` la retire dans la même écriture.
// Trois parties :
//   1. la porte, geste par geste, sur une base qui note chaque appel ;
//   2. la console d'espace, l'effacement demandé par la personne et
//      l'annuaire (SCIM) : chacun supprime par la porte, et ses refus
//      n'ouvrent aucune écriture ;
//   3. les sources : aucun autre code ne supprime un compte, et la liste des
//      chemins qui le font est tenue ici.
//
// Le choix des lignes par la base (casse, espace, lien) relève de Prisma et
// de PostgreSQL : ce test fixe la condition qui leur est transmise.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Appel = {
  table: string;
  methode: string;
  args: Record<string, unknown>;
  /** L'écriture groupée dans laquelle l'appel est fait, ou null. */
  groupe: number | null;
};

type Compte = {
  id: string;
  tenantId: string;
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type Session = {
  user: { id: string; email: string; role: string; tenantId: string };
};

const { etat } = vi.hoisted(() => ({
  etat: {
    /** Appels à la base, lignes d'audit et fermeture de session, dans l'ordre. */
    journal: [] as Appel[],
    /** Le numéro de la dernière écriture groupée ouverte. */
    numero: 0,
    groupes: [] as { numero: number; issue: "validée" | "annulée" }[],
    comptes: new Map<string, Compte>(),
    session: null as Session | null,
    /** Ce que rend la vérification de la clé d'API de l'annuaire. */
    cle: {} as Record<string, unknown>,
    /** L'espace sur lequel la console est ouverte. */
    espaceActif: "t1",
    /** Fait échouer l'appel pour lequel elle rend vrai. */
    panne: null as null | ((appel: Appel) => boolean),
  },
}));

vi.mock("@/lib/db", () => {
  function compteVise(args: Record<string, unknown>): Compte | undefined {
    const where = (args.where ?? {}) as { id?: string; tenantId?: string };
    const compte = where.id ? etat.comptes.get(where.id) : undefined;
    if (!compte) return undefined;
    if (where.tenantId !== undefined && where.tenantId !== compte.tenantId) {
      return undefined;
    }
    return compte;
  }

  function table(nom: string, groupe: () => number | null) {
    return new Proxy(
      {},
      {
        get: (_cible, methode) => {
          if (typeof methode !== "string") return undefined;
          return async (args: Record<string, unknown> = {}) => {
            const appel = { table: nom, methode, args, groupe: groupe() };
            etat.journal.push(appel);
            if (etat.panne?.(appel)) throw new Error("panne de l'essai");
            if (nom === "user") {
              const compte = compteVise(args);
              if (methode === "findUnique" || methode === "findFirst") {
                return compte ? { ...compte } : null;
              }
              if (!compte) throw new Error("compte introuvable");
              if (methode === "delete") etat.comptes.delete(compte.id);
              if (methode === "update") Object.assign(compte, args.data);
              return { ...compte };
            }
            if (methode === "deleteMany") return { count: 2 };
            return {};
          };
        },
      },
    );
  }

  const client = (groupe: () => number | null) =>
    new Proxy(
      {},
      {
        get: (_cible, nom) => {
          if (typeof nom !== "string") return undefined;
          if (nom === "$transaction") {
            return async (ecriture: (tx: unknown) => Promise<unknown>) => {
              const courant = ++etat.numero;
              try {
                const rendu = await ecriture(client(() => courant));
                etat.groupes.push({ numero: courant, issue: "validée" });
                return rendu;
              } catch (erreur) {
                etat.groupes.push({ numero: courant, issue: "annulée" });
                throw erreur;
              }
            };
          }
          return table(nom, groupe);
        },
      },
    );

  // Un appel fait sur `db` pendant qu'une écriture groupée est ouverte lui
  // échappe : il est noté hors groupe, et le test le voit.
  return { db: client(() => null) };
});

vi.mock("@/lib/auth", () => ({
  auth: async () => etat.session,
  signOut: async (args: Record<string, unknown>) => {
    etat.journal.push({
      table: "session",
      methode: "signOut",
      args,
      groupe: null,
    });
  },
}));
vi.mock("@/lib/audit", () => ({
  auditLog: async (args: { action: string } & Record<string, unknown>) => {
    etat.journal.push({
      table: "audit",
      methode: args.action,
      args,
      groupe: null,
    });
    return true;
  },
  AuditActions: new Proxy({}, { get: (_cible, nom) => String(nom) }),
  AuditOutcomes: new Proxy({}, { get: (_cible, nom) => String(nom) }),
  readIpFromHeaders: () => null,
}));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => etat.espaceActif,
}));
vi.mock("@/lib/tenant-membership", () => ({
  canActAsAdminInTenant: async () => true,
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
// On remplace la vérification de la clé de l'annuaire, pas la lecture de ses
// portées.
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: async () => etat.cle,
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));

import { deleteUser } from "@/app/admin/actions";
import { requestSelfErasure } from "@/app/profil/donnees/actions";
import { DELETE } from "@/app/scim/v2/Users/[id]/route";
import { supprimerCompte } from "./suppression-compte";

const nom = (a: Appel) => `${a.table}.${a.methode}`;

/** Les appels faits dans une écriture groupée, dans l'ordre. */
function dansLeGroupe(numero: number): Appel[] {
  return etat.journal.filter((a) => a.groupe === numero);
}

/** Le fil des gestes : chaque écriture groupée compte pour un seul. */
function fil(): string[] {
  const gestes: string[] = [];
  for (const a of etat.journal) {
    const geste = a.groupe === null ? nom(a) : `écriture ${a.groupe}`;
    if (gestes[gestes.length - 1] !== geste) gestes.push(geste);
  }
  return gestes;
}

/** Les gestes de la porte, dans l'ordre où elle les fait. */
const PORTE = [
  "user.findUniqueOrThrow",
  "phishingRecipientListEntry.deleteMany",
  "user.delete",
];

/** La condition qui retrouve les lignes de liste d'un compte. */
const lignesDe = (compte: { id: string; email: string; tenantId: string }) => ({
  where: {
    OR: [
      { userId: compte.id },
      {
        email: { equals: compte.email, mode: "insensitive" },
        list: { tenantId: compte.tenantId },
      },
    ],
  },
});

function compte(id: string, suite: Partial<Compte> = {}): Compte {
  const c: Compte = {
    id,
    tenantId: "t1",
    email: `${id}@client.example`,
    name: null,
    role: "LEARNER",
    service: null,
    isActive: true,
    createdAt: new Date("2026-01-05T08:00:00Z"),
    updatedAt: new Date("2026-01-05T08:00:00Z"),
    ...suite,
  };
  etat.comptes.set(id, c);
  return c;
}

const session = (c: Compte, suite: Partial<Session["user"]> = {}): Session => ({
  user: {
    id: c.id,
    email: c.email,
    role: c.role,
    tenantId: c.tenantId,
    ...suite,
  },
});

beforeEach(() => {
  etat.journal = [];
  etat.numero = 0;
  etat.groupes = [];
  etat.comptes.clear();
  etat.session = null;
  etat.cle = {
    ok: true,
    tenantId: "t1",
    apiKeyId: "k1",
    scopes: ["read", "scim"],
  };
  etat.espaceActif = "t1";
  etat.panne = null;
});

// ---------------------------------------------------------------------------
// 1. La porte.
// ---------------------------------------------------------------------------

describe("supprimerCompte", () => {
  it("retire le compte des listes puis le supprime, dans une seule écriture groupée", async () => {
    compte("u1");

    await supprimerCompte("u1");

    expect(etat.groupes).toEqual([{ numero: 1, issue: "validée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE);
    expect(etat.journal.filter((a) => a.groupe === null)).toEqual([]);
    expect(etat.comptes.has("u1")).toBe(false);
  });

  it("retrouve ses lignes par le lien, et par l'adresse dans les listes de son espace", async () => {
    const c = compte("u1", { email: "Camille@Client.example" });

    await supprimerCompte("u1");

    const [, retrait, suppression] = dansLeGroupe(1);
    expect(retrait.args).toEqual(lignesDe(c));
    expect(suppression.args).toEqual({ where: { id: "u1" } });
  });

  it("lit l'adresse et l'espace du compte dans la base, au moment de le supprimer", async () => {
    compte("u1");

    await supprimerCompte("u1");

    expect(dansLeGroupe(1)[0].args).toEqual({
      where: { id: "u1" },
      select: { id: true, email: true, tenantId: true },
    });
  });

  it("une suppression qui échoue annule le retrait des listes", async () => {
    compte("u1");
    etat.panne = (a) => nom(a) === "user.delete";

    await expect(supprimerCompte("u1")).rejects.toThrow("panne de l'essai");

    expect(etat.groupes).toEqual([{ numero: 1, issue: "annulée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE);
    expect(etat.comptes.has("u1")).toBe(true);
  });

  it("un retrait qui échoue ne supprime pas le compte", async () => {
    compte("u1");
    etat.panne = (a) => a.table === "phishingRecipientListEntry";

    await expect(supprimerCompte("u1")).rejects.toThrow("panne de l'essai");

    expect(etat.groupes).toEqual([{ numero: 1, issue: "annulée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE.slice(0, 2));
    expect(etat.comptes.has("u1")).toBe(true);
  });

  it("un compte introuvable : rien n'est retiré, rien n'est supprimé", async () => {
    await expect(supprimerCompte("absent")).rejects.toThrow(
      "compte introuvable",
    );

    expect(etat.groupes).toEqual([{ numero: 1, issue: "annulée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE.slice(0, 1));
  });
});

// ---------------------------------------------------------------------------
// 2. Les trois chemins.
// ---------------------------------------------------------------------------

describe("la console d'espace supprime un compte", () => {
  it("par la porte, puis l'écrit au journal d'audit", async () => {
    const admin = compte("admin", { role: "ADMIN" });
    const cible = compte("u1", { email: "Camille@Client.example" });
    etat.session = session(admin);

    await expect(deleteUser("u1")).resolves.toEqual({ ok: true });

    expect(fil()).toEqual([
      "user.findUnique",
      "écriture 1",
      "audit.USER_DELETED",
    ]);
    expect(etat.groupes).toEqual([{ numero: 1, issue: "validée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE);
    expect(dansLeGroupe(1)[1].args).toEqual(lignesDe(cible));
    expect(etat.comptes.has("u1")).toBe(false);
  });

  it.each([
    ["son propre compte", "admin", "cannot_delete_self"],
    ["le compte d'un autre espace", "ailleurs", "not_found"],
    ["un compte de même rang", "pair", "forbidden"],
    ["un compte qui n'existe pas", "absent", "not_found"],
  ])("refuse %s sans ouvrir d'écriture", async (_cas, id, erreur) => {
    const admin = compte("admin", { role: "ADMIN" });
    compte("ailleurs", { tenantId: "t2" });
    compte("pair", { role: "ADMIN" });
    etat.session = session(admin);

    await expect(deleteUser(id)).rejects.toThrow(erreur);

    expect(etat.groupes).toEqual([]);
    expect(etat.journal.map(nom)).not.toContain(PORTE[1]);
    expect(etat.comptes.size).toBe(3);
  });

  it("une suppression qui échoue n'écrit rien au journal d'audit", async () => {
    const admin = compte("admin", { role: "ADMIN" });
    compte("u1");
    etat.session = session(admin);
    etat.panne = (a) => nom(a) === "user.delete";

    await expect(deleteUser("u1")).rejects.toThrow("panne de l'essai");

    expect(etat.groupes).toEqual([{ numero: 1, issue: "annulée" }]);
    expect(fil()).toEqual(["user.findUnique", "écriture 1"]);
  });
});

describe("la personne efface son compte", () => {
  const CONFIRMATION = "EFFACER MON COMPTE";

  it("par la porte, entre la demande et le compte rendu, puis la session se ferme", async () => {
    const moi = compte("u1");
    etat.session = session(moi);

    await expect(requestSelfErasure(CONFIRMATION)).resolves.toEqual({
      ok: true,
    });

    expect(fil()).toEqual([
      "audit.DATA_ERASURE_REQUESTED",
      "écriture 1",
      "audit.DATA_ERASURE_COMPLETED",
      "session.signOut",
    ]);
    expect(etat.groupes).toEqual([{ numero: 1, issue: "validée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE);
    expect(etat.comptes.has("u1")).toBe(false);
  });

  it("retire les lignes à l'adresse du compte, pas à celle que porte la session", async () => {
    const moi = compte("u1", { email: "nouvelle@client.example" });
    etat.session = session(moi, { email: "ancienne@client.example" });

    await requestSelfErasure(CONFIRMATION);

    expect(dansLeGroupe(1)[1].args).toEqual(lignesDe(moi));
  });

  it.each([
    ["sans session", null, CONFIRMATION],
    ["sans la phrase de confirmation", "LEARNER", "effacer"],
    ["pour un rôle ADMIN", "ADMIN", CONFIRMATION],
    ["pour un rôle RSSI", "RSSI", CONFIRMATION],
    ["pour un rôle SUPERADMIN", "SUPERADMIN", CONFIRMATION],
  ])("refuse %s sans ouvrir d'écriture", async (_cas, role, phrase) => {
    if (role) etat.session = session(compte("u1", { role }));

    const rendu = await requestSelfErasure(phrase);

    expect(rendu.ok).toBe(false);
    expect(etat.groupes).toEqual([]);
    expect(etat.journal.map(nom)).not.toContain(PORTE[1]);
    expect(etat.journal.map(nom)).not.toContain("session.signOut");
    expect(etat.comptes.size).toBe(role ? 1 : 0);
  });

  it("une suppression qui échoue : ni compte rendu, ni fermeture de session", async () => {
    etat.session = session(compte("u1"));
    etat.panne = (a) => nom(a) === "user.delete";

    await expect(requestSelfErasure(CONFIRMATION)).rejects.toThrow(
      "panne de l'essai",
    );

    expect(etat.groupes).toEqual([{ numero: 1, issue: "annulée" }]);
    expect(fil()).toEqual(["audit.DATA_ERASURE_REQUESTED", "écriture 1"]);
    expect(etat.comptes.has("u1")).toBe(true);
  });
});

describe("l'annuaire supprime un compte (SCIM DELETE)", () => {
  const appeler = (id: string, suite = "") =>
    DELETE(
      new Request(`http://test/scim/v2/Users/${id}${suite}`, {
        method: "DELETE",
        headers: { authorization: "Bearer hxa_x" },
      }),
      { params: Promise.resolve({ id }) },
    );

  it("avec hard=true : par la porte, puis l'écrit au journal d'audit", async () => {
    const cible = compte("u1", { email: "Camille@Client.example" });

    const res = await appeler("u1", "?hard=true");

    expect(res.status).toBe(204);
    expect(fil()).toEqual([
      "user.findFirst",
      "écriture 1",
      "audit.USER_DELETED",
      "event.create",
    ]);
    expect(etat.groupes).toEqual([{ numero: 1, issue: "validée" }]);
    expect(dansLeGroupe(1).map(nom)).toEqual(PORTE);
    expect(dansLeGroupe(1)[1].args).toEqual(lignesDe(cible));
    expect(etat.comptes.has("u1")).toBe(false);
  });

  it("sans hard : désactive le compte et laisse les listes", async () => {
    compte("u1");

    const res = await appeler("u1");

    expect(res.status).toBe(204);
    expect(etat.groupes).toEqual([]);
    expect(etat.journal.map(nom)).not.toContain(PORTE[1]);
    expect(etat.comptes.get("u1")?.isActive).toBe(false);
  });

  it.each([
    ["un compte d'un autre espace", "ailleurs", {}, 404],
    ["un compte de la plateforme", "plateforme", {}, 403],
    ["avec une clé qui ne fait que lire", "u1", { scopes: ["read"] }, 403],
  ])("refuse %s sans ouvrir d'écriture", async (_cas, id, cle, statut) => {
    compte("u1");
    compte("ailleurs", { tenantId: "t2" });
    compte("plateforme", { role: "SUPERADMIN" });
    etat.cle = { ...etat.cle, ...cle };

    const res = await appeler(id, "?hard=true");

    expect(res.status).toBe(statut);
    expect(etat.groupes).toEqual([]);
    expect(etat.journal.map(nom)).not.toContain(PORTE[1]);
    expect(etat.comptes.size).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// 3. La règle, lue dans les sources.
// ---------------------------------------------------------------------------

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOSSIERS = ["app", "lib", "components", "scripts"];
const LA_PORTE = "lib/suppression-compte.ts";

/** Les sources, hors tests, avec leur texte sans commentaires. */
function sources(): { fichier: string; code: string }[] {
  const resultat: { fichier: string; code: string }[] = [];
  const parcourir = (d: string) => {
    for (const entree of readdirSync(d)) {
      const chemin = path.join(d, entree);
      if (statSync(chemin).isDirectory()) {
        if (entree !== "node_modules") parcourir(chemin);
      } else if (
        /\.tsx?$/.test(entree) &&
        !/\.(test|spec)\.tsx?$/.test(entree)
      ) {
        resultat.push({
          fichier: path.relative(RACINE, chemin).split(path.sep).join("/"),
          code: readFileSync(chemin, "utf8")
            .replace(/\/\*[\s\S]*?\*\//g, "")
            .replace(/^\s*\/\/.*$/gm, ""),
        });
      }
    }
  };
  for (const dossier of DOSSIERS) parcourir(path.join(RACINE, dossier));
  return resultat.sort((a, b) => a.fichier.localeCompare(b.fichier));
}

describe("la règle, lue dans les sources", () => {
  const lus = sources();

  it("lit bien les sources", () => {
    expect(lus.length).toBeGreaterThan(500);
    expect(lus.map((s) => s.fichier)).toContain(LA_PORTE);
  });

  it("aucun autre code ne supprime une ligne de compte", () => {
    const suppression = /\buser\s*\.\s*(?:delete|deleteMany)\s*\(/;
    expect(
      lus.filter((s) => suppression.test(s.code)).map((s) => s.fichier),
    ).toEqual([LA_PORTE]);
  });

  it("les chemins qui suppriment un compte sont ces trois-là", () => {
    // Un chemin nouveau s'ajoute ici, avec son essai dans la partie 2.
    expect(
      lus
        .filter((s) => s.fichier !== LA_PORTE)
        .filter((s) => /\bsupprimerCompte\s*\(/.test(s.code))
        .map((s) => s.fichier),
    ).toEqual([
      "app/admin/actions.ts",
      "app/profil/donnees/actions.ts",
      "app/scim/v2/Users/[id]/route.ts",
    ]);
  });
});
