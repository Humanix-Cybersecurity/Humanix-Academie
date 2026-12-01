// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Chiffrement AES-256-GCM du jeton d'acces personnel CISO Assistant.
//
// Memes garanties qu'en SMTP (lib/smtp/encryption.ts) :
//   - Cle derivee de AUTH_SECRET via HKDF -> isolation des secrets par
//     domaine (info distincte de "smtp-password-v1").
//   - IV aleatoire 12 octets par chiffrement (jamais reutilise).
//   - Tag d'authentification GCM 16 octets : detecte manipulation BDD.
//   - Format stocke : "<iv_b64url>:<ciphertext+tag_b64url>".
//
// Si AUTH_SECRET change, les jetons CISO Assistant enregistres deviennent
// illisibles et l'admin doit reconfigurer la connexion. Volontaire :
// resistance a une fuite de BDD seule.
//
// La connexion par compte et mot de passe n'existe plus (CISO Assistant a
// retire sa route de connexion a la v3.18.3) : ce fichier ne chiffre et ne
// relit plus que le jeton.

import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const TAG_LENGTH = 16;
// Libelle d'origine, garde tel quel : le jeton est chiffre exactement comme
// l'etait le mot de passe (meme cle derivee, meme format).
const HKDF_INFO = "ciso-password-v1";

function getKey(): Buffer {
  const secret = process.env.AUTH_SECRET ?? "";
  if (secret.length < 16) {
    throw new Error(
      "AUTH_SECRET trop court (>=16 chars requis) pour chiffrer le jeton CISO Assistant.",
    );
  }
  const derived = hkdfSync(
    "sha256",
    Buffer.from(secret),
    Buffer.alloc(0),
    Buffer.from(HKDF_INFO),
    KEY_LENGTH,
  );
  return Buffer.from(derived);
}

function b64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function b64urlDecode(s: string): Buffer {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/") + pad, "base64");
}

export function encryptCisoToken(plaintext: string): string {
  if (!plaintext) {
    throw new Error("jeton vide");
  }
  const key = getKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${b64url(iv)}:${b64url(Buffer.concat([enc, tag]))}`;
}

export function decryptCisoToken(stored: string): string {
  if (!stored || !stored.includes(":")) {
    throw new Error("format invalide (attendu : iv:cipher)");
  }
  const [ivB64, combinedB64] = stored.split(":");
  const iv = b64urlDecode(ivB64);
  const combined = b64urlDecode(combinedB64);
  if (iv.length !== IV_LENGTH) {
    throw new Error("IV de mauvaise longueur");
  }
  if (combined.length < TAG_LENGTH + 1) {
    throw new Error("ciphertext trop court");
  }
  const enc = combined.subarray(0, combined.length - TAG_LENGTH);
  const tag = combined.subarray(combined.length - TAG_LENGTH);
  const decipher = createDecipheriv(ALGO, getKey(), iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return dec.toString("utf8");
}

/**
 * Le jeton d'une connexion enregistree, ou null quand elle n'en a pas.
 *
 * Une connexion enregistree avant le passage au jeton n'a qu'un compte et un
 * mot de passe : ils ne sont PAS relus, et ne tiennent pas lieu de jeton.
 * Sans jeton, l'appelant ne tente rien (cf. TOKEN_REQUIRED_MESSAGE).
 */
export function readCisoToken(conn: {
  tokenEnc: string | null;
}): string | null {
  return conn.tokenEnc ? decryptCisoToken(conn.tokenEnc) : null;
}
