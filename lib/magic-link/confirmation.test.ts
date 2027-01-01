// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  CHEMIN_CALLBACK,
  CHEMIN_PAGE_CONFIRMATION,
  lireParametresLien,
  urlCallbackPourFormulaire,
  versPageDeConfirmation,
  versRetourApresConnexion,
} from "./confirmation";

const TOKEN =
  "0223c49cd0dc9bd904e99fd8518f1e39f752628aae1d037071c29f01f8c36c4a";

describe("versPageDeConfirmation", () => {
  it("remplace le chemin du callback par la page, sans toucher au reste", () => {
    const url = `https://humanix-academie.fr${CHEMIN_CALLBACK}?callbackUrl=${encodeURIComponent(
      "https://alsace-micro-services.humanix-academie.fr/post-login",
    )}&token=${TOKEN}&email=${encodeURIComponent("backup@example.org")}`;
    const page = new URL(versPageDeConfirmation(url));
    expect(page.origin).toBe("https://humanix-academie.fr");
    expect(page.pathname).toBe(CHEMIN_PAGE_CONFIRMATION);
    expect(page.searchParams.get("token")).toBe(TOKEN);
    expect(page.searchParams.get("email")).toBe("backup@example.org");
    expect(page.searchParams.get("callbackUrl")).toBe(
      "https://alsace-micro-services.humanix-academie.fr/post-login",
    );
  });

  it("garde l'origine du callback, sous-domaine compris", () => {
    const url = `https://acme.humanix-academie.fr${CHEMIN_CALLBACK}?token=${TOKEN}&email=a%40b.fr`;
    expect(versPageDeConfirmation(url)).toBe(
      `https://acme.humanix-academie.fr${CHEMIN_PAGE_CONFIRMATION}?token=${TOKEN}&email=a%40b.fr`,
    );
  });

  it("laisse intacte une URL qui n'est pas un callback nodemailer", () => {
    const autre = "https://humanix-academie.fr/api/auth/callback/google?code=x";
    expect(versPageDeConfirmation(autre)).toBe(autre);
    expect(versPageDeConfirmation("pas une url")).toBe("pas une url");
  });
});

describe("versRetourApresConnexion", () => {
  const lien = (retour: string | null) =>
    `https://humanix.example${CHEMIN_CALLBACK}?${
      retour === null ? "" : `callbackUrl=${encodeURIComponent(retour)}&`
    }token=${TOKEN}&email=${encodeURIComponent("personne@entreprise.example")}`;

  it.each([
    ["l'adresse de l'instance", "https://humanix.example/post-login"],
    ["l'origine seule de l'instance", "https://humanix.example"],
    [
      "le sous-domaine d'un espace",
      "https://essai-b.humanix.example/post-login",
    ],
    ["un autre domaine", "https://autre.example/post-login"],
    ["un autre chemin", "/apprendre"],
    ["deux barres", "//autre.example/post-login"],
  ])("%s : le lien revient par /post-login", (_nom, retour) => {
    const url = new URL(versRetourApresConnexion(lien(retour)));
    expect(url.searchParams.getAll("callbackUrl")).toEqual(["/post-login"]);
  });

  it("pose l'adresse de retour quand le lien n'en porte pas", () => {
    const url = new URL(versRetourApresConnexion(lien(null)));
    expect(url.searchParams.getAll("callbackUrl")).toEqual(["/post-login"]);
  });

  it("ne touche ni a l'origine, ni au chemin, ni au jeton, ni a l'adresse", () => {
    const url = new URL(
      versRetourApresConnexion(lien("https://essai-b.humanix.example/x")),
    );
    expect(url.origin).toBe("https://humanix.example");
    expect(url.pathname).toBe(CHEMIN_CALLBACK);
    expect(url.searchParams.get("token")).toBe(TOKEN);
    expect(url.searchParams.get("email")).toBe("personne@entreprise.example");
    expect([...url.searchParams.keys()].sort()).toEqual([
      "callbackUrl",
      "email",
      "token",
    ]);
  });

  it("laisse intacte une URL qui n'est pas un callback nodemailer", () => {
    const autre =
      "https://humanix.example/api/auth/callback/google?callbackUrl=%2Fx";
    expect(versRetourApresConnexion(autre)).toBe(autre);
    expect(versRetourApresConnexion("pas une url")).toBe("pas une url");
  });

  it("jusqu'au bouton de la page : le callback recoit /post-login", () => {
    const page = new URL(
      versPageDeConfirmation(
        versRetourApresConnexion(
          lien("https://essai-b.humanix.example/post-login"),
        ),
      ),
    );
    expect(page.origin).toBe("https://humanix.example");
    expect(page.pathname).toBe(CHEMIN_PAGE_CONFIRMATION);
    const lu = lireParametresLien(Object.fromEntries(page.searchParams));
    expect(lu).toEqual({
      token: TOKEN,
      email: "personne@entreprise.example",
      callbackUrl: "/post-login",
    });
    expect(urlCallbackPourFormulaire(lu!)).toBe(
      `${CHEMIN_CALLBACK}?callbackUrl=%2Fpost-login&token=${TOKEN}&email=personne%40entreprise.example`,
    );
  });
});

describe("lireParametresLien", () => {
  it("accepte un lien complet et conserve le callbackUrl", () => {
    expect(
      lireParametresLien({
        token: TOKEN,
        email: "backup@example.org",
        callbackUrl: "https://acme.humanix-academie.fr/post-login",
      }),
    ).toEqual({
      token: TOKEN,
      email: "backup@example.org",
      callbackUrl: "https://acme.humanix-academie.fr/post-login",
    });
  });

  it("accepte un lien sans callbackUrl", () => {
    expect(lireParametresLien({ token: TOKEN, email: "a@b.fr" })).toEqual({
      token: TOKEN,
      email: "a@b.fr",
      callbackUrl: null,
    });
  });

  it("refuse un lien sans jeton, sans email, ou malformé", () => {
    expect(lireParametresLien({ email: "a@b.fr" })).toBeNull();
    expect(lireParametresLien({ token: TOKEN })).toBeNull();
    expect(lireParametresLien({ token: "court", email: "a@b.fr" })).toBeNull();
    expect(
      lireParametresLien({ token: `${TOKEN}<script>`, email: "a@b.fr" }),
    ).toBeNull();
    expect(
      lireParametresLien({ token: TOKEN, email: "sans-arobase" }),
    ).toBeNull();
    expect(lireParametresLien({ token: TOKEN, email: "a b@c.fr" })).toBeNull();
    expect(
      lireParametresLien({ token: [TOKEN, TOKEN], email: "a@b.fr" }),
    ).toBeNull();
  });

  it("ignore un callbackUrl démesuré plutôt que de refuser le lien", () => {
    const lu = lireParametresLien({
      token: TOKEN,
      email: "a@b.fr",
      callbackUrl: `https://x.fr/${"a".repeat(3000)}`,
    });
    expect(lu?.callbackUrl).toBeNull();
    expect(lu?.token).toBe(TOKEN);
  });
});

describe("urlCallbackPourFormulaire", () => {
  it("vise le callback du même hôte avec les paramètres dans la query", () => {
    const cible = urlCallbackPourFormulaire({
      token: TOKEN,
      email: "backup+syn@example.org",
      callbackUrl: "https://acme.humanix-academie.fr/post-login",
    });
    expect(cible.startsWith(`${CHEMIN_CALLBACK}?`)).toBe(true);
    const q = new URLSearchParams(cible.slice(cible.indexOf("?") + 1));
    expect(q.get("token")).toBe(TOKEN);
    expect(q.get("email")).toBe("backup+syn@example.org");
    expect(q.get("callbackUrl")).toBe(
      "https://acme.humanix-academie.fr/post-login",
    );
  });

  it("omet callbackUrl quand il est absent", () => {
    const cible = urlCallbackPourFormulaire({
      token: TOKEN,
      email: "a@b.fr",
      callbackUrl: null,
    });
    expect(cible).toBe(`${CHEMIN_CALLBACK}?token=${TOKEN}&email=a%40b.fr`);
  });

  it("aller-retour : la page reconstruit exactement le callback d'origine", () => {
    const origine = `https://humanix-academie.fr${CHEMIN_CALLBACK}?callbackUrl=${encodeURIComponent(
      "https://humanix-academie.fr/post-login",
    )}&token=${TOKEN}&email=${encodeURIComponent("nicolas@example.org")}`;
    const page = new URL(versPageDeConfirmation(origine));
    const lu = lireParametresLien(Object.fromEntries(page.searchParams));
    expect(lu).not.toBeNull();
    const retour = new URL(urlCallbackPourFormulaire(lu!), page.origin);
    const attendu = new URL(origine);
    expect(retour.pathname).toBe(attendu.pathname);
    expect(Object.fromEntries(retour.searchParams)).toEqual(
      Object.fromEntries(attendu.searchParams),
    );
  });
});
