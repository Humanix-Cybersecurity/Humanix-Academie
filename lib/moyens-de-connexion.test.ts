// SPDX-License-Identifier: AGPL-3.0-or-later
// Le retrait des moyens de connexion n'en oublie aucun.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { retirerMoyensDeConnexion } from "@/lib/moyens-de-connexion";

type Appel = [operation: string, argument: unknown];

/** Un client d'écriture qui note ce qu'on lui demande, dans l'ordre. */
function clientQuiNote() {
  const appels: Appel[] = [];
  const table = (nom: string) => ({
    deleteMany: async (a: unknown) => {
      appels.push([`${nom}.deleteMany`, a]);
      return { count: 0 };
    },
  });
  const tx = {
    user: {
      update: async (a: unknown) => {
        appels.push(["user.update", a]);
        return {};
      },
    },
    webAuthnCredential: table("webAuthnCredential"),
    passwordResetToken: table("passwordResetToken"),
    account: table("account"),
    session: table("session"),
  };
  return {
    appels,
    tx: tx as unknown as Parameters<typeof retirerMoyensDeConnexion>[0],
  };
}

describe("retirerMoyensDeConnexion", () => {
  it("retire le mot de passe, le second facteur, les clés d'accès, les jetons et les identités liées", async () => {
    const { appels, tx } = clientQuiNote();

    await retirerMoyensDeConnexion(tx, "u1");

    expect(appels).toEqual([
      [
        "user.update",
        {
          where: { id: "u1" },
          data: {
            passwordHash: null,
            passwordUpdatedAt: null,
            mfaSecret: null,
            mfaEnabled: false,
            mfaEnabledAt: null,
            mfaBackupCodesHash: null,
          },
        },
      ],
      ["webAuthnCredential.deleteMany", { where: { userId: "u1" } }],
      ["passwordResetToken.deleteMany", { where: { userId: "u1" } }],
      ["account.deleteMany", { where: { userId: "u1" } }],
      ["session.deleteMany", { where: { userId: "u1" } }],
    ]);
  });

  it("ne vise que le compte désigné", async () => {
    const { appels, tx } = clientQuiNote();
    await retirerMoyensDeConnexion(tx, "u2");
    for (const [, argument] of appels) {
      expect(JSON.stringify(argument)).toContain('"u2"');
    }
  });
});

// Le schéma grandit : un nouveau moyen de connexion doit être retiré lui
// aussi, ou dit ici ne pas en être un. Ces tests lisent le schéma et le
// confrontent à ce que le module retire.
describe("le schéma et le retrait disent la même chose", () => {
  const schema = readFileSync(
    join(process.cwd(), "prisma/schema.prisma"),
    "utf8",
  );
  const modeles = new Map(
    [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  // Les colonnes d'un modèle, sans ses relations vers un autre modèle.
  const colonnes = (corps: string) =>
    corps
      .split("\n")
      .map((ligne) => ligne.trim())
      .filter((ligne) => ligne !== "" && !ligne.startsWith("//"))
      .map((ligne) => ligne.split(/\s+/))
      .filter(
        ([nom, type]) =>
          /^[a-zA-Z_]\w*$/.test(nom) &&
          !modeles.has((type ?? "").replace(/[?[\]]/g, "")),
      )
      .map(([nom]) => nom);
  const retrait = readFileSync(
    join(process.cwd(), "lib/moyens-de-connexion.ts"),
    "utf8",
  );

  it("le schéma se lit", () => {
    expect(modeles.size).toBeGreaterThan(50);
    expect(colonnes(modeles.get("User") ?? "")).toContain("passwordHash");
  });

  it("chaque colonne de mot de passe ou de second facteur du compte est retirée, ou gardée à dessein", () => {
    // Une exigence posée par l'administration, pas un moyen de connexion.
    const GARDEES = ["mfaForced"];
    const duCompte = colonnes(modeles.get("User") ?? "").filter((nom) =>
      /password|mfa|totp|otp|secret|passkey|pin/i.test(nom),
    );
    expect(duCompte.length).toBeGreaterThanOrEqual(7);
    for (const nom of duCompte) {
      if (GARDEES.includes(nom)) {
        expect(retrait, nom).not.toMatch(new RegExp(`\\b${nom}:`));
      } else {
        expect(retrait, `colonne oubliée : ${nom}`).toMatch(
          new RegExp(`\\b${nom}: (null|false),`),
        );
      }
    }
  });

  it("chaque table qui tient un jeton, un secret ou une clé par compte est vidée, ou dite hors sujet", () => {
    // Ni l'une ni l'autre n'ouvre le compte.
    const HORS_SUJET: Record<string, string> = {
      PhishingResult: "jeton de suivi d'une simulation d'hameçonnage",
      ExpertProfile: "titres et diplômes d'un profil d'expert",
    };
    const parCompte = [...modeles]
      .filter(
        ([nom, corps]) =>
          nom !== "User" &&
          colonnes(corps).includes("userId") &&
          colonnes(corps).some((c) =>
            /token|secret|hash|key|credential|password/i.test(c),
          ),
      )
      .map(([nom]) => nom);

    expect(parCompte).toEqual(
      expect.arrayContaining([
        "WebAuthnCredential",
        "PasswordResetToken",
        "Account",
        "Session",
      ]),
    );
    for (const nom of parCompte) {
      if (nom in HORS_SUJET) continue;
      const client = nom[0].toLowerCase() + nom.slice(1);
      expect(retrait, `table oubliée : ${nom}`).toContain(
        `tx.${client}.deleteMany({ where: { userId } })`,
      );
    }
    // Rien n'est dit hors sujet qui n'existe plus.
    for (const nom of Object.keys(HORS_SUJET)) {
      expect(parCompte, nom).toContain(nom);
    }
  });
});
