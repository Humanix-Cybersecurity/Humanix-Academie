// SPDX-License-Identifier: AGPL-3.0-or-later
// Mapping bidirectionnel User Prisma <-> SCIM User.
// Les champs custom Humanix (role, service) sont exposes via une extension
// dediee : urn:humanix:scim:schemas:extension:User:1.0

import { SCIM_SCHEMAS, type ScimUser, type ScimName } from "./types";
import { hasUnstorableText } from "./storable";

type PrismaUser = {
  id: string;
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};

const HUMANIX_EXT = SCIM_SCHEMAS.HUMANIX_USER;

// SECURITE : roles provisionnables via SCIM (IdP du tenant). SUPERADMIN est un
// role d'OPERATEUR PLATEFORME et ne doit JAMAIS pouvoir etre attribue par un
// IdP client (sinon un tenant se fabrique un acces plateforme). Tout role hors
// de cette liste (y compris SUPERADMIN ou une valeur inconnue) retombe sur le
// role le plus faible. Garde central applique aux chemins create ET patch.
const SCIM_ASSIGNABLE_ROLES = new Set(["LEARNER", "MANAGER", "RSSI", "ADMIN"]);

export function coerceScimRole(raw: unknown): string {
  if (typeof raw !== "string") return "LEARNER";
  const r = raw.trim().toUpperCase();
  return SCIM_ASSIGNABLE_ROLES.has(r) ? r : "LEARNER";
}

/**
 * Une adresse s'enregistre en minuscules, sans espace autour.
 *
 * Le produit cherche un compte par son adresse en minuscules a la connexion
 * (lib/auth.ts), et les autres creations de compte l'enregistrent ainsi. Un
 * annuaire envoie souvent "Camille.Martin@Entreprise.example" : enregistree
 * telle quelle, cette personne ne pourrait pas se connecter.
 */
export function normalizeScimEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Lit un booleen SCIM : true, false, ou leur ecriture en chaine.
 *
 * Microsoft Entra ID, sans l'option aadOptscim062020, desactive un compte par
 * { "op": "Replace", "path": "active", "value": "False" } : une CHAINE. Or
 * Boolean("False") vaut true : le compte que l'annuaire desactive resterait
 * actif. Toute autre valeur rend null : a l'appelant de la refuser.
 */
export function parseScimBoolean(raw: unknown): boolean | null {
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "string") {
    const v = raw.trim().toLowerCase();
    if (v === "true") return true;
    if (v === "false") return false;
  }
  return null;
}

/**
 * Operation PATCH refusee. La route en fait une reponse 400 (RFC 7644,
 * section 3.12) : mieux vaut dire non a l'annuaire, qui l'affichera, que
 * repondre 200 sans avoir rien change.
 */
export class ScimPatchError extends Error {
  constructor(
    message: string,
    readonly scimType: "invalidSyntax" | "invalidValue",
  ) {
    super(message);
    this.name = "ScimPatchError";
  }
}

const SCIM_PATCH_OPS = new Set(["add", "replace", "remove"]);

function readActive(raw: unknown): boolean {
  const active = parseScimBoolean(raw);
  if (active === null) {
    throw new ScimPatchError(
      'Attribute "active" expects true or false',
      "invalidValue",
    );
  }
  return active;
}

/**
 * Convertit un User Prisma en SCIM User pour reponse GET.
 */
export function prismaToScim(user: PrismaUser, baseUrl: string): ScimUser {
  const split = splitName(user.name);
  return {
    schemas: [SCIM_SCHEMAS.USER, HUMANIX_EXT],
    id: user.id,
    userName: user.email,
    name: split,
    displayName: user.name ?? user.email,
    emails: [
      {
        value: user.email,
        primary: true,
        type: "work",
      },
    ],
    active: user.isActive,
    [HUMANIX_EXT]: {
      role: user.role,
      service: user.service,
    },
    meta: {
      resourceType: "User",
      created: user.createdAt.toISOString(),
      lastModified: user.updatedAt.toISOString(),
      location: `${baseUrl}/scim/v2/Users/${user.id}`,
      version: `W/"${user.updatedAt.getTime()}"`,
    },
  };
}

/**
 * Convertit un payload SCIM POST/PUT en update Prisma.
 * Retourne null si payload invalide, ou si un de ses textes ne peut pas etre
 * range en base (cf. ./storable.ts).
 */
export function scimToPrismaCreate(payload: unknown): {
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
} | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;

  const userName = typeof p.userName === "string" ? p.userName : null;
  if (!userName) return null;

  // Email primaire
  const emails = Array.isArray(p.emails)
    ? (p.emails as Record<string, unknown>[])
    : [];
  const primaryEmail = emails.find((e) => e.primary === true) ?? emails[0];
  const email =
    (primaryEmail && typeof primaryEmail.value === "string"
      ? primaryEmail.value
      : null) ?? userName;

  // Nom : displayName en priorite, sinon name.formatted, sinon givenName + familyName
  const name = extractDisplayName(p);

  // Active (default true)
  // "False" en chaine (Microsoft Entra ID) vaut false, pas Boolean("False").
  const active =
    p.active === undefined
      ? true
      : (parseScimBoolean(p.active) ?? Boolean(p.active));

  // Extension Humanix
  const ext = p[HUMANIX_EXT] as Record<string, unknown> | undefined;
  const role = coerceScimRole(ext?.role);
  const service =
    (ext && typeof ext.service === "string" && ext.service.trim()) || null;

  const user = {
    email: normalizeScimEmail(email),
    name,
    role,
    service,
    isActive: active,
  };
  // Un texte que la base ne sait pas ranger : la charge est refusee ici,
  // plutot que de laisser l'ecriture echouer.
  return hasUnstorableText(user) ? null : user;
}

/**
 * Convertit un payload SCIM PUT en mise a jour Prisma.
 *
 * PUT remplace ce qui est ENVOYE. Ce qui manque n'est pas retire : un
 * annuaire qui ne connait pas l'extension Humanix (c'est le cas par defaut)
 * envoie un PUT sans role ni service. Lu comme une creation, ce PUT
 * retrogradait un ADMIN en LEARNER, vidait son service, et reactivait un
 * compte suspendu des que "active" manquait.
 *
 * Retourne null si payload invalide (userName manquant).
 */
export function scimToPrismaReplace(payload: unknown): {
  email: string;
  name: string | null;
  role?: string;
  service?: string | null;
  isActive?: boolean;
} | null {
  const created = scimToPrismaCreate(payload);
  if (!created) return null;
  const p = payload as Record<string, unknown>;
  const ext = p[HUMANIX_EXT] as Record<string, unknown> | null | undefined;
  const has = (key: string) =>
    typeof ext === "object" && ext !== null && ext[key] !== undefined;
  return {
    email: created.email,
    name: created.name,
    ...(has("role") && { role: created.role }),
    ...(has("service") && { service: created.service }),
    ...(p.active !== undefined && { isActive: created.isActive }),
  };
}

/**
 * Applique les operations PATCH sur un user Prisma existant.
 * Renvoie un partial update (champs a mettre a jour).
 *
 * Chemins pris en charge : active, userName, displayName, les deux attributs
 * de l'extension Humanix (role, service), et la forme sans "path" dont la
 * valeur porte ces memes attributs. Tout autre chemin (name.givenName,
 * emails[type eq "work"].value, extension enterprise) est ignore sans erreur.
 *
 * Leve ScimPatchError si une operation est mal formee, si "active" ne recoit
 * ni vrai ni faux, ou si un texte a ecrire ne peut pas etre range en base
 * (cf. ./storable.ts) : rien n'est alors applique, pas meme les operations
 * valides du meme lot.
 */
export function applyScimPatch(
  current: PrismaUser,
  ops: readonly unknown[],
): Partial<{
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
}> {
  const update: Record<string, unknown> = {};

  for (const candidate of ops) {
    if (!candidate || typeof candidate !== "object") {
      throw new ScimPatchError(
        "Each operation must be an object",
        "invalidSyntax",
      );
    }
    const rawOp = candidate as {
      op?: unknown;
      path?: unknown;
      value?: unknown;
    };
    if (
      typeof rawOp.op !== "string" ||
      !SCIM_PATCH_OPS.has(rawOp.op.toLowerCase())
    ) {
      throw new ScimPatchError(
        'Each operation needs "op": add, replace or remove',
        "invalidSyntax",
      );
    }
    if (rawOp.path !== undefined && typeof rawOp.path !== "string") {
      throw new ScimPatchError('"path" must be a string', "invalidSyntax");
    }
    const op = rawOp.op.toLowerCase();
    const path = rawOp.path?.toLowerCase();
    const value = rawOp.value;

    if (op === "remove") {
      // Reset au null/false selon le champ
      if (path === "active") update.isActive = false;
      if (path === "name" || path === "displayname") update.name = null;
      continue;
    }

    // add / replace : meme traitement (idempotence)
    if (path === "active") {
      update.isActive = readActive(value);
    } else if (path === "username") {
      if (typeof value === "string") update.email = normalizeScimEmail(value);
    } else if (path === "displayname") {
      if (typeof value === "string") update.name = value;
    } else if (path?.startsWith(HUMANIX_EXT.toLowerCase())) {
      // urn:humanix:...:User:1.0:role ou ...:service
      const sub = path.split(":").pop() ?? "";
      if (sub === "role" && typeof value === "string")
        update.role = coerceScimRole(value);
      if (sub === "service" && typeof value === "string")
        update.service = value;
    } else if (!path && value && typeof value === "object") {
      // PATCH bulk sans path : value contient un payload partiel SCIM
      const v = value as Record<string, unknown>;
      if (v.active !== undefined) update.isActive = readActive(v.active);
      if (typeof v.userName === "string")
        update.email = normalizeScimEmail(v.userName);
      if (typeof v.displayName === "string") update.name = v.displayName;
      const ext = v[HUMANIX_EXT] as Record<string, unknown> | undefined;
      if (ext) {
        if (typeof ext.role === "string")
          update.role = coerceScimRole(ext.role);
        if (typeof ext.service === "string") update.service = ext.service;
      }
    }
  }

  if (hasUnstorableText(update)) {
    throw new ScimPatchError(
      "A value contains a null character or an unpaired surrogate",
      "invalidValue",
    );
  }

  return update as Partial<{
    email: string;
    name: string | null;
    role: string;
    service: string | null;
    isActive: boolean;
  }>;
}

// ---------- Helpers prives ----------

function splitName(full: string | null): ScimName | undefined {
  if (!full) return undefined;
  const trimmed = full.trim();
  if (!trimmed) return undefined;
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return { formatted: trimmed, givenName: trimmed };
  }
  return {
    formatted: trimmed,
    givenName: parts[0],
    familyName: parts.slice(1).join(" "),
  };
}

function extractDisplayName(p: Record<string, unknown>): string | null {
  if (typeof p.displayName === "string" && p.displayName.trim()) {
    return p.displayName.trim();
  }
  const name = p.name as Record<string, unknown> | undefined;
  if (name) {
    if (typeof name.formatted === "string" && name.formatted.trim()) {
      return name.formatted.trim();
    }
    const given = typeof name.givenName === "string" ? name.givenName : "";
    const family = typeof name.familyName === "string" ? name.familyName : "";
    const composed = `${given} ${family}`.trim();
    if (composed) return composed;
  }
  return null;
}
