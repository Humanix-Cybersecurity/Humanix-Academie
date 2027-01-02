// SPDX-License-Identifier: AGPL-3.0-or-later
// Le code d'une erreur de connexion arrive-t-il jusqu'a l'ecran ?
//
// Le defaut corrige ici a vecu des mois sans qu'aucun test le voie : le
// fournisseur levait `new Error("MfaRequired")`, l'ecran cherchait
// « MfaRequired » dans la reponse, et entre les deux Auth.js remplaçait le
// tout par « Configuration ». Un compte protege par un second facteur ne
// pouvait pas se connecter par mot de passe : le champ du code ne s'affichait
// jamais.
//
// Ces tests rejouent donc l'echange complet avec la vraie bibliotheque, du
// `authorize` jusqu'a ce que `signIn` rend au navigateur, puis jusqu'au
// message affiche.
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Auth } from "@auth/core";
import { CredentialsSignin } from "@auth/core/errors";
import Credentials from "@auth/core/providers/credentials";
import { describe, expect, it } from "vitest";
import { ErreurConnexion } from "@/lib/auth-erreur-connexion";
import {
  CODES_CONNEXION,
  codeErreurConnexion,
  humanizeAuthError,
} from "@/lib/auth-errors";

const RACINE = process.cwd();
const ORIGINE = "http://localhost:3000";
const MESSAGE_CONFIGURATION = humanizeAuthError("Configuration");

/**
 * Joue une connexion par mot de passe contre Auth.js, avec un `authorize`
 * donne, et rend ce que `signIn({ redirect: false })` rend au navigateur :
 * les parametres `error` et `code` de l'adresse renvoyee.
 */
async function connexion(
  authorize: () => Promise<null>,
): Promise<{ error?: string; code?: string }> {
  const config = {
    basePath: "/api/auth",
    secret: "secret-de-test-sans-valeur-0123456789abcdef",
    trustHost: true,
    logger: { error() {}, warn() {}, debug() {} },
    providers: [Credentials({ id: "password", credentials: {}, authorize })],
  };
  const csrf = await Auth(new Request(`${ORIGINE}/api/auth/csrf`), config);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const cookie = csrf.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

  const reponse = await Auth(
    new Request(`${ORIGINE}/api/auth/callback/password`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        // L'en-tete que pose le `signIn` du navigateur : la bibliotheque
        // repond alors par l'adresse de redirection au lieu de rediriger.
        "x-auth-return-redirect": "1",
        cookie,
      },
      body: new URLSearchParams({
        csrfToken,
        email: "personne@entreprise.example",
        password: "sans-importance",
      }),
    }),
    config,
  );
  const { url } = (await reponse.json()) as { url: string };
  const params = new URL(url).searchParams;
  return {
    error: params.get("error") ?? undefined,
    code: params.get("code") ?? undefined,
  };
}

describe("ErreurConnexion", () => {
  it("appartient a la famille que la bibliotheque laisse passer", () => {
    const e = new ErreurConnexion("MfaRequired");
    expect(e).toBeInstanceOf(CredentialsSignin);
    expect(e.code).toBe("MfaRequired");
    expect(e.type).toBe("CredentialsSignin");
  });
});

describe("de authorize jusqu'a l'ecran", () => {
  it.each(CODES_CONNEXION)(
    "le code %s arrive au navigateur et donne son message",
    async (attendu) => {
      const res = await connexion(async () => {
        throw new ErreurConnexion(attendu);
      });
      expect(res).toEqual({ error: "CredentialsSignin", code: attendu });

      const code = codeErreurConnexion(res);
      expect(code).toBe(attendu);
      const message = humanizeAuthError(code);
      expect(message).not.toBe(MESSAGE_CONFIGURATION);
      expect(message).not.toBe(humanizeAuthError("CredentialsSignin"));
    },
  );

  it("un mauvais mot de passe reste « Identifiants invalides »", async () => {
    const res = await connexion(async () => null);
    expect(res.error).toBe("CredentialsSignin");
    expect(humanizeAuthError(codeErreurConnexion(res))).toBe(
      "Identifiants invalides.",
    );
  });

  it("une erreur ordinaire devient « Configuration » : le defaut d'origine", async () => {
    // Ce test ne protege rien : il montre pourquoi `authorize` ne doit jamais
    // lever une erreur ordinaire. Si la bibliotheque change un jour ce
    // comportement, il le dira.
    const res = await connexion(async () => {
      throw new Error("MfaRequired");
    });
    expect(res).toEqual({ error: "Configuration", code: undefined });
    expect(humanizeAuthError(codeErreurConnexion(res))).toBe(
      MESSAGE_CONFIGURATION,
    );
  });
});

describe("une seule copie de la bibliotheque", () => {
  it("next-auth et le produit chargent le meme @auth/core", () => {
    // `instanceof` ne vaut qu'entre classes de la meme copie. Si une montee de
    // version loge un second @auth/core sous next-auth, ErreurConnexion n'est
    // plus reconnue et le defaut revient sans bruit.
    expect(
      existsSync(
        path.join(RACINE, "node_modules/next-auth/node_modules/@auth/core"),
      ),
    ).toBe(false);

    const depuisLeProduit = createRequire(path.join(RACINE, "package.json"));
    const depuisNextAuth = createRequire(
      path.join(RACINE, "node_modules/next-auth/package.json"),
    );
    expect(depuisNextAuth.resolve("@auth/core/errors")).toBe(
      depuisLeProduit.resolve("@auth/core/errors"),
    );
  });
});

describe("lib/auth.ts", () => {
  const source = readFileSync(path.join(RACINE, "lib/auth.ts"), "utf8");

  // Chaque fournisseur Credentials : de son `authorize` a la fin de l'objet.
  const corps = source
    .split(/\n {6}async authorize\(/)
    .slice(1)
    .map((suite) => suite.split(/\n {4}\}\),\n/)[0]);

  it("retrouve les fournisseurs Credentials", () => {
    // Si la mise en forme change, ce decoupage ne trouve plus rien et les
    // deux tests suivants passeraient a vide.
    expect(corps.length).toBeGreaterThanOrEqual(3);
    expect(corps.some((c) => c.includes("verifyPassword("))).toBe(true);
  });

  it("aucun authorize ne leve une erreur ordinaire", () => {
    for (const c of corps) {
      expect(c).not.toMatch(/throw new Error\(/);
    }
  });

  it("le fournisseur par mot de passe leve chacun des codes connus", () => {
    const motDePasse = corps.find((c) => c.includes("verifyPassword(")) ?? "";
    for (const code of CODES_CONNEXION) {
      expect(motDePasse).toContain(`new ErreurConnexion("${code}")`);
    }
  });
});
