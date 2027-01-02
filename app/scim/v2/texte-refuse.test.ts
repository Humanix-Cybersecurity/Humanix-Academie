// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un texte que la base ne sait pas ranger est refusé avant de lui être envoyé.
//
// Deux textes ne se rangent pas (lib/scim/storable.ts) : celui qui porte
// l'octet nul, et celui qui porte une demi-paire de substitution. Un
// identifiant qui en porte un n'est celui d'aucun compte : les routes par
// identifiant répondent 404, comme pour un identifiant inconnu. Une écriture
// qui en porte un ne peut pas être faite : POST, PUT et PATCH répondent 400
// invalidValue (RFC 7644, section 3.12), et rien n'est écrit.
//
// 1. Les VRAIES routes, par leur vraie garde. Seules la vérification de la
//    clé d'API et la limite de débit sont remplacées. La base simulée est
//    STRICTE : comme la vraie, elle refuse tout texte qui porte l'octet nul
//    ou une demi-paire isolée, dans un filtre comme dans une écriture. Une
//    demande qu'elle refuse fait lever la route, donc répondre 500.
// 2. Le balayage : chaque texte refusé, à chaque place d'où une route le
//    transmettrait à la base.
// 3. L'identifiant.
// 4. Les écritures.
// 5. Ce qui ne change pas.
// 6. La base simulée, jugée à son tour.

import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
// On remplace la vérification de la clé, pas la lecture de ses portées.
vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
// La limite est de 50 créations et de 100 modifications par minute et par
// espace : le balayage en fait davantage. Un essai la ferme pour voir où
// elle passe.
const debit = vi.fn();
vi.mock("@/lib/rate-limit", () => ({
  checkRateLimit: (...a: unknown[]) => debit(...a),
}));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: () => undefined,
}));
// Le journal d'audit range lui aussi du texte en base : on note ce qu'il
// reçoit, pour voir qu'un refus ne lui envoie rien.
const journal = vi.fn();
vi.mock("@/lib/audit", () => {
  const noms = () => new Proxy({}, { get: (_cible, nom) => nom });
  return {
    auditLog: (...a: unknown[]) => {
      journal(...a);
      return Promise.resolve(true);
    },
    AuditActions: noms(),
    AuditOutcomes: noms(),
    AuditSeverities: noms(),
  };
});

// ---------------------------------------------------------------------------
// 1. La base simulée stricte.
// ---------------------------------------------------------------------------

/** Ce que lèverait le client Prisma, ou PostgreSQL derrière lui. */
class RefusDeLaBase extends Error {}
function refuser(raison: string): never {
  throw new RefusDeLaBase(raison);
}

/**
 * Pourquoi la base refuse ce texte, ou null si elle le range. Écrit unité
 * par unité, sans rien emprunter à lib/scim/storable.ts : c'est lui qu'on
 * juge ici.
 */
function refusDuTexte(v: string): string | null {
  for (let i = 0; i < v.length; i += 1) {
    const unite = v.charCodeAt(i);
    if (unite === 0) return "octet nul";
    if (unite >= 0xdc00 && unite <= 0xdfff) return "demi-paire basse isolée";
    if (unite >= 0xd800 && unite <= 0xdbff) {
      const suivante = v.charCodeAt(i + 1);
      if (!(suivante >= 0xdc00 && suivante <= 0xdfff)) {
        return "demi-paire haute isolée";
      }
      i += 1;
    }
  }
  return null;
}

function texte(v: unknown, ou: string): string {
  if (typeof v !== "string") return refuser(`${ou} : un texte est attendu`);
  const refus = refusDuTexte(v);
  return refus === null ? v : refuser(`${ou} : ${refus}`);
}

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
type Objet = Record<string, unknown>;
type Colonne = { type: string; requise: boolean };

// Le type de chaque colonne de User et son caractère obligatoire, lus dans le
// schéma, ainsi que les rôles que la base connaît.
const COLONNES = new Map(
  Prisma.dmmf.datamodel.models
    .find((m) => m.name === "User")!
    .fields.filter((f) => f.kind === "scalar" || f.kind === "enum")
    .map((f): [string, Colonne] => [
      f.name,
      { type: f.type, requise: f.isRequired },
    ]),
);
const ROLES = new Set(
  Prisma.dmmf.datamodel.enums
    .find((e) => e.name === "Role")!
    .values.map((v) => v.name),
);

const comptes: Compte[] = [];
const evenements: Objet[] = [];
// Tout ce que la base reçoit, dans l'ordre : le nom de l'appel, ses arguments.
const appels = vi.fn();
let suivant = 0;

/** La valeur telle que sa colonne l'accepte, ou un refus. */
function valeur(nom: string, v: unknown): unknown {
  const colonne = COLONNES.get(nom) ?? refuser(`argument inconnu : ${nom}`);
  if (v === null) {
    return colonne.requise
      ? refuser(`${nom} : null, pour une colonne toujours renseignée`)
      : null;
  }
  if (colonne.type === "String") return texte(v, nom);
  if (colonne.type === "Boolean") {
    return typeof v === "boolean"
      ? v
      : refuser(`${nom} : un booléen est attendu`);
  }
  if (colonne.type === "Role") {
    return typeof v === "string" && ROLES.has(v)
      ? v
      : refuser(`${nom} : rôle inconnu`);
  }
  return refuser(`${nom} : type ${colonne.type} non simulé`);
}

/**
 * Un compte satisfait-il le filtre ? Chaque condition est examinée, même
 * quand une autre a déjà tranché : la base refuse une clause entière, elle
 * ne la juge pas ligne à ligne.
 */
function satisfait(compte: Compte, filtre: Objet): boolean {
  return Object.entries(filtre)
    .map(([cle, condition]) => {
      if (cle === "NOT") return !satisfait(compte, condition as Objet);
      const lue = compte[cle as keyof Compte];
      if (condition !== null && typeof condition === "object") {
        return Object.entries(condition as Objet)
          .map(([operateur, attendu]) => {
            const ou = `${cle}.${operateur}`;
            if (operateur !== "endsWith" || !COLONNES.has(cle)) {
              return refuser(`${ou} : non simulé`);
            }
            const fin = texte(attendu, ou);
            // « % », « _ » et « \ » ont un sens dans un motif : non simulé.
            if (/[\\%_]/.test(fin)) refuser(`${ou} : joker non simulé`);
            return typeof lue === "string" && lue.endsWith(fin);
          })
          .every(Boolean);
      }
      return lue === valeur(cle, condition);
    })
    .every(Boolean);
}

const TEMOIN: Compte = {
  id: "temoin",
  tenantId: "aucun",
  email: "temoin@entreprise.example",
  name: null,
  role: "LEARNER",
  service: null,
  isActive: true,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

function arguments_(a: unknown, permis: string[]): Objet {
  if (a === null || typeof a !== "object") return refuser("arguments absents");
  for (const argument of Object.keys(a)) {
    if (!permis.includes(argument)) refuser(`argument inconnu : ${argument}`);
  }
  return a as Objet;
}

/** Le filtre d'une lecture ou d'une écriture par colonne unique. */
function unique(where: unknown): (c: Compte) => boolean {
  const filtre = (where ?? {}) as Objet;
  const cles = Object.keys(filtre);
  if (cles.length !== 1 || (cles[0] !== "id" && cles[0] !== "email")) {
    return refuser("where : une colonne unique est attendue, id ou email");
  }
  const cherche = texte(filtre[cles[0]], cles[0]);
  return (c) => c[cles[0] as "id" | "email"] === cherche;
}

function controlerLesChamps(data: unknown): Objet {
  if (data === null || typeof data !== "object") return refuser("data absent");
  return Object.fromEntries(
    Object.entries(data).map(([nom, v]) => [nom, valeur(nom, v)]),
  );
}

async function chercherUn(a: unknown) {
  appels("user.findFirst", a);
  const where = (arguments_(a, ["where"]).where ?? {}) as Objet;
  // Le filtre est d'abord examiné sur un compte témoin : une table vide ne
  // le dispense pas d'être valide.
  satisfait(TEMOIN, where);
  const trouve = comptes.find((c) => satisfait(c, where));
  return trouve ? { ...trouve } : null;
}

async function lireUnique(a: unknown) {
  appels("user.findUnique", a);
  const trouve = comptes.find(unique(arguments_(a, ["where"]).where));
  return trouve ? { ...trouve } : null;
}

async function creer(a: unknown) {
  appels("user.create", a);
  const champs = controlerLesChamps(arguments_(a, ["data"]).data);
  for (const requise of ["tenantId", "email"]) {
    if (champs[requise] === undefined) refuser(`${requise} : manque`);
  }
  if (comptes.some((c) => c.email === champs.email)) {
    refuser("P2002 : adresse déjà prise");
  }
  suivant += 1;
  const cree: Compte = {
    id: `cree-${suivant}`,
    name: null,
    role: "LEARNER",
    service: null,
    isActive: true,
    createdAt: new Date(Date.UTC(2026, 5, suivant)),
    updatedAt: new Date(Date.UTC(2026, 5, suivant)),
    ...(champs as { tenantId: string; email: string }),
  };
  comptes.push(cree);
  return { ...cree };
}

async function modifier(a: unknown) {
  appels("user.update", a);
  const lus = arguments_(a, ["where", "data"]);
  const compte = comptes.find(unique(lus.where));
  const champs = controlerLesChamps(lus.data);
  if (!compte) return refuser("P2025 : aucun compte à modifier");
  if (
    champs.email !== undefined &&
    comptes.some((c) => c !== compte && c.email === champs.email)
  ) {
    refuser("P2002 : adresse déjà prise");
  }
  Object.assign(compte, champs, { updatedAt: new Date(Date.UTC(2026, 6, 1)) });
  return { ...compte };
}

async function supprimer(a: unknown) {
  appels("user.delete", a);
  const place = comptes.findIndex(unique(arguments_(a, ["where"]).where));
  if (place < 0) return refuser("P2025 : aucun compte à supprimer");
  return comptes.splice(place, 1)[0];
}

/** Tout texte d'une valeur JSON, clés comprises, doit pouvoir être rangé. */
function controlerLeJson(v: unknown, ou: string): void {
  if (typeof v === "string") texte(v, ou);
  else if (Array.isArray(v))
    v.forEach((x, i) => controlerLeJson(x, `${ou}[${i}]`));
  else if (v !== null && typeof v === "object") {
    for (const [cle, x] of Object.entries(v)) {
      texte(cle, `${ou}, clé`);
      controlerLeJson(x, `${ou}.${cle}`);
    }
  }
}

async function noterEvenement(a: unknown) {
  appels("event.create", a);
  const data = (arguments_(a, ["data"]).data ?? {}) as Objet;
  for (const [nom, v] of Object.entries(data)) {
    if (nom === "payload") controlerLeJson(v, "payload");
    else if (nom === "tenantId" || nom === "userId" || nom === "type") {
      texte(v, nom);
    } else refuser(`argument inconnu : ${nom}`);
  }
  evenements.push(data);
  return { id: `evenement-${evenements.length}`, ...data };
}

vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findFirst: (a: unknown) => chercherUn(a),
      findUnique: (a: unknown) => lireUnique(a),
      create: (a: unknown) => creer(a),
      update: (a: unknown) => modifier(a),
      delete: (a: unknown) => supprimer(a),
    },
    event: { create: (a: unknown) => noterEvenement(a) },
  },
}));

import { db } from "@/lib/db";
import { POST as CREER } from "./Users/route";
import {
  GET as LIRE,
  PUT as REMPLACER,
  PATCH as MODIFIER,
  DELETE as RETIRER,
} from "./Users/[id]/route";

// ---------------------------------------------------------------------------
// Les comptes, la clé, les demandes.
// ---------------------------------------------------------------------------

const EXT = "urn:humanix:scim:schemas:extension:User:1.0";
const JOHN = "john.durand@entreprise.example";
const NEUF = "nouveau@entreprise.example";

function semer() {
  const base = {
    createdAt: new Date(Date.UTC(2026, 0, 5)),
    updatedAt: new Date(Date.UTC(2026, 0, 5)),
  };
  comptes.length = 0;
  comptes.push(
    {
      ...base,
      id: "camille",
      tenantId: "t1",
      email: "camille.martin@entreprise.example",
      name: "Camille Martin",
      role: "ADMIN",
      service: "Achats",
      isActive: true,
    },
    {
      ...base,
      id: "john",
      tenantId: "t1",
      email: JOHN,
      name: "John Durand",
      role: "LEARNER",
      service: "Vente",
      isActive: true,
    },
    {
      ...base,
      id: "racine",
      tenantId: "t1",
      email: "racine@entreprise.example",
      name: "Compte de plateforme",
      role: "SUPERADMIN",
      service: null,
      isActive: true,
    },
    {
      ...base,
      id: "ailleurs",
      tenantId: "t2",
      email: "alex.durand@autre.example",
      name: "Alex Durand",
      role: "LEARNER",
      service: "Achats",
      isActive: true,
    },
  );
  evenements.length = 0;
  suivant = 0;
}

const CLE_SCIM = {
  ok: true,
  tenantId: "t1",
  apiKeyId: "k1",
  scopes: ["read", "scim"],
};
const CLE_DE_LECTURE = { ...CLE_SCIM, apiKeyId: "k2", scopes: ["read"] };

beforeEach(() => {
  semer();
  appels.mockClear();
  journal.mockClear();
  auth.mockReset();
  auth.mockResolvedValue(CLE_SCIM);
  debit.mockReset();
  debit.mockReturnValue({ ok: true, retryAfter: 0 });
});

type Verbe = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type Demande = {
  nom: string;
  verbe: Verbe;
  /** L'identifiant du chemin. Absent : la demande vise la collection. */
  id?: string;
  /** DELETE ?hard=true. */
  dur?: boolean;
  corps?: unknown;
  attendu?: number;
};

const EN_TETES = {
  authorization: "Bearer essai",
  "content-type": "application/scim+json",
};

/**
 * Joue la demande sur la vraie route. L'identifiant est remis à la route tel
 * que Next le lui remettrait, décodé ; l'adresse ne sert qu'à `?hard=true`.
 */
async function jouer(
  d: Omit<Demande, "nom">,
  corpsBrut?: string,
): Promise<Response> {
  const adresse = `http://test/scim/v2/Users${d.id === undefined ? "" : "/x"}${d.dur ? "?hard=true" : ""}`;
  const req = new Request(adresse, {
    method: d.verbe,
    headers: EN_TETES,
    body:
      corpsBrut ??
      (d.corps === undefined ? undefined : JSON.stringify(d.corps)),
  });
  if (d.id === undefined) return CREER(req);
  const contexte = { params: Promise.resolve({ id: d.id }) };
  if (d.verbe === "GET") return LIRE(req, contexte);
  if (d.verbe === "PUT") return REMPLACER(req, contexte);
  if (d.verbe === "PATCH") return MODIFIER(req, contexte);
  return RETIRER(req, contexte);
}

/** Les noms des appels que la base a reçus, dans l'ordre. */
function recus(): string[] {
  return appels.mock.calls.map(([nom]) => String(nom));
}

/** Les comptes tels qu'ils sont en base, pour voir si une demande y a touché. */
function photo(): string {
  return JSON.stringify(comptes);
}

function compte(id: string): Compte {
  const trouve = comptes.find((c) => c.id === id);
  if (!trouve) throw new Error(`pas de compte ${id}`);
  return trouve;
}

type Erreur = { status: string; scimType?: string; detail: string };

// ---------------------------------------------------------------------------
// 2. Le balayage.
// ---------------------------------------------------------------------------

const NUL = "\u0000";
const HAUTE = "\ud800"; // une demi-paire haute, sans sa basse
const BASSE = "\udc00"; // une demi-paire basse, sans sa haute

const TEXTES_REFUSES: [string, string][] = [
  ["l'octet nul au milieu", `A${NUL}B`],
  ["l'octet nul à la fin", `A${NUL}`],
  ["l'octet nul seul", NUL],
  ["une demi-paire haute au milieu", `A${HAUTE}B`],
  ["une demi-paire haute seule", HAUTE],
  ["une demi-paire basse au milieu", `A${BASSE}B`],
  ["une paire à l'envers", `${BASSE}${HAUTE}`],
];

// Les identifiants : chaque texte refusé, et l'identifiant d'un vrai
// compte auquel on en ajoute un.
const IDENTIFIANTS: [string, string][] = [
  ...TEXTES_REFUSES,
  ["john puis l'octet nul", `john${NUL}`],
  ["l'octet nul puis john", `${NUL}john`],
  ["john puis une demi-paire", `john${HAUTE}`],
];

// Chaque attribut qu'une création ou un remplacement range en base. La
// charge reçoit le texte, et l'adresse à donner au compte quand ce n'est pas
// elle qu'on essaie.
type Charge = (t: string, adresse: string) => Objet;
const ATTRIBUTS: [string, Charge][] = [
  ["userName", (t) => ({ userName: `${t}@entreprise.example` })],
  [
    "emails, adresse principale",
    (t, adresse) => ({
      userName: adresse,
      emails: [{ value: `${t}@entreprise.example`, primary: true }],
    }),
  ],
  [
    "emails, première adresse",
    (t, adresse) => ({
      userName: adresse,
      emails: [{ value: `${t}@entreprise.example` }],
    }),
  ],
  ["displayName", (t, adresse) => ({ userName: adresse, displayName: t })],
  [
    "name.formatted",
    (t, adresse) => ({ userName: adresse, name: { formatted: t } }),
  ],
  [
    "name.givenName",
    (t, adresse) => ({
      userName: adresse,
      name: { givenName: t, familyName: "Durand" },
    }),
  ],
  [
    "name.familyName",
    (t, adresse) => ({
      userName: adresse,
      name: { givenName: "John", familyName: t },
    }),
  ],
  ["service", (t, adresse) => ({ userName: adresse, [EXT]: { service: t } })],
];

// Chaque écriture d'un PATCH qui range un texte en base.
const MODIFICATIONS: [string, (t: string) => Objet][] = [
  [
    "replace userName",
    (t) => ({
      op: "replace",
      path: "userName",
      value: `${t}@entreprise.example`,
    }),
  ],
  [
    "replace displayName",
    (t) => ({ op: "replace", path: "displayName", value: t }),
  ],
  ["add displayName", (t) => ({ op: "add", path: "displayName", value: t })],
  [
    "replace service",
    (t) => ({ op: "replace", path: `${EXT}:service`, value: t }),
  ],
  ["add service", (t) => ({ op: "add", path: `${EXT}:service`, value: t })],
  [
    "sans chemin, userName",
    (t) => ({ op: "replace", value: { userName: `${t}@entreprise.example` } }),
  ],
  [
    "sans chemin, displayName",
    (t) => ({ op: "replace", value: { displayName: t } }),
  ],
  [
    "sans chemin, service",
    (t) => ({ op: "replace", value: { [EXT]: { service: t } } }),
  ],
];

const REMPLACEMENT = { userName: JOHN, displayName: "John Durand" };
const RETOUCHE = {
  Operations: [{ op: "replace", path: "displayName", value: "John D." }],
};

const BALAYAGE: Demande[] = [];
for (const [nom, id] of IDENTIFIANTS) {
  const quoi = `identifiant, ${nom}`;
  BALAYAGE.push(
    { nom: `GET, ${quoi}`, verbe: "GET", id, attendu: 404 },
    {
      nom: `PUT, ${quoi}`,
      verbe: "PUT",
      id,
      corps: REMPLACEMENT,
      attendu: 404,
    },
    {
      nom: `PATCH, ${quoi}`,
      verbe: "PATCH",
      id,
      corps: RETOUCHE,
      attendu: 404,
    },
    { nom: `DELETE, ${quoi}`, verbe: "DELETE", id, attendu: 404 },
    {
      nom: `DELETE définitif, ${quoi}`,
      verbe: "DELETE",
      id,
      dur: true,
      attendu: 404,
    },
  );
}
for (const [attribut, charge] of ATTRIBUTS) {
  for (const [nom, t] of TEXTES_REFUSES) {
    BALAYAGE.push(
      {
        nom: `POST, ${attribut}, ${nom}`,
        verbe: "POST",
        corps: charge(t, NEUF),
        attendu: 400,
      },
      {
        nom: `PUT, ${attribut}, ${nom}`,
        verbe: "PUT",
        id: "john",
        corps: charge(t, JOHN),
        attendu: 400,
      },
    );
  }
}
for (const [ecriture, operation] of MODIFICATIONS) {
  for (const [nom, t] of TEXTES_REFUSES) {
    BALAYAGE.push({
      nom: `PATCH, ${ecriture}, ${nom}`,
      verbe: "PATCH",
      id: "john",
      corps: { Operations: [operation(t)] },
      attendu: 400,
    });
  }
}

describe("le balayage : aucun texte refusé n'atteint la base", () => {
  it("compte ses demandes", () => {
    const par = (code: number) =>
      BALAYAGE.filter((d) => d.attendu === code).length;
    // 10 identifiants sous 5 verbes ; 8 attributs et 7 textes sous POST et
    // PUT ; 8 écritures de PATCH et 7 textes.
    expect(par(404)).toBe(10 * 5);
    expect(par(400)).toBe(8 * 7 * 2 + 8 * 7);
    expect(BALAYAGE).toHaveLength(218);
    expect(new Set(BALAYAGE.map((d) => d.nom)).size).toBe(BALAYAGE.length);
  });

  it.each(BALAYAGE.map((d): [string, Demande] => [d.nom, d]))(
    "%s",
    async (_nom, d) => {
      const avant = photo();
      const res = await jouer(d);
      expect(res.status).toBe(d.attendu);
      expect(res.headers.get("content-type")).toBe("application/scim+json");
      const corps = (await res.json()) as Erreur;
      expect(corps.status).toBe(String(d.attendu));
      if (d.attendu === 404) {
        expect(corps.detail).toBe(`User ${d.id} not found`);
        expect(corps.scimType).toBeUndefined();
      } else {
        expect(corps.scimType).toBe("invalidValue");
      }
      // Rien n'est écrit : ni compte, ni événement, ni ligne au journal.
      expect(photo()).toBe(avant);
      expect(evenements).toHaveLength(0);
      expect(journal).not.toHaveBeenCalled();
      // La base ne reçoit rien d'un identifiant refusé ni d'une création
      // refusée. Un remplacement ou une modification refusés n'ont fait que
      // lire le compte visé.
      const lecture = d.attendu === 400 && d.verbe !== "POST";
      expect(recus()).toEqual(lecture ? ["user.findFirst"] : []);
    },
  );
});

// ---------------------------------------------------------------------------
// 3. L'identifiant.
// ---------------------------------------------------------------------------

const ID_REFUSE = `a${NUL}b`;
const PAR_IDENTIFIANT: [string, Omit<Demande, "nom" | "id">][] = [
  ["GET", { verbe: "GET" }],
  ["PUT", { verbe: "PUT", corps: REMPLACEMENT }],
  ["PATCH", { verbe: "PATCH", corps: RETOUCHE }],
  ["DELETE", { verbe: "DELETE" }],
  ["DELETE définitif", { verbe: "DELETE", dur: true }],
];

describe("un identifiant que la base ne sait pas ranger", () => {
  it.each(PAR_IDENTIFIANT)(
    "%s : répond ce qu'il répond à un identifiant inconnu, sans le chercher",
    async (_nom, d) => {
      const inconnu = await jouer({ ...d, id: "personne" });
      expect(recus()).toEqual(["user.findFirst"]);
      appels.mockClear();
      const refuse = await jouer({ ...d, id: ID_REFUSE });
      expect(recus()).toEqual([]);

      expect(refuse.status).toBe(inconnu.status);
      expect([...refuse.headers]).toEqual([...inconnu.headers]);
      const dit = (await refuse.json()) as Erreur;
      const attendu = (await inconnu.json()) as Erreur;
      expect(dit).toEqual({
        ...attendu,
        detail: `User ${ID_REFUSE} not found`,
      });
    },
  );

  it.each(PAR_IDENTIFIANT)(
    "%s : sans clé valable, 401 d'abord",
    async (_nom, d) => {
      auth.mockResolvedValue({
        ok: false,
        error: "invalid_token",
        status: 401,
      });
      const res = await jouer({ ...d, id: ID_REFUSE });
      expect(res.status).toBe(401);
      expect(recus()).toEqual([]);
    },
  );

  it.each(PAR_IDENTIFIANT)(
    "%s : une clé de lecture ne lit que par GET",
    async (_nom, d) => {
      auth.mockResolvedValue(CLE_DE_LECTURE);
      const res = await jouer({ ...d, id: ID_REFUSE });
      expect(res.status).toBe(d.verbe === "GET" ? 404 : 403);
      expect(recus()).toEqual([]);
    },
  );

  it.each(PAR_IDENTIFIANT)(
    "%s : la limite de débit passe avant",
    async (_nom, d) => {
      debit.mockReturnValue({ ok: false, retryAfter: 17 });
      const res = await jouer({ ...d, id: ID_REFUSE });
      expect(res.status).toBe(429);
      expect(res.headers.get("retry-after")).toBe("17");
      expect(recus()).toEqual([]);
    },
  );

  it("compte dans la limite de débit comme une autre demande", async () => {
    await jouer({ verbe: "GET", id: ID_REFUSE });
    await jouer({ verbe: "DELETE", id: ID_REFUSE });
    expect(debit.mock.calls.map(([cle, limite]) => [cle, limite])).toEqual([
      ["scim:users-get:t1", 200],
      ["scim:users-delete:t1", 100],
    ]);
  });

  // Ces identifiants n'existent pas, mais la base saurait les ranger : ils y
  // sont cherchés comme n'importe quel autre.
  it.each<[string, string]>([
    ["une apostrophe", "a'b"],
    ["le texte « %00 »", "a%00b"],
    ["le texte « \\u0000 »", "a\\u0000b"],
    ["une espace", "a b"],
    ["le texte vide", ""],
    ["des accents", "zoé"],
    ["un émoji, paire complète", "\u{1F600}"],
    ["un caractère de commande", "a\u0001b"],
    ["dix mille lettres", "x".repeat(10_000)],
  ])(
    "%s : la base saurait le ranger, il y est donc cherché",
    async (_nom, id) => {
      const res = await jouer({ verbe: "GET", id });
      expect(res.status).toBe(404);
      expect(appels.mock.calls).toEqual([
        [
          "user.findFirst",
          { where: expect.objectContaining({ id, tenantId: "t1" }) },
        ],
      ]);
    },
  );

  it("un compte de l'espace se lit toujours par son identifiant", async () => {
    const res = await jouer({ verbe: "GET", id: "john" });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: "john", userName: JOHN });
  });

  it("le compte d'un autre espace reste introuvable", async () => {
    const res = await jouer({ verbe: "GET", id: "ailleurs" });
    expect(res.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// 4. Les écritures.
// ---------------------------------------------------------------------------

describe("une écriture que la base ne sait pas ranger", () => {
  it("PATCH dit pourquoi", async () => {
    const res = await jouer({
      verbe: "PATCH",
      id: "john",
      corps: {
        Operations: [{ op: "replace", path: "displayName", value: `A${NUL}B` }],
      },
    });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      schemas: ["urn:ietf:params:scim:api:messages:2.0:Error"],
      status: "400",
      scimType: "invalidValue",
      detail: "A value contains a null character or an unpaired surrogate",
    });
  });

  it("un PATCH refusé n'applique rien, pas même ses opérations valides", async () => {
    for (const operations of [
      [
        { op: "replace", path: "active", value: false },
        { op: "replace", path: "displayName", value: `A${HAUTE}B` },
      ],
      [
        { op: "replace", path: `${EXT}:service`, value: `A${NUL}B` },
        { op: "replace", path: "active", value: false },
        { op: "replace", path: "displayName", value: "John D." },
      ],
    ]) {
      const res = await jouer({
        verbe: "PATCH",
        id: "john",
        corps: { Operations: operations },
      });
      expect(res.status).toBe(400);
      expect(compte("john")).toMatchObject({
        name: "John Durand",
        service: "Vente",
        isActive: true,
      });
    }
    expect(journal).not.toHaveBeenCalled();
  });

  it("un PUT refusé ne remplace rien, pas même ce qui se range", async () => {
    const res = await jouer({
      verbe: "PUT",
      id: "john",
      corps: {
        userName: JOHN,
        displayName: "John D.",
        active: false,
        [EXT]: { role: "ADMIN", service: `A${NUL}B` },
      },
    });
    expect(res.status).toBe(400);
    expect(compte("john")).toMatchObject({
      name: "John Durand",
      role: "LEARNER",
      service: "Vente",
      isActive: true,
    });
  });

  it.each<[string, Omit<Demande, "nom">]>([
    [
      "PUT",
      {
        verbe: "PUT",
        id: "personne",
        corps: { userName: JOHN, displayName: NUL },
      },
    ],
    [
      "PATCH",
      {
        verbe: "PATCH",
        id: "personne",
        corps: {
          Operations: [{ op: "replace", path: "displayName", value: NUL }],
        },
      },
    ],
  ])(
    "%s : un identifiant inconnu l'emporte sur un corps refusé",
    async (_nom, d) => {
      const res = await jouer(d);
      expect(res.status).toBe(404);
    },
  );

  it.each<[string, Omit<Demande, "nom">]>([
    ["POST", { verbe: "POST", corps: { userName: NEUF, displayName: NUL } }],
    [
      "PUT",
      { verbe: "PUT", id: "john", corps: { userName: JOHN, displayName: NUL } },
    ],
    [
      "PATCH",
      {
        verbe: "PATCH",
        id: "john",
        corps: {
          Operations: [{ op: "replace", path: "displayName", value: NUL }],
        },
      },
    ],
  ])(
    "%s : une clé de lecture est refusée avant que le corps soit jugé",
    async (_nom, d) => {
      auth.mockResolvedValue(CLE_DE_LECTURE);
      const res = await jouer(d);
      expect(res.status).toBe(403);
      expect(recus()).toEqual([]);
    },
  );

  it.each<[string, Omit<Demande, "nom">]>([
    [
      "PUT",
      {
        verbe: "PUT",
        id: "racine",
        corps: { userName: JOHN, displayName: NUL },
      },
    ],
    [
      "PATCH",
      {
        verbe: "PATCH",
        id: "racine",
        corps: {
          Operations: [{ op: "replace", path: "displayName", value: NUL }],
        },
      },
    ],
  ])(
    "%s : un compte que SCIM ne gère pas est refusé avant que le corps soit jugé",
    async (_nom, d) => {
      const res = await jouer(d);
      expect(res.status).toBe(403);
      expect(compte("racine").name).toBe("Compte de plateforme");
    },
  );

  it("l'octet nul brut dans le corps n'est pas du JSON : erreur de syntaxe, comme avant", async () => {
    for (const d of [
      { verbe: "POST" as const },
      { verbe: "PUT" as const, id: "john" },
      { verbe: "PATCH" as const, id: "john" },
    ]) {
      const res = await jouer(d, `{"userName":"a${NUL}b@entreprise.example"}`);
      expect(res.status).toBe(400);
      expect(((await res.json()) as Erreur).scimType).toBe("invalidSyntax");
    }
  });

  // Ces textes ne partent pas vers la base : un rôle inconnu retombe sur le
  // plus faible, `active` se lit vrai ou faux, et le produit ne lit ni
  // externalId, ni title, ni un attribut qu'il ne connaît pas.
  it.each(TEXTES_REFUSES)(
    "ce qui n'est pas rangé n'est pas jugé : %s",
    async (_nom, t) => {
      const cree = await jouer({
        verbe: "POST",
        corps: {
          schemas: [t],
          userName: NEUF,
          externalId: t,
          title: t,
          [t]: "x",
          [EXT]: { role: `ADMIN${t}` },
        },
      });
      expect(cree.status).toBe(201);
      expect(compte("cree-1")).toMatchObject({
        email: NEUF,
        name: null,
        role: "LEARNER",
        service: null,
      });

      const avant = photo();
      const modifie = await jouer({
        verbe: "PATCH",
        id: "john",
        corps: {
          Operations: [
            { op: "replace", path: "name.givenName", value: t },
            { op: "replace", path: `displayName${t}`, value: "X" },
            { op: "replace", value: { title: t, externalId: t } },
          ],
        },
      });
      expect(modifie.status).toBe(200);
      expect(photo()).toBe(avant);
    },
  );

  it("un texte refusé puis remplacé dans le même PATCH ne part pas : seul le dernier est écrit", async () => {
    const res = await jouer({
      verbe: "PATCH",
      id: "john",
      corps: {
        Operations: [
          { op: "replace", path: "displayName", value: `A${NUL}B` },
          { op: "replace", path: "displayName", value: "John D." },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(compte("john").name).toBe("John D.");
  });
});

// ---------------------------------------------------------------------------
// 5. Ce qui ne change pas.
// ---------------------------------------------------------------------------

// Des textes inhabituels que la base range : ils sont écrits tels quels.
const ORDINAIRES: [string, string][] = [
  ["des accents", "Zoé Lefèvre-Ñuñez"],
  ["un émoji, paire complète", "A\u{1F600}B"],
  ["un émoji composé par jonction", "\u{1F9D1}\u200D\u{1F527}"],
  ["un caractère de commande", "A\u0001B"],
  ["U+FFFF", "A\uffffB"],
  ["le texte « \\u0000 »", "A\\u0000B"],
  ["le texte « %00 »", "A%00B"],
];

describe("ce qui ne change pas", () => {
  it.each(ORDINAIRES)("POST range %s", async (_nom, t) => {
    const res = await jouer({
      verbe: "POST",
      corps: { userName: NEUF, displayName: t, [EXT]: { service: t } },
    });
    expect(res.status).toBe(201);
    expect(compte("cree-1")).toMatchObject({
      email: NEUF,
      name: t,
      service: t,
    });
    expect(await res.json()).toMatchObject({
      displayName: t,
      [EXT]: { service: t },
    });
  });

  it.each(ORDINAIRES)("PATCH range %s", async (_nom, t) => {
    const res = await jouer({
      verbe: "PATCH",
      id: "john",
      corps: {
        Operations: [
          { op: "replace", path: "displayName", value: t },
          { op: "replace", path: `${EXT}:service`, value: t },
        ],
      },
    });
    expect(res.status).toBe(200);
    expect(compte("john")).toMatchObject({ name: t, service: t });
  });

  it.each(ORDINAIRES)("PUT range %s", async (_nom, t) => {
    const res = await jouer({
      verbe: "PUT",
      id: "john",
      corps: { userName: JOHN, displayName: t, [EXT]: { service: t } },
    });
    expect(res.status).toBe(200);
    expect(compte("john")).toMatchObject({ email: JOHN, name: t, service: t });
  });

  it("DELETE suspend le compte et le note", async () => {
    const res = await jouer({ verbe: "DELETE", id: "john" });
    expect(res.status).toBe(204);
    expect(compte("john").isActive).toBe(false);
    expect(recus()).toEqual(["user.findFirst", "user.update", "event.create"]);
    expect(journal).toHaveBeenCalledTimes(1);
  });

  it("une création s'écrit, se note et se journalise", async () => {
    const res = await jouer({ verbe: "POST", corps: { userName: NEUF } });
    expect(res.status).toBe(201);
    expect(recus()).toEqual(["user.findUnique", "user.create", "event.create"]);
    expect(evenements).toHaveLength(1);
    expect(journal).toHaveBeenCalledTimes(1);
  });

  it("une adresse déjà prise répond 409", async () => {
    const res = await jouer({ verbe: "POST", corps: { userName: JOHN } });
    expect(res.status).toBe(409);
    expect(comptes).toHaveLength(4);
  });

  it("sans userName, la charge est refusée comme avant", async () => {
    for (const d of [
      { verbe: "POST" as const, corps: { displayName: "Sans adresse" } },
      {
        verbe: "PUT" as const,
        id: "john",
        corps: { displayName: "Sans adresse" },
      },
    ]) {
      const res = await jouer(d);
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        scimType: "invalidValue",
        detail: "Missing or invalid userName/email",
      });
    }
  });
});

// ---------------------------------------------------------------------------
// 6. La base simulée, jugée à son tour.
// ---------------------------------------------------------------------------

type Directe = {
  nom: string;
  appel:
    | "user.findFirst"
    | "user.findUnique"
    | "user.create"
    | "user.update"
    | "user.delete"
    | "event.create";
  arguments: Objet;
};

/** Passe un appel tel quel à la base, sans route. */
async function directe(d: Directe): Promise<unknown> {
  const [modele, methode] = d.appel.split(".");
  const cible = (
    db as unknown as Record<
      string,
      Record<string, (a: Objet) => Promise<unknown>>
    >
  )[modele];
  return cible[methode](d.arguments);
}

const nouveau = (champs: Objet) => ({
  data: { tenantId: "t1", email: "directe@entreprise.example", ...champs },
});
const john = (champs: Objet) => ({ where: { id: "john" }, data: champs });

// Ce que les routes enverraient à la base si rien ne les retenait : la vraie
// base le refuse, la base simulée doit le refuser aussi.
const REFUSEES: Directe[] = [
  ...TEXTES_REFUSES.flatMap(([nom, t]): Directe[] => [
    {
      nom: `chercher l'identifiant : ${nom}`,
      appel: "user.findFirst",
      arguments: { where: { id: t, tenantId: "t1" } },
    },
    {
      nom: `chercher l'adresse : ${nom}`,
      appel: "user.findUnique",
      arguments: { where: { email: `${t}@entreprise.example` } },
    },
    {
      nom: `créer avec l'adresse : ${nom}`,
      appel: "user.create",
      arguments: nouveau({ email: `${t}@entreprise.example` }),
    },
    {
      nom: `créer avec le nom : ${nom}`,
      appel: "user.create",
      arguments: nouveau({ name: t }),
    },
    {
      nom: `créer avec le service : ${nom}`,
      appel: "user.create",
      arguments: nouveau({ service: t }),
    },
    {
      nom: `modifier le nom : ${nom}`,
      appel: "user.update",
      arguments: john({ name: t }),
    },
    {
      nom: `modifier le service : ${nom}`,
      appel: "user.update",
      arguments: john({ service: t }),
    },
    {
      nom: `modifier l'adresse : ${nom}`,
      appel: "user.update",
      arguments: john({ email: `${t}@entreprise.example` }),
    },
    {
      nom: `supprimer l'identifiant : ${nom}`,
      appel: "user.delete",
      arguments: { where: { id: t } },
    },
    {
      nom: `noter un événement : ${nom}`,
      appel: "event.create",
      arguments: {
        data: { tenantId: "t1", type: "essai", payload: { userId: t } },
      },
    },
  ]),
  // Ses autres refus, pour qu'une route qui changerait de forme ne passe pas
  // sans qu'on le voie.
  {
    nom: "un argument inconnu",
    appel: "user.findFirst",
    arguments: { where: { id: "john" }, inconnu: 1 },
  },
  {
    nom: "une colonne inconnue",
    appel: "user.findFirst",
    arguments: { where: { inconnue: "x" } },
  },
  {
    nom: "un nombre pour un texte",
    appel: "user.findFirst",
    arguments: { where: { id: 42 } },
  },
  {
    nom: "une recherche unique par une colonne qui ne l'est pas",
    appel: "user.findUnique",
    arguments: { where: { name: "John Durand" } },
  },
  {
    nom: "créer sans adresse",
    appel: "user.create",
    arguments: { data: { tenantId: "t1" } },
  },
  {
    nom: "créer avec une adresse nulle",
    appel: "user.create",
    arguments: nouveau({ email: null }),
  },
  {
    nom: "créer avec une adresse déjà prise",
    appel: "user.create",
    arguments: nouveau({ email: JOHN }),
  },
  {
    nom: "créer avec un rôle inconnu",
    appel: "user.create",
    arguments: nouveau({ role: "INCONNU" }),
  },
  {
    nom: "modifier avec un nombre pour nom",
    appel: "user.update",
    arguments: john({ name: 42 }),
  },
  {
    nom: "modifier un compte qui n'existe pas",
    appel: "user.update",
    arguments: { where: { id: "personne" }, data: { name: "X" } },
  },
  {
    nom: "donner à un compte l'adresse d'un autre",
    appel: "user.update",
    arguments: john({ email: "camille.martin@entreprise.example" }),
  },
  {
    nom: "supprimer un compte qui n'existe pas",
    appel: "user.delete",
    arguments: { where: { id: "personne" } },
  },
];

// Et ce que la vraie base accepte : des textes inhabituels, mais qu'elle
// range.
const ACCEPTEES: Directe[] = [
  {
    nom: "chercher un identifiant inconnu",
    appel: "user.findFirst",
    arguments: { where: { id: "personne", tenantId: "t1" } },
  },
  {
    nom: "chercher une adresse",
    appel: "user.findUnique",
    arguments: { where: { email: JOHN } },
  },
  ...ORDINAIRES.flatMap(([nom, t]): Directe[] => [
    {
      nom: `créer avec le nom : ${nom}`,
      appel: "user.create",
      arguments: nouveau({ name: t }),
    },
    {
      nom: `modifier le service : ${nom}`,
      appel: "user.update",
      arguments: john({ service: t }),
    },
  ]),
  {
    nom: "vider le nom",
    appel: "user.update",
    arguments: john({ name: null }),
  },
  {
    nom: "suspendre",
    appel: "user.update",
    arguments: john({ isActive: false }),
  },
  {
    nom: "noter un événement",
    appel: "event.create",
    arguments: {
      data: {
        tenantId: "t1",
        userId: "john",
        type: "essai",
        payload: { source: "scim" },
      },
    },
  },
];

describe("la base simulée refuse ce que la vraie base refuse", () => {
  it.each(REFUSEES.map((d): [string, Directe] => [d.nom, d]))(
    "%s",
    async (_nom, d) => {
      const avant = photo();
      await expect(directe(d)).rejects.toBeInstanceOf(RefusDeLaBase);
      expect(photo()).toBe(avant);
      expect(evenements).toHaveLength(0);
    },
  );

  it.each(ACCEPTEES.map((d): [string, Directe] => [d.nom, d]))(
    "elle accepte : %s",
    async (_nom, d) => {
      await expect(directe(d)).resolves.not.toThrow();
    },
  );

  it("chaque refus dit lequel des deux textes il a vu", async () => {
    const raison = async (t: string) =>
      directe({
        nom: "",
        appel: "user.update",
        arguments: john({ name: t }),
      }).then(
        () => "accepté",
        (e: Error) => e.message,
      );
    expect(await raison(`A${NUL}B`)).toBe("name : octet nul");
    expect(await raison(`A${HAUTE}B`)).toBe("name : demi-paire haute isolée");
    expect(await raison(`A${HAUTE}`)).toBe("name : demi-paire haute isolée");
    expect(await raison(`A${BASSE}B`)).toBe("name : demi-paire basse isolée");
    expect(await raison("A\u{1F600}B")).toBe("accepté");
  });
});
