// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  needsMfaStepUp,
  cheminExemptDeStepUp,
  doitExigerStepUp,
  nettoyerNext,
  signMfaFresh,
  verifyMfaFresh,
  mfaFreshCookieDomain,
  MFA_FRESH_TTL_MS,
  signerEnrolementConfirme,
  verifierEnrolementConfirme,
  MFA_ENROL_TTL_MS,
  renvoiVersLeSecondFacteur,
} from "./step-up";

beforeAll(() => {
  process.env.AUTH_SECRET = "secret-de-test-au-moins-seize-caracteres";
});

describe("needsMfaStepUp", () => {
  // La voie mot de passe a deja verifie le code TOTP quand la 2FA est active.
  it("mot de passe + 2FA active : rien a redemander", () => {
    expect(
      needsMfaStepUp({
        provider: "password",
        mfaEnabled: true,
        mfaForced: false,
      }),
    ).toBe(false);
  });
  it("mot de passe + 2FA imposee mais non configuree : installer", () => {
    expect(
      needsMfaStepUp({
        provider: "password",
        mfaEnabled: false,
        mfaForced: true,
      }),
    ).toBe(true);
  });
  it("mot de passe sans 2FA ni obligation : rien", () => {
    expect(
      needsMfaStepUp({
        provider: "password",
        mfaEnabled: false,
        mfaForced: false,
      }),
    ).toBe(false);
  });
  it("cle d'acces : facteur fort, jamais de step-up", () => {
    expect(
      needsMfaStepUp({
        provider: "webauthn",
        mfaEnabled: true,
        mfaForced: true,
      }),
    ).toBe(false);
  });
  it("demo : jamais de step-up", () => {
    expect(
      needsMfaStepUp({ provider: "demo", mfaEnabled: true, mfaForced: true }),
    ).toBe(false);
  });
  // Le coeur du correctif : lien magique et SSO ne verifient aucun facteur.
  for (const provider of [
    "nodemailer",
    "google",
    "microsoft-entra-id",
    "apple",
    "dev-bypass",
  ]) {
    it(`${provider} + 2FA active : step-up exige`, () => {
      expect(
        needsMfaStepUp({ provider, mfaEnabled: true, mfaForced: false }),
      ).toBe(true);
    });
    it(`${provider} + 2FA imposee non configuree : step-up exige`, () => {
      expect(
        needsMfaStepUp({ provider, mfaEnabled: false, mfaForced: true }),
      ).toBe(true);
    });
    it(`${provider} sans 2FA ni obligation : rien`, () => {
      expect(
        needsMfaStepUp({ provider, mfaEnabled: false, mfaForced: false }),
      ).toBe(false);
    });
  }
  it("provider absent, 2FA active : step-up exige (prudence)", () => {
    expect(
      needsMfaStepUp({ provider: null, mfaEnabled: true, mfaForced: false }),
    ).toBe(true);
  });
});

describe("cheminExemptDeStepUp", () => {
  it("la page de step-up elle-meme est exempte", () => {
    expect(cheminExemptDeStepUp("/connexion/2fa")).toBe(true);
  });
  it("tout le tunnel connexion est exempt", () => {
    expect(cheminExemptDeStepUp("/connexion")).toBe(true);
    expect(cheminExemptDeStepUp("/connexion/oubli")).toBe(true);
    expect(cheminExemptDeStepUp("/auth/error")).toBe(true);
  });
  it("profil et apprendre ne sont PAS exempts", () => {
    expect(cheminExemptDeStepUp("/profil/securite")).toBe(false);
    expect(cheminExemptDeStepUp("/apprendre")).toBe(false);
    expect(cheminExemptDeStepUp("/admin")).toBe(false);
    expect(cheminExemptDeStepUp("/")).toBe(false);
  });
});

describe("doitExigerStepUp", () => {
  it("en attente, sans cookie, sur une page fermee : oui", () => {
    expect(
      doitExigerStepUp({
        mfaPending: true,
        cookieValide: false,
        pathname: "/apprendre",
      }),
    ).toBe(true);
  });
  it("en attente mais cookie valide : non", () => {
    expect(
      doitExigerStepUp({
        mfaPending: true,
        cookieValide: true,
        pathname: "/apprendre",
      }),
    ).toBe(false);
  });
  it("pas en attente : non", () => {
    expect(
      doitExigerStepUp({
        mfaPending: false,
        cookieValide: false,
        pathname: "/apprendre",
      }),
    ).toBe(false);
  });
  it("en attente sur la page de step-up : non (pas de boucle)", () => {
    expect(
      doitExigerStepUp({
        mfaPending: true,
        cookieValide: false,
        pathname: "/connexion/2fa",
      }),
    ).toBe(false);
  });
  it("chemin inconnu (en-tete absent) : non", () => {
    expect(
      doitExigerStepUp({ mfaPending: true, cookieValide: false, pathname: "" }),
    ).toBe(false);
  });
});

describe("nettoyerNext", () => {
  it("garde une destination interne", () => {
    expect(nettoyerNext("/apprendre/phishing")).toBe("/apprendre/phishing");
  });
  it("remplace une destination absente", () => {
    expect(nettoyerNext(null)).toBe("/post-login");
    expect(nettoyerNext(undefined)).toBe("/post-login");
  });
  it("refuse un lien externe", () => {
    expect(nettoyerNext("https://evil.example/")).toBe("/post-login");
    expect(nettoyerNext("//evil.example")).toBe("/post-login");
  });
  it("refuse de renvoyer dans le tunnel connexion", () => {
    expect(nettoyerNext("/connexion/2fa")).toBe("/post-login");
  });
});

describe("cookie mfa_fresh", () => {
  it("un cookie signe se verifie pour le bon utilisateur", () => {
    const token = signMfaFresh("u1");
    expect(verifyMfaFresh(token, "u1")).toBe(true);
  });
  it("ne vaut pas pour un autre utilisateur", () => {
    const token = signMfaFresh("u1");
    expect(verifyMfaFresh(token, "u2")).toBe(false);
  });
  it("refuse un cookie absent ou malforme", () => {
    expect(verifyMfaFresh(undefined, "u1")).toBe(false);
    expect(verifyMfaFresh("", "u1")).toBe(false);
    expect(verifyMfaFresh("nimportequoi", "u1")).toBe(false);
    expect(verifyMfaFresh("a.b.c", "u1")).toBe(false);
  });
  it("refuse un cookie expire", () => {
    const now = Date.now();
    const token = signMfaFresh("u1", now - MFA_FRESH_TTL_MS - 1000);
    expect(verifyMfaFresh(token, "u1", now)).toBe(false);
  });
  it("refuse une signature falsifiee", () => {
    const token = signMfaFresh("u1");
    const [payload] = token.split(".");
    const forge = `${payload}.${Buffer.from("faux").toString("base64url")}`;
    expect(verifyMfaFresh(forge, "u1")).toBe(false);
  });
  it("refuse une charge utile modifiee (meme longueur de MAC)", () => {
    const vrai = signMfaFresh("u1");
    const autre = signMfaFresh("u2");
    const forge = `${vrai.split(".")[0]}.${autre.split(".")[1]}`;
    expect(verifyMfaFresh(forge, "u1")).toBe(false);
  });
});

describe("marqueur d'enrolement confirme (mfa_enrol)", () => {
  it("se verifie pour le compte qui vient de confirmer", () => {
    expect(
      verifierEnrolementConfirme(signerEnrolementConfirme("u1"), "u1"),
    ).toBe(true);
  });
  it("ne vaut pas pour un autre compte", () => {
    expect(
      verifierEnrolementConfirme(signerEnrolementConfirme("u1"), "u2"),
    ).toBe(false);
  });
  it("ne vaut qu'un quart d'heure", () => {
    const now = Date.now();
    const marqueur = signerEnrolementConfirme(
      "u1",
      now - MFA_ENROL_TTL_MS - 1000,
    );
    expect(verifierEnrolementConfirme(marqueur, "u1", now)).toBe(false);
    expect(MFA_ENROL_TTL_MS).toBe(15 * 60 * 1000);
  });
  it("refuse un marqueur absent", () => {
    expect(verifierEnrolementConfirme(undefined, "u1")).toBe(false);
    expect(verifierEnrolementConfirme("", "u1")).toBe(false);
  });
  it("n'est pas une preuve de second facteur", () => {
    // Le marqueur dit « un code vient d'etre verifie », pas « l'acces est
    // ouvert » : seul ouvrirApresEnrolement fait le pas de l'un a l'autre.
    expect(verifyMfaFresh(signerEnrolementConfirme("u1"), "u1")).toBe(false);
  });
  it("une preuve de second facteur n'est pas un marqueur", () => {
    expect(verifierEnrolementConfirme(signMfaFresh("u1"), "u1")).toBe(false);
  });
});

describe("renvoiVersLeSecondFacteur", () => {
  it("renvoie une page vers l'ecran du second facteur, avec le retour", () => {
    expect(
      renvoiVersLeSecondFacteur({ pathname: "/apprendre", action: false }),
    ).toBe("/connexion/2fa?next=%2Fapprendre");
    expect(
      renvoiVersLeSecondFacteur({
        pathname: "/admin/utilisateurs",
        action: false,
      }),
    ).toBe("/connexion/2fa?next=%2Fadmin%2Futilisateurs");
  });
  it("donne la meme adresse que le garde du layout racine", () => {
    const pathname = "/profil/securite";
    expect(
      doitExigerStepUp({ mfaPending: true, cookieValide: false, pathname }),
    ).toBe(true);
    expect(renvoiVersLeSecondFacteur({ pathname, action: false })).toBe(
      `/connexion/2fa?next=${encodeURIComponent(pathname)}`,
    );
  });
  it("ne renvoie pas une route d'API : elle repond 401", () => {
    for (const pathname of ["/api", "/api/me/stats", "/api/admin/users"]) {
      expect(renvoiVersLeSecondFacteur({ pathname, action: false })).toBeNull();
    }
    // Un chemin qui commence seulement par les memes lettres est une page.
    expect(
      renvoiVersLeSecondFacteur({ pathname: "/apiculture", action: false }),
    ).toBe("/connexion/2fa?next=%2Fapiculture");
  });
  it("ne renvoie pas une action serveur : elle repond elle-meme", () => {
    expect(
      renvoiVersLeSecondFacteur({ pathname: "/apprendre", action: true }),
    ).toBeNull();
  });
  it("ne renvoie pas depuis le tunnel de connexion (pas de boucle)", () => {
    for (const pathname of [
      "/connexion",
      "/connexion/2fa",
      "/connexion/lien",
      "/auth/error",
    ]) {
      expect(renvoiVersLeSecondFacteur({ pathname, action: false })).toBeNull();
    }
  });
  it("ne renvoie pas a l'aveugle quand le chemin est inconnu", () => {
    expect(
      renvoiVersLeSecondFacteur({ pathname: "", action: false }),
    ).toBeNull();
    expect(
      renvoiVersLeSecondFacteur({
        pathname: "https://ailleurs.example/",
        action: false,
      }),
    ).toBeNull();
  });
});

describe("mfaFreshCookieDomain", () => {
  const avant = process.env.NEXT_PUBLIC_APP_URL;
  afterAll(() => {
    // Remet la variable d'env comme avant le bloc (evite d'influencer
    // d'autres fichiers de test executes dans le meme worker).
    if (avant === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = avant;
  });
  it("production : domaine partage entre sous-domaines", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://humanix-academie.fr";
    expect(mfaFreshCookieDomain()).toBe(".humanix-academie.fr");
  });
  it("www retire", () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://www.humanix-academie.fr";
    expect(mfaFreshCookieDomain()).toBe(".humanix-academie.fr");
  });
  it("localhost nu : host-only", () => {
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3108";
    expect(mfaFreshCookieDomain()).toBeUndefined();
  });
  it("sous-domaine .localhost : partage comme les cookies de session", () => {
    // Memes regles que lib/auth.ts getCookieDomain : hx.localhost est un
    // contexte securise, le cookie partage le domaine parent.
    process.env.NEXT_PUBLIC_APP_URL = "http://hx.localhost:3108";
    expect(mfaFreshCookieDomain()).toBe(".hx.localhost");
  });
  it("sans variable : host-only", () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    expect(mfaFreshCookieDomain()).toBeUndefined();
  });
});
