// SPDX-License-Identifier: AGPL-3.0-or-later
// Enregistrer une marque : ce que le formulaire envoie arrive en base.
//
// Constaté le 2 janvier 2027 : depuis le 13 juin 2026, aucun enregistrement
// de marque n'aboutissait, ni sur /admin/marque-blanche ni sur la fiche d'un
// client du portail revendeur. Les deux actions passaient à la base un objet
// qui nommait deux colonnes autrement que le modèle (`hidePoweredBy`,
// `emailFromName`). Le client de base le refusait à chaque fois, formulaire
// vide compris, et la page laissait place à l'écran d'erreur. Rien ne le
// voyait : l'objet était typé `Record<string, unknown>` et aucune des deux
// actions n'avait de test.
//
// Le 2 novembre 2026, trois chemins du portail avaient en plus perdu leur
// variable : le lien « Fiche » de la liste des clients ramenait à la liste,
// et la gestion déléguée renvoyait à la liste sans message.
//
// Quatre parties :
//   1. la base simulée, stricte : elle refuse un nom que le modèle ne
//      connaît pas, comme le fait le client de base ;
//   2. saveBranding, par sa vraie garde (rôle, espace courant, plan) ;
//   3. les actions du portail revendeur, par leur vraie garde (revendeur,
//      plan, appartenance du client) ;
//   4. les actions et les pages du portail se répondent : messages, codes
//      d'erreur, chemins.
//
// Ne sont simulés que la session, la base, le journal d'audit et ce que
// Next ne fournit que dans une requête (en-têtes, cache, renvoi).

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { Prisma } from "@prisma/client";

const session = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: () => session() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

const revalidations = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...a: unknown[]) => revalidations(...a),
}));

/** Ce que lève `redirect` dans une action : le renvoi, et son adresse. */
class Renvoi extends Error {
  constructor(readonly vers: string) {
    super(`renvoi vers ${vers}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (vers: string) => {
    throw new Renvoi(vers);
  },
}));

const audit = vi.fn();
vi.mock("@/lib/audit", async (original) => ({
  ...(await original<typeof import("@/lib/audit")>()),
  auditLog: (entree: unknown) => {
    audit(entree);
    return Promise.resolve(true);
  },
}));

// ---------------------------------------------------------------------------
// 1. La base simulée stricte.
// ---------------------------------------------------------------------------

/** Ce que lèverait le client de base. */
class RefusDeLaBase extends Error {}
function refuser(raison: string): never {
  throw new RefusDeLaBase(raison);
}

type Objet = Record<string, unknown>;
type Espace = Objet & { id: string };
type Colonne = { type: string; requise: boolean; unique: boolean };

// Les colonnes de Tenant, lues dans le schéma : leur type, leur caractère
// obligatoire, leur unicité. Un nom absent d'ici est un nom inconnu.
const COLONNES = new Map(
  Prisma.dmmf.datamodel.models
    .find((m) => m.name === "Tenant")!
    .fields.filter((f) => f.kind === "scalar" && !f.isList)
    .map((f): [string, Colonne] => [
      f.name,
      { type: f.type, requise: f.isRequired, unique: f.isUnique || f.isId },
    ]),
);

const espaces: Espace[] = [];
// Chaque modification reçue par la base : l'identifiant visé, les données.
const ecritures = vi.fn();

/** La valeur telle que sa colonne l'accepte, ou un refus. */
function valeur(nom: string, v: unknown): unknown {
  const colonne = COLONNES.get(nom) ?? refuser(`Unknown argument \`${nom}\`.`);
  if (v === null) {
    return colonne.requise
      ? refuser(`${nom} : null, pour une colonne toujours renseignée`)
      : null;
  }
  const attendu: Record<string, (x: unknown) => boolean> = {
    String: (x) => typeof x === "string",
    Boolean: (x) => typeof x === "boolean",
    Bytes: (x) => x instanceof Uint8Array,
    DateTime: (x) => x instanceof Date,
  };
  const juge =
    attendu[colonne.type] ??
    refuser(`${nom} : type ${colonne.type} non simulé`);
  return juge(v) ? v : refuser(`${nom} : ${colonne.type} attendu`);
}

function arguments_(a: unknown, permis: string[]): Objet {
  if (a === null || typeof a !== "object") return refuser("arguments absents");
  for (const argument of Object.keys(a)) {
    if (!permis.includes(argument)) {
      refuser(`Unknown argument \`${argument}\`.`);
    }
  }
  return a as Objet;
}

/**
 * Un espace satisfait-il le filtre ? Chaque condition est examinée, même
 * quand une autre a déjà tranché : la base refuse un filtre entier.
 */
function satisfait(espace: Espace, filtre: Objet): boolean {
  return Object.entries(filtre)
    .map(([cle, attendu]) =>
      cle === "NOT"
        ? !satisfait(espace, attendu as Objet)
        : espace[cle] === valeur(cle, attendu),
    )
    .every(Boolean);
}

/** Le filtre d'une lecture ou d'une écriture par colonne unique. */
function unique(where: unknown): (e: Espace) => boolean {
  const filtre = (where ?? {}) as Objet;
  const [cle, ...autres] = Object.keys(filtre);
  if (!cle || autres.length > 0 || !COLONNES.get(cle)?.unique) {
    return refuser("where : une seule colonne unique est attendue");
  }
  const cherche = valeur(cle, filtre[cle]);
  return (e) => e[cle] === cherche;
}

function choisir(espace: Espace, select: unknown): Objet {
  if (select === undefined) return { ...espace };
  return Object.fromEntries(
    Object.entries(select as Objet).map(([nom, voulu]) => {
      if (!COLONNES.has(nom)) refuser(`Unknown field \`${nom}\`.`);
      if (voulu !== true) refuser(`select.${nom} : true attendu`);
      return [nom, espace[nom]];
    }),
  );
}

async function lireUnique(a: unknown) {
  const lus = arguments_(a, ["where", "select"]);
  const trouve = espaces.find(unique(lus.where));
  return trouve ? choisir(trouve, lus.select) : null;
}

async function chercherUn(a: unknown) {
  const lus = arguments_(a, ["where", "select"]);
  const trouve = espaces.find((e) => satisfait(e, (lus.where ?? {}) as Objet));
  return trouve ? choisir(trouve, lus.select) : null;
}

async function modifier(a: unknown) {
  const lus = arguments_(a, ["where", "data", "select"]);
  const espace = espaces.find(unique(lus.where));
  if (lus.data === null || typeof lus.data !== "object") refuser("data absent");
  // Une valeur `undefined` vaut absence, comme pour le client de base.
  const champs = Object.fromEntries(
    Object.entries(lus.data as Objet)
      .filter(([, v]) => v !== undefined)
      .map(([nom, v]) => [nom, valeur(nom, v)]),
  );
  if (!espace) return refuser("P2025 : aucun espace à modifier");
  for (const [nom, v] of Object.entries(champs)) {
    if (
      v !== null &&
      COLONNES.get(nom)!.unique &&
      espaces.some((e) => e !== espace && e[nom] === v)
    ) {
      refuser(`P2002 : ${nom} déjà pris`);
    }
  }
  ecritures(espace.id, champs);
  Object.assign(espace, champs);
  return choisir(espace, lus.select);
}

vi.mock("@/lib/db", () => ({
  db: new Proxy(
    {
      tenant: {
        findUnique: (a: unknown) => lireUnique(a),
        findFirst: (a: unknown) => chercherUn(a),
        update: (a: unknown) => modifier(a),
      },
    } as Objet,
    {
      get(cible, nom) {
        if (typeof nom === "symbol" || nom === "then") return undefined;
        return cible[nom] ?? refuser(`db.${nom} : non simulé`);
      },
    },
  ),
}));

import { saveBranding } from "./marque-blanche/actions";
import {
  saveClientBranding,
  setClientActive,
  setClientParentManaged,
} from "./revendeur/actions";

// ---------------------------------------------------------------------------
// Les espaces, les comptes, les formulaires.
// ---------------------------------------------------------------------------

function espace(id: string, champs: Objet = {}): Espace {
  return {
    id,
    name: `Espace ${id}`,
    slug: id,
    plan: "enterprise",
    isActive: true,
    isReseller: false,
    parentTenantId: null,
    parentManaged: false,
    parentManagedAt: null,
    brandingEnabled: false,
    brandName: null,
    brandLogo: null,
    brandLogoMime: null,
    brandFavicon: null,
    brandFaviconMime: null,
    brandPrimaryColor: null,
    brandAccentColor: null,
    brandEmailFromName: null,
    brandHidePoweredBy: false,
    brandSubdomain: null,
    brandCustomDomain: null,
    createdAt: new Date(Date.UTC(2026, 5, 1)),
    ...champs,
  };
}

function semer() {
  espaces.length = 0;
  espaces.push(
    // Un espace Enterprise direct, un espace Starter.
    espace("direct"),
    espace("petit", { plan: "starter" }),
    // Un revendeur et son client, un autre revendeur et le sien.
    espace("rev", { isReseller: true }),
    espace("cli", { plan: "pro", parentTenantId: "rev" }),
    espace("rev2", { isReseller: true }),
    espace("cli2", { plan: "pro", parentTenantId: "rev2" }),
    // Deux parents que le portail n'admet pas, chacun avec un enfant : un
    // espace qui n'est pas revendeur, un revendeur sans le plan Enterprise.
    espace("groupe"),
    espace("site", { parentTenantId: "groupe" }),
    espace("revpro", { isReseller: true, plan: "pro" }),
    espace("clipro", { plan: "pro", parentTenantId: "revpro" }),
    // Un espace tiers qui tient déjà un sous-domaine.
    espace("tiers", { brandSubdomain: "pris" }),
  );
}

function connecter(role: string | null, tenantId = "direct") {
  session.mockResolvedValue(
    role
      ? {
          user: {
            id: `u-${role}`,
            email: "camille@entreprise.example",
            role,
            tenantId,
          },
        }
      : null,
  );
}

function formulaire(champs: Record<string, string | File>): FormData {
  const f = new FormData();
  for (const [cle, v] of Object.entries(champs)) f.set(cle, v);
  return f;
}

const fichier = (nom: string, type: string, octets: number[] | number) =>
  new File(
    [
      typeof octets === "number"
        ? new Uint8Array(octets)
        : Uint8Array.from(octets),
    ],
    nom,
    { type },
  );

const lu = (id: string) => espaces.find((e) => e.id === id)!;

/** Les colonnes de marque d'un espace, octets rendus en liste lisible. */
function marque(id: string): Objet {
  return Object.fromEntries(
    Object.entries(lu(id))
      .filter(([nom]) => nom.startsWith("brand"))
      .map(([nom, v]) => [nom, v instanceof Uint8Array ? [...v] : v]),
  );
}

/** Joue une action qui doit finir par un renvoi, et rend son adresse. */
async function renvoiDe(
  action: (f: FormData) => Promise<unknown>,
  f: FormData,
): Promise<string> {
  try {
    await action(f);
  } catch (e) {
    if (e instanceof Renvoi) return e.vers;
    throw e;
  }
  throw new Error("aucun renvoi : l'action a rendu la main");
}

const REMPLI = {
  brandingEnabled: "on",
  hidePoweredBy: "on",
  brandName: "  Académie Exemple  ",
  emailFromName: "Académie Exemple",
  primaryColor: "#1a2b3c",
  accentColor: "#abc",
};
const LOGO = [137, 80, 78, 71, 1, 2, 3];
const ICONE = [60, 115, 118, 103, 62];
const TROP_LOURD = 256 * 1024 + 1;

beforeEach(() => {
  semer();
  session.mockReset();
  audit.mockReset();
  ecritures.mockReset();
  revalidations.mockReset();
});

// ---------------------------------------------------------------------------
// 1 bis. La base simulée refuse ce que la vraie refuse.
// ---------------------------------------------------------------------------

describe("la base simulée", () => {
  it("refuse un nom que le modèle ne connaît pas, et n'écrit rien", async () => {
    await expect(
      modifier({ where: { id: "direct" }, data: { hidePoweredBy: true } }),
    ).rejects.toThrow("Unknown argument `hidePoweredBy`.");
    expect(ecritures).not.toHaveBeenCalled();
    expect(lu("direct").brandHidePoweredBy).toBe(false);
  });

  it.each([
    ["un texte dans une colonne booléenne", { brandingEnabled: "on" }],
    ["un booléen dans une colonne de texte", { brandName: true }],
    ["un texte dans une colonne d'octets", { brandLogo: "PNG" }],
    ["null dans une colonne toujours renseignée", { brandingEnabled: null }],
    ["un sous-domaine déjà pris", { brandSubdomain: "pris" }],
  ])("refuse %s", async (_cas, data) => {
    await expect(modifier({ where: { id: "direct" }, data })).rejects.toThrow(
      RefusDeLaBase,
    );
    expect(ecritures).not.toHaveBeenCalled();
  });

  it("connaît les douze colonnes de marque du schéma", () => {
    expect([...COLONNES.keys()].filter((n) => n.startsWith("brand"))).toEqual([
      "brandingEnabled",
      "brandName",
      "brandLogo",
      "brandLogoMime",
      "brandFavicon",
      "brandFaviconMime",
      "brandPrimaryColor",
      "brandAccentColor",
      "brandEmailFromName",
      "brandHidePoweredBy",
      "brandSubdomain",
      "brandCustomDomain",
    ]);
  });
});

// ---------------------------------------------------------------------------
// 2. saveBranding : la marque d'un espace, par son administration.
// ---------------------------------------------------------------------------

describe("saveBranding : ce qui est enregistré", () => {
  it("range chaque champ du formulaire dans sa colonne", async () => {
    connecter("ADMIN");
    const rendu = await saveBranding(
      formulaire({ ...REMPLI, brandSubdomain: "  Exemple  " }),
    );
    expect(rendu).toEqual({ ok: true });
    expect(marque("direct")).toEqual({
      brandingEnabled: true,
      brandName: "Académie Exemple",
      brandLogo: null,
      brandLogoMime: null,
      brandFavicon: null,
      brandFaviconMime: null,
      brandPrimaryColor: "#1a2b3c",
      brandAccentColor: "#abc",
      brandEmailFromName: "Académie Exemple",
      brandHidePoweredBy: true,
      brandSubdomain: "exemple",
      brandCustomDomain: null,
    });
  });

  it("distingue le nom de marque du nom d'expéditeur, et les deux cases", async () => {
    connecter("ADMIN");
    await saveBranding(
      formulaire({
        hidePoweredBy: "on",
        brandName: "Nom de marque",
        emailFromName: "Nom d'expéditeur",
      }),
    );
    expect(marque("direct")).toMatchObject({
      brandingEnabled: false,
      brandHidePoweredBy: true,
      brandName: "Nom de marque",
      brandEmailFromName: "Nom d'expéditeur",
    });

    await saveBranding(formulaire({ brandingEnabled: "on" }));
    expect(marque("direct")).toMatchObject({
      brandingEnabled: true,
      brandHidePoweredBy: false,
    });
  });

  it("enregistre un formulaire vide : marque éteinte, champs vidés", async () => {
    Object.assign(lu("direct"), {
      brandingEnabled: true,
      brandName: "Ancien nom",
      brandEmailFromName: "Ancien expéditeur",
      brandHidePoweredBy: true,
      brandPrimaryColor: "#000000",
      brandSubdomain: "ancien",
    });
    connecter("ADMIN");
    expect(await saveBranding(formulaire({}))).toEqual({ ok: true });
    expect(marque("direct")).toMatchObject({
      brandingEnabled: false,
      brandName: null,
      brandEmailFromName: null,
      brandHidePoweredBy: false,
      brandPrimaryColor: null,
      brandAccentColor: null,
      brandSubdomain: null,
    });
  });

  it("range le logo et le favicon envoyés, chacun avec son type", async () => {
    connecter("ADMIN");
    const rendu = await saveBranding(
      formulaire({
        logo: fichier("logo.png", "image/png", LOGO),
        favicon: fichier("icone.svg", "image/svg+xml", ICONE),
      }),
    );
    expect(rendu).toEqual({ ok: true });
    expect(marque("direct")).toMatchObject({
      brandLogo: LOGO,
      brandLogoMime: "image/png",
      brandFavicon: ICONE,
      brandFaviconMime: "image/svg+xml",
    });
  });

  it("garde le logo en place quand aucun fichier n'est envoyé", async () => {
    Object.assign(lu("direct"), {
      brandLogo: Uint8Array.from(LOGO),
      brandLogoMime: "image/png",
    });
    connecter("ADMIN");
    await saveBranding(formulaire({ brandName: "Autre nom" }));
    expect(marque("direct")).toMatchObject({
      brandName: "Autre nom",
      brandLogo: LOGO,
      brandLogoMime: "image/png",
    });
  });

  it("retire le logo sur demande, sans toucher au favicon", async () => {
    Object.assign(lu("direct"), {
      brandLogo: Uint8Array.from(LOGO),
      brandLogoMime: "image/png",
      brandFavicon: Uint8Array.from(ICONE),
      brandFaviconMime: "image/svg+xml",
    });
    connecter("ADMIN");
    await saveBranding(formulaire({ logo_remove: "on" }));
    expect(marque("direct")).toMatchObject({
      brandLogo: null,
      brandLogoMime: null,
      brandFavicon: ICONE,
      brandFaviconMime: "image/svg+xml",
    });
  });

  it("n'écrit que dans l'espace de la session, une seule fois", async () => {
    connecter("ADMIN");
    await saveBranding(formulaire(REMPLI));
    expect(ecritures).toHaveBeenCalledTimes(1);
    expect(ecritures.mock.calls[0][0]).toBe("direct");
    expect(marque("cli").brandName).toBeNull();
  });

  it("journalise l'enregistrement et revalide le gabarit", async () => {
    connecter("RSSI");
    await saveBranding(formulaire({ ...REMPLI, brandSubdomain: "exemple" }));
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      outcome: "SUCCESS",
      tenantId: "direct",
      target: { type: "tenant", id: "direct" },
      actor: { userId: "u-RSSI", role: "RSSI" },
      metadata: {
        source: "branding",
        brandingEnabled: true,
        hidePoweredBy: true,
        hasSubdomain: true,
      },
    });
    expect(revalidations.mock.calls).toEqual([
      ["/", "layout"],
      ["/admin/marque-blanche"],
    ]);
  });
});

describe("saveBranding : qui peut enregistrer", () => {
  it.each(["ADMIN", "RSSI"])("%s d'un espace Enterprise", async (role) => {
    connecter(role);
    expect(await saveBranding(formulaire(REMPLI))).toEqual({ ok: true });
    expect(marque("direct").brandName).toBe("Académie Exemple");
  });

  it("SUPERADMIN, quel que soit le plan de l'espace", async () => {
    connecter("SUPERADMIN", "petit");
    expect(await saveBranding(formulaire(REMPLI))).toEqual({ ok: true });
    expect(marque("petit").brandName).toBe("Académie Exemple");
  });

  it.each(["LEARNER", "MANAGER"])("pas %s", async (role) => {
    connecter(role);
    expect(await saveBranding(formulaire(REMPLI))).toEqual({
      ok: false,
      error: "Accès réservé aux administrateurs.",
    });
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("pas un espace sans le plan Enterprise", async () => {
    connecter("ADMIN", "petit");
    expect(await saveBranding(formulaire(REMPLI))).toEqual({
      ok: false,
      error: "La marque blanche nécessite le plan Enterprise.",
    });
    expect(ecritures).not.toHaveBeenCalled();
  });

  it("pas sans session : renvoi vers la connexion", async () => {
    connecter(null);
    expect(await renvoiDe(saveBranding, formulaire(REMPLI))).toBe("/connexion");
    expect(ecritures).not.toHaveBeenCalled();
  });
});

describe("saveBranding : ce qui est refusé avant d'écrire", () => {
  it.each([
    [
      "une couleur primaire qui n'en est pas une",
      { primaryColor: "bleu" },
      "Couleur primaire invalide (format #RRGGBB).",
    ],
    [
      "une couleur d'accent qui n'en est pas une",
      { accentColor: "#12345" },
      "Couleur d'accent invalide (format #RRGGBB).",
    ],
    [
      "un sous-domaine mal formé",
      { brandSubdomain: "-exemple" },
      "Sous-domaine invalide (lettres, chiffres, tirets ; 2 à 40 caractères).",
    ],
    [
      "un sous-domaine réservé",
      { brandSubdomain: "www" },
      "Ce sous-domaine est réservé. Choisissez-en un autre.",
    ],
    [
      "un sous-domaine déjà pris par un autre espace",
      { brandSubdomain: "pris" },
      "Ce sous-domaine est déjà pris.",
    ],
    [
      "un logo trop lourd",
      { logo: fichier("logo.png", "image/png", TROP_LOURD) },
      "Fichier logo trop lourd (max 256 Ko).",
    ],
    [
      "un favicon d'un type non admis",
      { favicon: fichier("icone.ico", "image/x-icon", ICONE) },
      "Format favicon non supporté (PNG, JPG, WEBP, SVG, GIF).",
    ],
  ])("%s", async (_cas, champs, message) => {
    connecter("ADMIN");
    expect(await saveBranding(formulaire({ ...REMPLI, ...champs }))).toEqual({
      ok: false,
      error: message,
    });
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("garde son propre sous-domaine sans se le voir refuser", async () => {
    lu("direct").brandSubdomain = "exemple";
    connecter("ADMIN");
    expect(
      await saveBranding(formulaire({ brandSubdomain: "exemple" })),
    ).toEqual({ ok: true });
    expect(marque("direct").brandSubdomain).toBe("exemple");
  });
});

// ---------------------------------------------------------------------------
// 3. Le portail revendeur : la marque d'un client, sa gestion déléguée.
// ---------------------------------------------------------------------------

describe("saveClientBranding : ce qui est enregistré", () => {
  it("range chaque champ du formulaire dans sa colonne, chez le client", async () => {
    connecter("ADMIN", "rev");
    const vers = await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", ...REMPLI, subdomain: "  Client  " }),
    );
    expect(vers).toBe("/admin/revendeur/cli?msg=saved");
    expect(marque("cli")).toEqual({
      brandingEnabled: true,
      brandName: "Académie Exemple",
      brandLogo: null,
      brandLogoMime: null,
      brandFavicon: null,
      brandFaviconMime: null,
      brandPrimaryColor: "#1a2b3c",
      brandAccentColor: "#abc",
      brandEmailFromName: "Académie Exemple",
      brandHidePoweredBy: true,
      brandSubdomain: "client",
      brandCustomDomain: null,
    });
    // La marque du revendeur, elle, ne bouge pas.
    expect(marque("rev").brandName).toBeNull();
    expect(ecritures).toHaveBeenCalledTimes(1);
    expect(ecritures.mock.calls[0][0]).toBe("cli");
  });

  it("distingue le nom de marque du nom d'expéditeur, et les deux cases", async () => {
    connecter("ADMIN", "rev");
    await renvoiDe(
      saveClientBranding,
      formulaire({
        clientId: "cli",
        hidePoweredBy: "on",
        brandName: "Nom de marque",
        emailFromName: "Nom d'expéditeur",
      }),
    );
    expect(marque("cli")).toMatchObject({
      brandingEnabled: false,
      brandHidePoweredBy: true,
      brandName: "Nom de marque",
      brandEmailFromName: "Nom d'expéditeur",
    });

    await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", brandingEnabled: "on" }),
    );
    expect(marque("cli")).toMatchObject({
      brandingEnabled: true,
      brandHidePoweredBy: false,
    });
  });

  it("enregistre un formulaire vide", async () => {
    Object.assign(lu("cli"), { brandingEnabled: true, brandName: "Ancien" });
    connecter("RSSI", "rev");
    expect(
      await renvoiDe(saveClientBranding, formulaire({ clientId: "cli" })),
    ).toBe("/admin/revendeur/cli?msg=saved");
    expect(marque("cli")).toMatchObject({
      brandingEnabled: false,
      brandName: null,
      brandEmailFromName: null,
      brandHidePoweredBy: false,
    });
  });

  it("range le logo et le favicon, puis les retire sur demande", async () => {
    connecter("ADMIN", "rev");
    await renvoiDe(
      saveClientBranding,
      formulaire({
        clientId: "cli",
        logo: fichier("logo.png", "image/png", LOGO),
        favicon: fichier("icone.svg", "image/svg+xml", ICONE),
      }),
    );
    expect(marque("cli")).toMatchObject({
      brandLogo: LOGO,
      brandLogoMime: "image/png",
      brandFavicon: ICONE,
      brandFaviconMime: "image/svg+xml",
    });

    await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", favicon_remove: "on" }),
    );
    expect(marque("cli")).toMatchObject({
      brandLogo: LOGO,
      brandLogoMime: "image/png",
      brandFavicon: null,
      brandFaviconMime: null,
    });
  });

  it("journalise chez le client et revalide sa fiche", async () => {
    connecter("ADMIN", "rev");
    await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", ...REMPLI }),
    );
    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      tenantId: "cli",
      target: { type: "tenant", id: "cli" },
      metadata: { source: "reseller-portal", parentTenantId: "rev" },
    });
    expect(revalidations.mock.calls).toEqual([
      ["/", "layout"],
      ["/admin/revendeur/cli"],
    ]);
  });
});

describe("saveClientBranding : ce qui est refusé avant d'écrire", () => {
  it.each([
    [
      "une couleur primaire qui n'en est pas une",
      { primaryColor: "bleu" },
      "invalid_color",
    ],
    [
      "une couleur d'accent qui n'en est pas une",
      { accentColor: "#12345" },
      "invalid_color",
    ],
    [
      "un sous-domaine mal formé",
      { subdomain: "-client" },
      "invalid_subdomain",
    ],
    ["un sous-domaine réservé", { subdomain: "www" }, "subdomain_reserved"],
    [
      "un sous-domaine déjà pris par un autre espace",
      { subdomain: "pris" },
      "subdomain_taken",
    ],
    [
      "un logo trop lourd",
      { logo: fichier("logo.png", "image/png", TROP_LOURD) },
      "file_too_large",
    ],
    [
      "un favicon d'un type non admis",
      { favicon: fichier("icone.ico", "image/x-icon", ICONE) },
      "file_type",
    ],
  ])("%s", async (_cas, champs, code) => {
    connecter("ADMIN", "rev");
    const vers = await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", ...REMPLI, ...champs }),
    );
    expect(vers).toBe(`/admin/revendeur/cli?error=${code}`);
    expect(ecritures).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("laisse au client son propre sous-domaine", async () => {
    lu("cli").brandSubdomain = "client";
    connecter("ADMIN", "rev");
    const vers = await renvoiDe(
      saveClientBranding,
      formulaire({ clientId: "cli", subdomain: "client" }),
    );
    expect(vers).toBe("/admin/revendeur/cli?msg=saved");
    expect(marque("cli").brandSubdomain).toBe("client");
  });
});

describe("le portail revendeur : qui peut agir, et sur quel client", () => {
  const ACTIONS: [string, (f: FormData) => Promise<unknown>][] = [
    ["saveClientBranding", saveClientBranding],
    ["setClientActive", setClientActive],
    ["setClientParentManaged", setClientParentManaged],
  ];
  const DEMANDE = { clientId: "cli", ...REMPLI, enable: "true" };

  // Chaque cas ne tombe que sur une seule des gardes : les autres passent.
  describe.each(ACTIONS)("%s", (_nom, action) => {
    it.each([
      ["le client d'un autre revendeur", "ADMIN", "rev", "cli2"],
      ["un espace qui n'est pas son client", "ADMIN", "rev", "direct"],
      ["son propre espace", "ADMIN", "rev", "rev"],
      ["un client inconnu", "ADMIN", "rev", "absent"],
      [
        "l'enfant d'un espace qui n'est pas revendeur",
        "ADMIN",
        "groupe",
        "site",
      ],
      ["le client d'un revendeur sans Enterprise", "ADMIN", "revpro", "clipro"],
      ["un rôle d'encadrement", "MANAGER", "rev", "cli"],
      ["un rôle d'apprenant", "LEARNER", "rev", "cli"],
    ])("refuse %s, sans rien écrire", async (_cas, role, origine, clientId) => {
      connecter(role, origine);
      expect(await renvoiDe(action, formulaire({ ...DEMANDE, clientId }))).toBe(
        "/admin/revendeur?error=forbidden",
      );
      expect(ecritures).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
    });

    it("refuse sans session, sans rien écrire", async () => {
      connecter(null);
      expect(await renvoiDe(action, formulaire(DEMANDE))).toBe(
        "/admin/revendeur?error=forbidden",
      );
      expect(ecritures).not.toHaveBeenCalled();
    });
  });
});

describe("setClientParentManaged : la gestion déléguée", () => {
  it("activée : la base le note, la fiche du client le confirme", async () => {
    connecter("ADMIN", "rev");
    const vers = await renvoiDe(
      setClientParentManaged,
      formulaire({ clientId: "cli", enable: "true" }),
    );
    expect(vers).toBe("/admin/revendeur/cli?msg=delegated-on");
    expect(lu("cli").parentManaged).toBe(true);
    expect(lu("cli").parentManagedAt).toBeInstanceOf(Date);
  });

  it("retirée : la base le note, la fiche du client le confirme", async () => {
    Object.assign(lu("cli"), {
      parentManaged: true,
      parentManagedAt: new Date(Date.UTC(2026, 10, 2)),
    });
    connecter("ADMIN", "rev");
    const vers = await renvoiDe(
      setClientParentManaged,
      formulaire({ clientId: "cli", enable: "false" }),
    );
    expect(vers).toBe("/admin/revendeur/cli?msg=delegated-off");
    expect(lu("cli").parentManaged).toBe(false);
    expect(lu("cli").parentManagedAt).toBeNull();
  });

  it("revalide la fiche du client et la liste", async () => {
    connecter("ADMIN", "rev");
    await renvoiDe(
      setClientParentManaged,
      formulaire({ clientId: "cli", enable: "true" }),
    );
    expect(revalidations.mock.calls).toEqual([
      ["/admin/revendeur/cli"],
      ["/admin/revendeur"],
    ]);
  });

  it("journalise chez le client", async () => {
    connecter("RSSI", "rev");
    await renvoiDe(
      setClientParentManaged,
      formulaire({ clientId: "cli", enable: "true" }),
    );
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "TENANT_UPDATED",
      tenantId: "cli",
      metadata: {
        source: "reseller-portal",
        parentTenantId: "rev",
        parentManaged: true,
      },
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Les actions et les pages du portail se répondent.
// ---------------------------------------------------------------------------

const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const PORTAIL = path.join(RACINE, "app", "admin", "revendeur");

/** Ce qu'une page du portail sait afficher : ses messages, ses erreurs. */
function affiche(fichierDePage: string) {
  const source = readFileSync(path.join(PORTAIL, fichierDePage), "utf8");
  const libelles = /const ERROR_LABELS[^=]*=\s*\{([\s\S]*?)\n\};/.exec(source);
  return {
    messages: [...source.matchAll(/\bmsg === "([^"]+)"/g)].map((m) => m[1]),
    erreurs: [...(libelles?.[1] ?? "").matchAll(/^\s{2}(\w+):/gm)].map(
      (m) => m[1],
    ),
  };
}
const LISTE = affiche("page.tsx");
const FICHE = affiche(path.join("[clientId]", "page.tsx"));

describe("chaque renvoi du portail porte ce que sa page affiche", () => {
  it("lit bien les deux pages", () => {
    expect(LISTE.erreurs).toContain("forbidden");
    expect(FICHE.messages.length).toBeGreaterThanOrEqual(5);
    expect(FICHE.erreurs.length).toBeGreaterThanOrEqual(6);
  });

  const client = (champs: Record<string, string | File>) =>
    formulaire({ clientId: "cli", ...champs });
  const RENVOIS: [string, (f: FormData) => Promise<unknown>, FormData][] = [
    ["marque enregistrée", saveClientBranding, client(REMPLI)],
    ["couleur refusée", saveClientBranding, client({ accentColor: "vert" })],
    ["sous-domaine mal formé", saveClientBranding, client({ subdomain: "-a" })],
    ["sous-domaine réservé", saveClientBranding, client({ subdomain: "api" })],
    ["sous-domaine pris", saveClientBranding, client({ subdomain: "pris" })],
    [
      "fichier trop lourd",
      saveClientBranding,
      client({ logo: fichier("logo.png", "image/png", TROP_LOURD) }),
    ],
    [
      "type de fichier refusé",
      saveClientBranding,
      client({ favicon: fichier("icone.ico", "image/x-icon", ICONE) }),
    ],
    ["client suspendu", setClientActive, client({ enable: "false" })],
    ["client réactivé", setClientActive, client({ enable: "true" })],
    [
      "gestion déléguée activée",
      setClientParentManaged,
      client({ enable: "true" }),
    ],
    [
      "gestion déléguée retirée",
      setClientParentManaged,
      client({ enable: "false" }),
    ],
    [
      "client d'un autre revendeur",
      setClientParentManaged,
      formulaire({ clientId: "cli2", enable: "true" }),
    ],
  ];

  it.each(RENVOIS)("%s", async (_cas, action, f) => {
    connecter("ADMIN", "rev");
    const vers = new URL(await renvoiDe(action, f), "http://portail.example");
    const page =
      vers.pathname === "/admin/revendeur"
        ? LISTE
        : vers.pathname === "/admin/revendeur/cli"
          ? FICHE
          : null;
    expect(page, `renvoi vers ${vers.pathname}`).not.toBeNull();
    const message = vers.searchParams.get("msg");
    const erreur = vers.searchParams.get("error");
    expect([message, erreur].filter((v) => v !== null)).toHaveLength(1);
    if (message !== null) expect(page!.messages).toContain(message);
    if (erreur !== null) expect(page!.erreurs).toContain(erreur);
  });
});

describe("les chemins du portail gardent leur variable", () => {
  function sources(dossier: string): string[] {
    return readdirSync(dossier).flatMap((nom) => {
      const chemin = path.join(dossier, nom);
      if (statSync(chemin).isDirectory()) return sources(chemin);
      return /\.tsx?$/.test(nom) && !/\.test\.tsx?$/.test(nom) ? [chemin] : [];
    });
  }

  /** Les textes entre accents graves d'un source, avec ou sans variable. */
  function gabarits(chemin: string) {
    const source = ts.createSourceFile(
      chemin,
      readFileSync(chemin, "utf8"),
      ts.ScriptTarget.Latest,
      true,
      chemin.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const trouves: { debut: string; variables: number; ligne: number }[] = [];
    const visiter = (noeud: ts.Node) => {
      if (
        ts.isNoSubstitutionTemplateLiteral(noeud) ||
        ts.isTemplateExpression(noeud)
      ) {
        trouves.push({
          debut: ts.isTemplateExpression(noeud) ? noeud.head.text : noeud.text,
          variables: ts.isTemplateExpression(noeud)
            ? noeud.templateSpans.length
            : 0,
          ligne:
            source.getLineAndCharacterOfPosition(noeud.getStart(source)).line +
            1,
        });
      }
      ts.forEachChild(noeud, visiter);
    };
    visiter(source);
    return trouves;
  }

  const fichiers = sources(PORTAIL);

  // Un chemin constant s'écrit entre guillemets. Entre accents graves et
  // sans variable, c'est un chemin qui a perdu la sienne.
  it.each(fichiers.map((f) => [path.relative(RACINE, f), f]))(
    "%s : aucun chemin entre accents graves sans variable",
    (_relatif, f) => {
      const perdus = gabarits(f)
        .filter((g) => g.variables === 0 && g.debut.startsWith("/admin/"))
        .map((g) => `ligne ${g.ligne} : ${g.debut}`);
      expect(perdus).toEqual([]);
    },
  );

  // Le lien « Fiche » est le seul chemin vers la fiche d'un client.
  it("la liste des clients mène à la fiche de chacun", () => {
    const versLaFiche = gabarits(path.join(PORTAIL, "page.tsx")).filter(
      (g) => g.debut === "/admin/revendeur/" && g.variables === 1,
    );
    expect(versLaFiche.length).toBeGreaterThanOrEqual(1);
  });

  it("lit bien le portail (au moins quatre fichiers)", () => {
    expect(fichiers.length).toBeGreaterThanOrEqual(4);
  });
});
