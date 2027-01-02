// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Une session « en attente » de second facteur n'ouvre rien : ni page, ni
// route d'API, ni action serveur. La regle se tient a la lecture de la
// session (`auth()` de lib/auth.ts), et ce fichier la garde de trois facons :
//  - la fonction pure, cas par cas ;
//  - la forme de lib/auth.ts : `auth` est bien le lecteur garde ;
//  - la liste fermee des fichiers qui lisent la session brute.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { signMfaFresh } from "./step-up";
import { garderSession, sessionOuverte } from "./session-gardee";

const SECRET = "secret-de-test-au-moins-seize-caracteres";
let secretAvant: string | undefined;

beforeAll(() => {
  secretAvant = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = SECRET;
});

afterAll(() => {
  if (secretAvant === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = secretAvant;
});

const enAttente = { user: { id: "u1", mfaPending: true } };
const ordinaire = { user: { id: "u1", mfaPending: false } };

describe("sessionOuverte", () => {
  it("une session absente n'ouvre rien", () => {
    expect(sessionOuverte(null, undefined)).toBe(false);
    expect(sessionOuverte(undefined, signMfaFresh("u1"))).toBe(false);
    expect(sessionOuverte({ user: null }, signMfaFresh("u1"))).toBe(false);
  });

  it("une session sans rien a prouver est ouverte, preuve ou non", () => {
    expect(sessionOuverte(ordinaire, undefined)).toBe(true);
    expect(sessionOuverte({ user: { id: "u1" } }, undefined)).toBe(true);
  });

  it("une session en attente sans preuve est fermee", () => {
    expect(sessionOuverte(enAttente, undefined)).toBe(false);
    expect(sessionOuverte(enAttente, null)).toBe(false);
    expect(sessionOuverte(enAttente, "")).toBe(false);
    expect(sessionOuverte(enAttente, "nimporte.quoi")).toBe(false);
  });

  it("une session en attente avec sa preuve est ouverte", () => {
    expect(sessionOuverte(enAttente, signMfaFresh("u1"))).toBe(true);
  });

  it("la preuve d'un autre compte ne compte pas", () => {
    expect(sessionOuverte(enAttente, signMfaFresh("u2"))).toBe(false);
  });

  it("une preuve expiree ne compte pas", () => {
    const maintenant = Date.now();
    const vieille = signMfaFresh("u1", maintenant - 13 * 60 * 60 * 1000);
    expect(sessionOuverte(enAttente, vieille, maintenant)).toBe(false);
  });

  it("une session en attente sans identifiant est fermee", () => {
    expect(
      sessionOuverte({ user: { mfaPending: true } }, signMfaFresh("u1")),
    ).toBe(false);
  });
});

describe("garderSession", () => {
  it("rend null sans session, sans lire la preuve", async () => {
    const lirePreuve = vi.fn(async () => signMfaFresh("u1"));
    const auth = garderSession(async () => null, lirePreuve);
    expect(await auth()).toBeNull();
    expect(lirePreuve).not.toHaveBeenCalled();
  });

  it("rend la session ordinaire telle quelle, sans lire la preuve", async () => {
    const lirePreuve = vi.fn(async () => undefined);
    const auth = garderSession(async () => ordinaire, lirePreuve);
    expect(await auth()).toBe(ordinaire);
    expect(lirePreuve).not.toHaveBeenCalled();
  });

  it("rend null pour une session en attente sans preuve", async () => {
    const auth = garderSession(
      async () => enAttente,
      async () => undefined,
    );
    expect(await auth()).toBeNull();
  });

  it("rend la session en attente une fois le second facteur prouve", async () => {
    const auth = garderSession(
      async () => enAttente,
      async () => signMfaFresh("u1"),
    );
    expect(await auth()).toBe(enAttente);
  });

  it("rend null quand la preuve est celle d'un autre compte", async () => {
    const auth = garderSession(
      async () => enAttente,
      async () => signMfaFresh("u2"),
    );
    expect(await auth()).toBeNull();
  });

  describe("crochet de la session fermee", () => {
    it("est appele pour une session en attente sans preuve, puis null", async () => {
      const crochet = vi.fn(async () => undefined);
      const auth = garderSession(
        async () => enAttente,
        async () => undefined,
        crochet,
      );
      expect(await auth()).toBeNull();
      expect(crochet).toHaveBeenCalledTimes(1);
    });

    it("peut lever (redirection) : rien n'est alors rendu", async () => {
      const renvoi = new Error("NEXT_REDIRECT");
      const auth = garderSession(
        async () => enAttente,
        async () => "preuve.fausse",
        async () => {
          throw renvoi;
        },
      );
      await expect(auth()).rejects.toBe(renvoi);
    });

    it("n'est pas appele sans session", async () => {
      const crochet = vi.fn(async () => undefined);
      const auth = garderSession(
        async () => null,
        async () => undefined,
        crochet,
      );
      expect(await auth()).toBeNull();
      expect(crochet).not.toHaveBeenCalled();
    });

    it("n'est pas appele pour une session ordinaire", async () => {
      const crochet = vi.fn(async () => undefined);
      const auth = garderSession(
        async () => ordinaire,
        async () => undefined,
        crochet,
      );
      expect(await auth()).toBe(ordinaire);
      expect(crochet).not.toHaveBeenCalled();
    });

    it("n'est pas appele une fois le second facteur prouve", async () => {
      const crochet = vi.fn(async () => undefined);
      const auth = garderSession(
        async () => enAttente,
        async () => signMfaFresh("u1"),
        crochet,
      );
      expect(await auth()).toBe(enAttente);
      expect(crochet).not.toHaveBeenCalled();
    });
  });
});

// ---------------------------------------------------------------------------
// Forme de lib/auth.ts et liste fermee des lecteurs de la session brute.
// lib/auth.ts ne se charge pas sous vitest (next-auth) : on lit sa source.
// ---------------------------------------------------------------------------

const RACINE = process.cwd();
const DOSSIERS = ["app", "components", "lib", "scripts"];

function fichiers(dossier: string): string[] {
  const trouves: string[] = [];
  for (const nom of readdirSync(dossier)) {
    if (nom === "node_modules" || nom.startsWith(".")) continue;
    const chemin = join(dossier, nom);
    if (statSync(chemin).isDirectory()) trouves.push(...fichiers(chemin));
    else if (/\.(ts|tsx)$/.test(nom)) trouves.push(chemin);
  }
  return trouves;
}

/**
 * Les seuls fichiers qui lisent la session brute, et pourquoi. Tout le reste
 * lit `auth()`. Ajouter un fichier ici, c'est ouvrir quelque chose a une
 * session qui n'a pas prouve son second facteur : a justifier dans la PR.
 */
const LECTEURS_AUTORISES = [
  // Definit la fonction.
  "lib/auth.ts",
  // Renvoie les sessions en attente vers /connexion/2fa.
  "app/layout.tsx",
  // La page du second facteur et ses actions.
  "app/connexion/2fa/page.tsx",
  "app/connexion/2fa/actions.ts",
  // L'enrolement impose : startMfaEnrollment et confirmMfaEnrollment, qui
  // refusent un compte dont le second facteur est deja actif.
  "app/profil/securite/actions.ts",
];

describe("lecture de la session dans le produit", () => {
  const sourceAuth = readFileSync(join(RACINE, "lib/auth.ts"), "utf-8");

  it("`auth` de lib/auth.ts est le lecteur garde", () => {
    expect(sourceAuth).toMatch(
      /export const auth = garderSession\(\s*sessionAvantSecondFacteur,/,
    );
    // Le lecteur brut d'Auth.js ne sort pas du module sous le nom `auth`.
    expect(sourceAuth).toMatch(
      /export const \{ handlers, signIn, signOut \} = nextAuth;/,
    );
    expect(sourceAuth).not.toMatch(
      /export const \{[^}]*\bauth\b[^}]*\} = (nextAuth|NextAuth)/,
    );
  });

  it("une page demandee par une session en attente est renvoyee au second facteur", () => {
    // Le crochet de `auth` renvoie avec la meme regle que le layout racine,
    // lue sur le chemin pose par proxy.ts et sur l'en-tete des actions.
    expect(sourceAuth).toMatch(
      /renvoiVersLeSecondFacteur\(\{\s*pathname: entetes\.get\("x-pathname"\) \?\? "",\s*action: entetes\.has\("next-action"\),\s*\}\)/,
    );
    expect(sourceAuth).toMatch(/if \(cible\) redirect\(cible\);/);
  });

  it("la deconnexion efface les preuves posees dans le navigateur", () => {
    expect(sourceAuth).toMatch(
      /events: \{[\s\S]*?async signOut\(\) \{\s*await effacerPreuvesDeSession\(\);\s*\}/,
    );
  });

  it("seuls les fichiers du tunnel du second facteur lisent la session brute", () => {
    const lecteurs = DOSSIERS.flatMap((d) => fichiers(join(RACINE, d)))
      .filter((f) => !/\.test\.(ts|tsx)$/.test(f))
      .filter((f) =>
        readFileSync(f, "utf-8").includes("sessionAvantSecondFacteur"),
      )
      .map((f) => relative(RACINE, f).split("\\").join("/"))
      .sort();
    expect(lecteurs).toEqual([...LECTEURS_AUTORISES].sort());
  });

  it("personne ne lit la session en contournant lib/auth.ts", () => {
    // Un import direct de next-auth pour lire la session, ou un decodage du
    // jeton a la main, passerait a cote de la garde.
    const suspects = DOSSIERS.flatMap((d) => fichiers(join(RACINE, d)))
      .filter((f) => !/\.test\.(ts|tsx)$/.test(f))
      .filter(
        (f) => relative(RACINE, f).split("\\").join("/") !== "lib/auth.ts",
      )
      .filter((f) => {
        const source = readFileSync(f, "utf-8");
        return (
          /from "next-auth\/jwt"/.test(source) ||
          /\bgetToken\(/.test(source) ||
          /\bgetServerSession\(/.test(source) ||
          /import NextAuth\b/.test(source)
        );
      })
      .map((f) => relative(RACINE, f).split("\\").join("/"));
    expect(suspects).toEqual([]);
  });
});
