// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une preuve signee ne vaut que pour l'usage qui l'a emise.
//
// Plusieurs cookies du produit sont des preuves signees a partir de
// AUTH_SECRET : le defi d'enrolement d'une cle de securite, le defi de
// connexion par cle, la preuve qu'une cle vient d'etre presentee, la preuve
// qu'un second facteur vient d'etre verifie. Elles ont la meme forme, mais
// pas la meme valeur : chacune ne doit etre acceptee que la ou elle est
// attendue.
//
// Chaque usage derive donc sa propre cle de signature (HKDF-SHA256, comme
// lib/smtp/encryption.ts), et l'enveloppe porte le nom de son usage. Une
// preuve ne se relit qu'avec la cle de l'usage attendu : celle d'un autre
// usage, ou une preuve signee directement avec AUTH_SECRET, est refusee.
//
// Tout nouveau cookie de preuve passe par ce module, avec un usage a lui.
// Fonctions pures, testees sans reseau ni base.

import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/**
 * Les usages connus. En ajouter un ici plutot que d'en reutiliser un : deux
 * preuves qui partagent un usage redeviennent interchangeables.
 */
export const USAGES_SIGNATURE = [
  // Defi d'enrolement d'une cle de securite (cookie wac_reg).
  "webauthn-enrolement",
  // Defi de connexion par cle de securite (cookie wac_login).
  "webauthn-connexion",
  // Preuve qu'une cle vient d'etre presentee (cookie wac_fresh).
  "webauthn-preuve",
  // Preuve qu'un second facteur vient d'etre verifie (cookie mfa_fresh).
  "second-facteur",
  // Marqueur d'un enrolement de second facteur tout juste confirme par un
  // code (cookie mfa_enrol), le temps de lire ses codes de secours.
  "second-facteur-enrolement",
] as const;

export type UsageSignature = (typeof USAGES_SIGNATURE)[number];

type Enveloppe = { expiresAt: number };

const LONGUEUR_CLE = 32;

function cleDeLUsage(usage: UsageSignature): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET non defini");
  // Le libelle est versionne : le changer invalide toutes les preuves de
  // l'usage, sans toucher aux autres.
  const derivee = hkdfSync(
    "sha256",
    Buffer.from(secret, "utf-8"),
    Buffer.alloc(0),
    Buffer.from(`humanix-preuve-signee:${usage}:v1`, "utf-8"),
    LONGUEUR_CLE,
  );
  return Buffer.from(derivee);
}

/**
 * Signe une enveloppe pour un usage. Forme : charge base64url, un point,
 * signature base64url. L'usage est ecrit dans la charge et relu a la
 * verification, en plus de la cle qui lui est propre.
 */
export function signerPourUsage<T extends Enveloppe>(
  usage: UsageSignature,
  enveloppe: T,
): string {
  const charge = Buffer.from(
    JSON.stringify({ ...enveloppe, usage }),
    "utf-8",
  ).toString("base64url");
  const signature = createHmac("sha256", cleDeLUsage(usage))
    .update(charge)
    .digest("base64url");
  return `${charge}.${signature}`;
}

/**
 * Relit une preuve pour un usage. Rend l'enveloppe, ou null si la preuve est
 * absente, mal formee, signee pour un autre usage ou avec une autre cle,
 * modifiee, ou expiree. L'appelant verifie ensuite ce que l'enveloppe dit
 * (a qui elle appartient, par exemple).
 */
export function lirePourUsage<T extends Enveloppe>(
  usage: UsageSignature,
  preuve: string | null | undefined,
  maintenant: number = Date.now(),
): T | null {
  if (!preuve) return null;
  const morceaux = preuve.split(".");
  if (morceaux.length !== 2) return null;
  const [charge, signature] = morceaux;
  const attendue = createHmac("sha256", cleDeLUsage(usage))
    .update(charge)
    .digest();
  let recue: Buffer;
  try {
    recue = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (attendue.length !== recue.length || !timingSafeEqual(attendue, recue)) {
    return null;
  }
  let lue: unknown;
  try {
    lue = JSON.parse(Buffer.from(charge, "base64url").toString("utf-8"));
  } catch {
    return null;
  }
  if (typeof lue !== "object" || lue === null) return null;
  const enveloppe = lue as Record<string, unknown>;
  if (enveloppe.usage !== usage) return null;
  if (
    typeof enveloppe.expiresAt !== "number" ||
    enveloppe.expiresAt < maintenant
  ) {
    return null;
  }
  return enveloppe as unknown as T;
}
