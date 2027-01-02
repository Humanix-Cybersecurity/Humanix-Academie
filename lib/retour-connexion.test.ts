// SPDX-License-Identifier: AGPL-3.0-or-later
// Ou arrive-t-on apres une connexion faite sur le sous-domaine d'un espace ?
//
// Ces tests rejouent l'echange avec la vraie bibliotheque, comme elle est
// installee : ce qu'elle rend pour une adresse de retour, puis ce que la page
// de connexion en fait. Ils lisent ensuite dans les sources que chaque
// connexion confie un chemin, et que la configuration n'elargit pas la regle
// de la bibliotheque.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Auth } from "@auth/core";
import Credentials from "@auth/core/providers/credentials";
import { describe, expect, it } from "vitest";
import {
  CHEMIN_APRES_CONNEXION,
  cheminSurCetHote,
  surCetHote,
} from "@/lib/retour-connexion";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lire = (fichier: string) =>
  readFileSync(path.join(RACINE, fichier), "utf8");

// L'origine de l'instance, celle que la bibliotheque tient de AUTH_URL, et
// la page de connexion du sous-domaine d'un espace.
const INSTANCE = "https://humanix.example";
const ESPACE = "https://essai-b.humanix.example";
const PAGE_DE_L_ESPACE = `${ESPACE}/connexion`;

/**
 * Joue une connexion reussie contre Auth.js avec une adresse de retour, et
 * rend l'adresse que `signIn({ redirect: false })` recoit dans le navigateur.
 */
async function adresseRendue(adresseDeRetour: string): Promise<string> {
  const config = {
    basePath: "/api/auth",
    secret: "secret-de-test-sans-valeur-0123456789abcdef",
    trustHost: true,
    logger: { error() {}, warn() {}, debug() {} },
    providers: [
      Credentials({
        id: "password",
        credentials: {},
        authorize: async () => ({
          id: "compte-d-essai",
          email: "personne@entreprise.example",
        }),
      }),
    ],
  };
  const csrf = await Auth(new Request(`${INSTANCE}/api/auth/csrf`), config);
  const { csrfToken } = (await csrf.json()) as { csrfToken: string };
  const cookie = csrf.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  const reponse = await Auth(
    new Request(`${INSTANCE}/api/auth/callback/password`, {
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
        callbackUrl: adresseDeRetour,
      }),
    }),
    config,
  );
  const { url } = (await reponse.json()) as { url: string };
  return url;
}

/** L'origine ou mene un chemin suivi depuis la page de connexion de l'espace. */
const origineSuivie = (chemin: string) =>
  new URL(chemin, PAGE_DE_L_ESPACE).origin;

describe("l'adresse que rend la bibliotheque", { timeout: 30_000 }, () => {
  // [adresse de retour confiee, adresse rendue, chemin suivi par la page]
  const RETOURS: [string, string, string, string][] = [
    ["un chemin", "/post-login", `${INSTANCE}/post-login`, "/post-login"],
    [
      "l'adresse de l'instance",
      `${INSTANCE}/post-login`,
      `${INSTANCE}/post-login`,
      "/post-login",
    ],
    [
      "un chemin et ses parametres",
      "/post-login?next=%2Fadmin%2Fusers",
      `${INSTANCE}/post-login?next=%2Fadmin%2Fusers`,
      "/post-login?next=%2Fadmin%2Fusers",
    ],
    [
      "le sous-domaine d'un espace",
      `${ESPACE}/post-login`,
      INSTANCE,
      "/post-login",
    ],
    [
      "un autre domaine",
      "https://autre.example/post-login",
      INSTANCE,
      "/post-login",
    ],
    [
      "un domaine qui finit pareil",
      "https://fauxhumanix.example/post-login",
      INSTANCE,
      "/post-login",
    ],
    [
      "un domaine qui commence pareil",
      "https://humanix.example.autre.example/post-login",
      INSTANCE,
      "/post-login",
    ],
    [
      "un autre schema",
      "http://humanix.example/post-login",
      INSTANCE,
      "/post-login",
    ],
    [
      "un autre port",
      "https://humanix.example:8443/post-login",
      INSTANCE,
      "/post-login",
    ],
    ["un schema de script", "javascript:alert(1)", INSTANCE, "/post-login"],
    [
      "deux barres",
      "//autre.example/post-login",
      `${INSTANCE}//autre.example/post-login`,
      "/post-login",
    ],
    [
      "une barre puis une barre inverse",
      "/\\autre.example/post-login",
      `${INSTANCE}/\\autre.example/post-login`,
      "/post-login",
    ],
  ];

  it.each(RETOURS)(
    "%s : une adresse de l'instance, et la page reste sur son hote",
    async (_nom, confiee, rendue, suivi) => {
      const adresse = await adresseRendue(confiee);
      // La regle de la bibliotheque : jamais une autre origine que la sienne.
      expect(new URL(adresse).origin).toBe(INSTANCE);
      expect(adresse).toBe(rendue);
      // Ce que la page en garde : un chemin, suivi la ou elle se trouve.
      const chemin = cheminSurCetHote(adresse);
      expect(chemin).toBe(suivi);
      expect(origineSuivie(chemin)).toBe(ESPACE);
    },
  );

  it("le chemin confie par les connexions revient tel quel", async () => {
    const adresse = await adresseRendue(CHEMIN_APRES_CONNEXION);
    expect(adresse).toBe(`${INSTANCE}${CHEMIN_APRES_CONNEXION}`);
    expect(cheminSurCetHote(adresse)).toBe(CHEMIN_APRES_CONNEXION);
  });

  it("l'adresse d'un sous-domaine perd son chemin : elle ne se confie pas", async () => {
    // Ce test ne protege rien : il montre pourquoi les connexions confient un
    // chemin. Si la bibliotheque change un jour cette regle, il le dira.
    expect(await adresseRendue(`${ESPACE}/post-login`)).toBe(INSTANCE);
  });
});

describe("cheminSurCetHote", () => {
  it("rend la page d'orientation par defaut", () => {
    expect(CHEMIN_APRES_CONNEXION).toBe("/post-login");
  });

  it.each([
    [`${INSTANCE}/post-login`, "/post-login"],
    [`${ESPACE}/post-login`, "/post-login"],
    ["/post-login", "/post-login"],
    ["/post-login?next=%2Fadmin#etape", "/post-login?next=%2Fadmin#etape"],
    [`${INSTANCE}/admin/users?page=2`, "/admin/users?page=2"],
    ["https://autre.example/chemin?x=1#y", "/chemin?x=1#y"],
    ["//autre.example/chemin", "/chemin"],
    ["\\\\autre.example\\chemin", "/chemin"],
    ["/%2F%2Fautre.example", "/%2F%2Fautre.example"],
  ])("%s : le chemin seul, %s", (adresse, chemin) => {
    expect(cheminSurCetHote(adresse)).toBe(chemin);
    expect(origineSuivie(chemin)).toBe(ESPACE);
  });

  it.each([
    ["l'origine seule", INSTANCE],
    ["l'origine et sa barre", `${INSTANCE}/`],
    ["l'accueil et des parametres", `${INSTANCE}/?error=Configuration`],
    ["un chemin a deux barres", `${INSTANCE}//autre.example/chemin`],
    ["une barre inverse dans l'adresse", `${INSTANCE}/\\autre.example`],
    ["une barre puis une barre inverse", "/\\autre.example"],
    ["une tabulation entre deux barres", "/\t/autre.example"],
    ["un schema de script", "javascript:alert(1)"],
    ["un schema de donnees", "data:text/html,<p>x</p>"],
    ["un schema de courrier", "mailto:personne@entreprise.example"],
    ["un autre schema avec un chemin", "ftp://autre.example/chemin"],
    ["une adresse illisible", "http://["],
    ["une adresse vide", ""],
  ])("%s : la page d'orientation", (_nom, adresse) => {
    expect(cheminSurCetHote(adresse)).toBe(CHEMIN_APRES_CONNEXION);
  });

  it("ne rend jamais que le chemin d'une page de l'hote courant", () => {
    const ADRESSES = [
      INSTANCE,
      `${INSTANCE}//autre.example`,
      `${INSTANCE}///autre.example`,
      `${INSTANCE}/\\/autre.example`,
      `${INSTANCE}/.//autre.example`,
      `${INSTANCE}/../../autre.example`,
      "https://autre.example",
      "https://autre.example//encore.example",
      "https://personne:secret@autre.example/chemin",
      "//autre.example",
      "///autre.example",
      "/\\/autre.example",
      "\\/autre.example",
      "/\n/autre.example/chemin",
      " //autre.example/chemin",
      "https:autre.example/chemin",
      "https:/autre.example/chemin",
      "javascript://autre.example/%0Aalert(1)",
      "blob:https://autre.example/identifiant",
      "about:blank",
    ];
    for (const adresse of ADRESSES) {
      const chemin = cheminSurCetHote(adresse);
      expect(chemin, adresse).toMatch(/^\/[^/\\]/);
      expect(chemin, adresse).not.toContain("\\");
      expect(origineSuivie(chemin), adresse).toBe(ESPACE);
    }
  });
});

describe("surCetHote", () => {
  it("reduit l'adresse d'une connexion reussie a son chemin", () => {
    const reponse = {
      error: undefined,
      code: undefined,
      status: 200,
      ok: true,
      url: `${INSTANCE}/post-login`,
    };
    expect(surCetHote(reponse)).toEqual({ ...reponse, url: "/post-login" });
    // La reponse d'origine n'est pas modifiee.
    expect(reponse.url).toBe(`${INSTANCE}/post-login`);
  });

  it("rend telle quelle une reponse sans adresse", () => {
    const echec = {
      error: "CredentialsSignin",
      code: "MfaRequired",
      status: 200,
      ok: true,
      url: null,
    };
    expect(surCetHote(echec)).toBe(echec);
    expect(surCetHote(undefined)).toBeUndefined();
  });
});

// --- La regle, lue dans les sources -----------------------------------------

function sansCommentaires(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((ligne) => ligne.replace(/^\s*\/\/.*$/, ""))
    .join("\n");
}

function sources(dossier: string): string[] {
  const trouves: string[] = [];
  for (const entree of readdirSync(path.join(RACINE, dossier), {
    withFileTypes: true,
  })) {
    const relatif = `${dossier}/${entree.name}`;
    if (entree.isDirectory()) trouves.push(...sources(relatif));
    else if (/\.tsx?$/.test(entree.name) && !/\.test\.tsx?$/.test(entree.name))
      trouves.push(relatif);
  }
  return trouves;
}

/** Les arguments de chaque appel `signIn(...)` d'une source. */
function appelsDeConnexion(source: string): string[] {
  const code = sansCommentaires(source);
  const appels: string[] = [];
  const motif = /(?<![.\w])signIn\(/g;
  for (let m = motif.exec(code); m; m = motif.exec(code)) {
    // Une declaration de fonction n'est pas un appel.
    if (/(async|function)\s+$/.test(code.slice(0, m.index))) continue;
    let profondeur = 1;
    let i = m.index + m[0].length;
    for (; i < code.length && profondeur > 0; i++) {
      if (code[i] === "(") profondeur++;
      else if (code[i] === ")") profondeur--;
    }
    appels.push(code.slice(m.index + m[0].length, i - 1));
  }
  return appels;
}

/** L'adresse de retour confiee par un appel, telle qu'elle est ecrite. */
function retourConfie(appel: string): string | null {
  const m = /\b(?:callbackUrl|redirectTo)\s*:\s*([^,}\n]+)/.exec(appel);
  return m ? m[1].trim() : null;
}

/** Vrai si la valeur ecrite est un chemin : un litteral, ou une constante. */
function estUnChemin(valeur: string, source: string): boolean {
  const LITTERAL = /^"\/[^/\\"][^"]*"$/;
  if (LITTERAL.test(valeur)) return true;
  if (valeur === "CHEMIN_APRES_CONNEXION") {
    return /import \{[^}]*\bCHEMIN_APRES_CONNEXION\b[^}]*\} from "@\/lib\/retour-connexion";/.test(
      source,
    );
  }
  if (!/^[A-Z][A-Z0-9_]*$/.test(valeur)) return false;
  const definition = new RegExp(`\\bconst ${valeur} = ([^;\\n]+);`).exec(
    source,
  );
  return definition !== null && LITTERAL.test(definition[1].trim());
}

describe("la regle, lue dans les sources", { timeout: 30_000 }, () => {
  const PAGE = "app/connexion/page.tsx";

  it("la page de connexion confie un chemin a chaque connexion", () => {
    const source = lire(PAGE);
    const appels = appelsDeConnexion(source);
    const fournisseurs = appels.map((a) => /^\s*"([^"]+)"/.exec(a)?.[1]);
    expect(fournisseurs).toEqual(
      expect.arrayContaining([
        "password",
        "webauthn",
        "nodemailer",
        "microsoft-entra-id",
        "google",
      ]),
    );
    for (const appel of appels) {
      expect(retourConfie(appel), appel).toBe("CHEMIN_APRES_CONNEXION");
    }
    expect(sansCommentaires(source)).not.toContain("window.location.origin");
  });

  it.each(["password", "webauthn"])(
    "la page ne suit que le chemin de l'adresse rendue (%s)",
    (fournisseur) => {
      const code = sansCommentaires(lire(PAGE));
      expect(code).toMatch(
        new RegExp(
          `const res = surCetHote\\(\\s*await signIn\\("${fournisseur}", \\{`,
        ),
      );
      expect(code).not.toMatch(
        new RegExp(`=\\s*await signIn\\("${fournisseur}"`),
      );
    },
  );

  it("toute connexion lancee par l'application confie un chemin", () => {
    const fautes: string[] = [];
    const vus = new Set<string>();
    for (const fichier of ["app", "components"].flatMap(sources)) {
      const source = lire(fichier);
      if (!source.includes("signIn(")) continue;
      for (const appel of appelsDeConnexion(source)) {
        const valeur = retourConfie(appel);
        if (valeur === null) continue;
        vus.add(fichier);
        if (!estUnChemin(valeur, source)) fautes.push(`${fichier} : ${valeur}`);
      }
    }
    expect(fautes).toEqual([]);
    // Les connexions connues sont bien lues par ce controle.
    expect([...vus]).toEqual(
      expect.arrayContaining([
        PAGE,
        "app/inscription/actions.ts",
        "app/signup/actions.ts",
        "app/api/payments/webhook/route.ts",
      ]),
    );
  });

  it("la configuration n'elargit pas les adresses de retour acceptees", () => {
    const source = sansCommentaires(lire("lib/auth.ts"));
    const debut = source.indexOf("\n  callbacks: {\n");
    expect(debut).toBeGreaterThan(-1);
    const bloc = source.slice(debut, source.indexOf("\n  },\n", debut));
    const noms = [...bloc.matchAll(/^ {4}(?:async )?(\w+)\s*[(:]/gm)].map(
      (m) => m[1],
    );
    expect(noms).toEqual(expect.arrayContaining(["signIn", "jwt", "session"]));
    expect(noms).not.toContain("redirect");
  });

  it("le lien de connexion revient par la page d'orientation", () => {
    const source = sansCommentaires(lire("lib/auth.ts"));
    const envoi = source.slice(source.indexOf("sendVerificationRequest"));
    // Deux ecritures de l'adresse du lien, dans cet ordre, et rien d'autre.
    expect(envoi.match(/\bfinalUrl = [^;]+;/g)).toEqual([
      "finalUrl = versRetourApresConnexion(url);",
      "finalUrl = versPageDeConfirmation(finalUrl);",
    ]);
    expect(envoi).toContain("html: magicLinkEmailHTML(finalUrl),");
    expect(source).not.toContain('searchParams.set("callbackUrl"');
  });
});
