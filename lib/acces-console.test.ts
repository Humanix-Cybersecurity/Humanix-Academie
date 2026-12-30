// SPDX-License-Identifier: AGPL-3.0-or-later
// Chaque page des deux consoles contrôle son accès elle-même.
//
// Un gabarit ne garde pas ses pages : Next ne le rejoue pas à chaque
// navigation, et sa documentation demande de contrôler l'accès au plus près
// de la lecture. La garde vit donc dans lib/acces-console.ts, et chaque
// page de /admin et de /superadmin l'appelle en première instruction.
//
// Trois parties :
//   1. les deux gardes, cas par cas ;
//   2. la règle, lue dans les sources : toute page des deux arbres commence
//      par sa garde ;
//   3. aucun gabarit ne décide seul d'un accès.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  acces: vi.fn(),
  cles: vi.fn(),
  preuve: vi.fn(),
  verifier: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantAccess: mocks.acces,
}));
vi.mock("@/lib/db", () => ({
  db: { webAuthnCredential: { count: mocks.cles } },
}));
vi.mock("@/lib/webauthn", () => ({
  WEBAUTHN_FRESH_COOKIE: "wac_fresh",
  verifyFreshAuth: mocks.verifier,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nom: string) => {
      const valeur = nom === "wac_fresh" ? mocks.preuve() : undefined;
      return valeur === undefined ? undefined : { value: valeur };
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (cible: string) => {
    throw new Error(`REDIRECTION ${cible}`);
  },
}));

import { exigerAdministration, exigerSuperAdmin } from "@/lib/acces-console";

function session(role: string | undefined, id: string | undefined = "u1") {
  return { user: { id, role, tenantId: "t-origine" }, expires: "" };
}

function acces(
  status: "home" | "cross" | "mismatch" | "downgraded",
  role: string | null,
  redirectTo: string | null = null,
) {
  return {
    userId: "u1",
    homeTenantId: "t-origine",
    homeRole: "ADMIN",
    tenantId: status === "home" ? "t-origine" : "t-autre",
    role,
    status,
    redirectTo,
  };
}

beforeEach(() => {
  for (const m of Object.values(mocks)) m.mockReset();
});

describe("exigerAdministration", () => {
  it("renvoie vers la connexion sans session", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(exigerAdministration()).rejects.toThrow(
      "REDIRECTION /connexion",
    );
    expect(mocks.acces).not.toHaveBeenCalled();
  });

  it.each(["LEARNER", undefined])(
    "renvoie vers l'apprentissage avec le rôle %s",
    async (role) => {
      mocks.auth.mockResolvedValue(session(role));
      await expect(exigerAdministration()).rejects.toThrow(
        "REDIRECTION /apprendre",
      );
      expect(mocks.acces).not.toHaveBeenCalled();
    },
  );

  it.each(["MANAGER", "RSSI", "ADMIN", "SUPERADMIN"])(
    "ouvre l'espace d'origine au rôle %s",
    async (role) => {
      mocks.auth.mockResolvedValue(session(role));
      mocks.acces.mockResolvedValue(acces("home", role));
      const resultat = await exigerAdministration();
      expect(resultat.role).toBe(role);
      expect(resultat.tenantId).toBe("t-origine");
      expect(resultat.horsEspaceOrigine).toBe(false);
    },
  );

  it("renvoie vers la connexion quand l'espace ne se résout pas", async () => {
    mocks.auth.mockResolvedValue(session("ADMIN"));
    mocks.acces.mockResolvedValue(null);
    await expect(exigerAdministration()).rejects.toThrow(
      "REDIRECTION /connexion",
    );
  });

  it("renvoie vers l'espace d'origine depuis un espace sans accès", async () => {
    mocks.auth.mockResolvedValue(session("ADMIN"));
    mocks.acces.mockResolvedValue(
      acces("mismatch", null, "https://origine.humanix.example/admin"),
    );
    await expect(exigerAdministration()).rejects.toThrow(
      "REDIRECTION https://origine.humanix.example/admin",
    );
  });

  it("renvoie vers l'apprentissage un espace sans accès ni adresse de retour", async () => {
    mocks.auth.mockResolvedValue(session("ADMIN"));
    mocks.acces.mockResolvedValue(acces("mismatch", null));
    await expect(exigerAdministration()).rejects.toThrow(
      "REDIRECTION /apprendre",
    );
  });

  it("refuse un accès externe de rang inférieur au rôle d'origine", async () => {
    mocks.auth.mockResolvedValue(session("ADMIN"));
    mocks.acces.mockResolvedValue(acces("downgraded", "MANAGER"));
    await expect(exigerAdministration()).rejects.toThrow(
      "REDIRECTION /apprendre",
    );
  });

  it.each(["LEARNER", null])(
    "refuse un autre espace où le rôle effectif est %s",
    async (role) => {
      mocks.auth.mockResolvedValue(session("ADMIN"));
      mocks.acces.mockResolvedValue(acces("cross", role));
      await expect(exigerAdministration()).rejects.toThrow(
        "REDIRECTION /apprendre",
      );
    },
  );

  it("ouvre un autre espace où le rôle effectif administre", async () => {
    mocks.auth.mockResolvedValue(session("ADMIN"));
    mocks.acces.mockResolvedValue(acces("cross", "ADMIN"));
    const resultat = await exigerAdministration();
    expect(resultat.tenantId).toBe("t-autre");
    expect(resultat.horsEspaceOrigine).toBe(true);
  });
});

describe("exigerSuperAdmin", () => {
  const VERS_LA_CLE = "REDIRECTION /connexion?step-up=1&next=/superadmin";

  it("renvoie vers la connexion sans session", async () => {
    mocks.auth.mockResolvedValue(null);
    await expect(exigerSuperAdmin()).rejects.toThrow(VERS_LA_CLE);
    expect(mocks.cles).not.toHaveBeenCalled();
  });

  it.each(["ADMIN", "MANAGER", "RSSI"])(
    "renvoie le rôle %s vers sa console",
    async (role) => {
      mocks.auth.mockResolvedValue(session(role));
      await expect(exigerSuperAdmin()).rejects.toThrow("REDIRECTION /admin");
      expect(mocks.cles).not.toHaveBeenCalled();
    },
  );

  it.each(["LEARNER", undefined])(
    "renvoie le rôle %s vers l'apprentissage",
    async (role) => {
      mocks.auth.mockResolvedValue(session(role));
      await expect(exigerSuperAdmin()).rejects.toThrow(
        "REDIRECTION /apprendre",
      );
      expect(mocks.cles).not.toHaveBeenCalled();
    },
  );

  it("refuse une session sans identifiant, avant toute lecture", async () => {
    mocks.auth.mockResolvedValue({
      user: { role: "SUPERADMIN", tenantId: "t-origine" },
      expires: "",
    });
    await expect(exigerSuperAdmin()).rejects.toThrow(VERS_LA_CLE);
    expect(mocks.cles).not.toHaveBeenCalled();
  });

  it("envoie enregistrer une clé quand il n'y en a aucune", async () => {
    mocks.auth.mockResolvedValue(session("SUPERADMIN"));
    mocks.cles.mockResolvedValue(0);
    await expect(exigerSuperAdmin()).rejects.toThrow(
      "REDIRECTION /profil/securite?force-webauthn=1",
    );
  });

  it("demande la clé quand la preuve manque", async () => {
    mocks.auth.mockResolvedValue(session("SUPERADMIN"));
    mocks.cles.mockResolvedValue(1);
    mocks.preuve.mockReturnValue(undefined);
    await expect(exigerSuperAdmin()).rejects.toThrow(VERS_LA_CLE);
    expect(mocks.verifier).not.toHaveBeenCalled();
  });

  it("demande la clé quand la preuve est refusée", async () => {
    mocks.auth.mockResolvedValue(session("SUPERADMIN"));
    mocks.cles.mockResolvedValue(1);
    mocks.preuve.mockReturnValue("preuve");
    mocks.verifier.mockReturnValue(false);
    await expect(exigerSuperAdmin()).rejects.toThrow(VERS_LA_CLE);
    expect(mocks.verifier).toHaveBeenCalledWith("preuve", "u1");
  });

  it("ouvre la console avec une session, une clé et une preuve récente", async () => {
    mocks.auth.mockResolvedValue(session("SUPERADMIN"));
    mocks.cles.mockResolvedValue(2);
    mocks.preuve.mockReturnValue("preuve");
    mocks.verifier.mockReturnValue(true);
    await expect(exigerSuperAdmin()).resolves.toMatchObject({ userId: "u1" });
    expect(mocks.cles).toHaveBeenCalledWith({ where: { userId: "u1" } });
  });
});

// ---------------------------------------------------------------------------
// La règle, lue dans les sources.
// ---------------------------------------------------------------------------

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fichiers(dossier: string, nom: string): string[] {
  const resultat: string[] = [];
  const parcourir = (d: string) => {
    for (const entree of readdirSync(d)) {
      const chemin = path.join(d, entree);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (entree === nom) resultat.push(chemin);
    }
  };
  parcourir(path.join(RACINE, dossier));
  return resultat.sort();
}

function analyser(chemin: string): ts.SourceFile {
  return ts.createSourceFile(
    chemin,
    readFileSync(chemin, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
}

/** Nom de la fonction attendue quand l'instruction est `await garde()`. */
function gardeAttendue(instruction: ts.Statement | undefined): string | null {
  if (!instruction) return null;
  let expression: ts.Expression | undefined;
  if (ts.isExpressionStatement(instruction)) {
    expression = instruction.expression;
  } else if (
    ts.isVariableStatement(instruction) &&
    instruction.declarationList.declarations.length === 1
  ) {
    expression = instruction.declarationList.declarations[0].initializer;
  }
  if (!expression || !ts.isAwaitExpression(expression)) return null;
  const appel = expression.expression;
  if (!ts.isCallExpression(appel) || appel.arguments.length > 0) return null;
  return ts.isIdentifier(appel.expression) ? appel.expression.text : null;
}

/** Ce que la page importe de lib/acces-console, sans renommage. */
function importsDeLaGarde(source: ts.SourceFile): string[] {
  const noms: string[] = [];
  for (const instruction of source.statements) {
    if (
      ts.isImportDeclaration(instruction) &&
      ts.isStringLiteral(instruction.moduleSpecifier) &&
      instruction.moduleSpecifier.text === "@/lib/acces-console" &&
      instruction.importClause?.namedBindings &&
      ts.isNamedImports(instruction.importClause.namedBindings)
    ) {
      for (const e of instruction.importClause.namedBindings.elements) {
        if (!e.propertyName) noms.push(e.name.text);
      }
    }
  }
  return noms;
}

/** Première instruction de l'export par défaut, s'il est une fonction asynchrone. */
function premiereInstruction(source: ts.SourceFile): ts.Statement | undefined {
  for (const instruction of source.statements) {
    if (
      ts.isFunctionDeclaration(instruction) &&
      instruction.modifiers?.some(
        (m) => m.kind === ts.SyntaxKind.DefaultKeyword,
      ) &&
      instruction.modifiers.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)
    ) {
      return instruction.body?.statements[0];
    }
  }
  return undefined;
}

const CONSOLES = [
  { dossier: "app/admin", garde: "exigerAdministration", minimum: 55 },
  { dossier: "app/superadmin", garde: "exigerSuperAdmin", minimum: 9 },
] as const;

describe.each(CONSOLES)("pages de $dossier", ({ dossier, garde, minimum }) => {
  const pages = fichiers(dossier, "page.tsx");

  it(`parcourt bien la console (au moins ${minimum} pages)`, () => {
    expect(pages.length).toBeGreaterThanOrEqual(minimum);
  });

  it(`chaque page commence par « await ${garde}() »`, () => {
    const fautives = pages.filter((page) => {
      const source = analyser(page);
      return (
        gardeAttendue(premiereInstruction(source)) !== garde ||
        !importsDeLaGarde(source).includes(garde)
      );
    });
    expect(fautives.map((p) => path.relative(RACINE, p))).toEqual([]);
  });

  it("aucun autre fichier rendu avec les pages n'échappe à la règle", () => {
    // Un gabarit imbriqué, un modèle, un état de chargement ou une vue
    // parallèle ne passent pas par la garde d'une page.
    const INTERDITS = ["template.tsx", "loading.tsx", "default.tsx"];
    const trouves = INTERDITS.flatMap((nom) => fichiers(dossier, nom));
    const gabarits = fichiers(dossier, "layout.tsx").filter(
      (g) => path.relative(RACINE, g) !== `${dossier}/layout.tsx`,
    );
    expect(
      [...trouves, ...gabarits].map((p) => path.relative(RACINE, p)),
    ).toEqual([]);
  });

  it("le gabarit appelle la même garde et ne redirige plus lui-même", () => {
    const source = readFileSync(
      path.join(RACINE, dossier, "layout.tsx"),
      "utf8",
    );
    expect(source).toContain(`await ${garde}()`);
    expect(sansCommentaires(source)).not.toMatch(/\bredirect\(|\bnotFound\(/);
  });
});

function sansCommentaires(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/^\s*\/\/.*$/, ""))
    .join("\n");
}

describe("aucun gabarit ne décide seul d'un accès", () => {
  // Un gabarit qui redirige ou répond « introuvable » ne protège ni la page
  // rendue avec lui, ni une action. Ceux de la démo et de l'inscription ont
  // leur règle plus bas, là où l'effet se produit ; le gabarit racine ne
  // fait qu'un renvoi vers l'écran du second facteur.
  const CONNUS = [
    "app/demo/layout.tsx",
    "app/layout.tsx",
    "app/signup/layout.tsx",
  ];

  it("les gabarits qui redirigent sont ceux de la table", () => {
    const trouves = fichiers("app", "layout.tsx")
      .filter((g) =>
        /\bredirect\(|\bnotFound\(/.test(
          sansCommentaires(readFileSync(g, "utf8")),
        ),
      )
      .map((g) => path.relative(RACINE, g));
    expect(trouves).toEqual(CONNUS);
  });

  it("démo : les pages ne lisent ni la base ni la session, les actions se refusent", () => {
    const pages = fichiers("app/demo", "page.tsx");
    expect(pages.length).toBeGreaterThanOrEqual(1);
    const lectrices = pages.filter((p) =>
      /@\/lib\/db|@\/lib\/auth["']/.test(readFileSync(p, "utf8")),
    );
    expect(lectrices.map((p) => path.relative(RACINE, p))).toEqual([]);

    const actions = analyser(path.join(RACINE, "app/demo/actions.ts"));
    const sansVerrou = actions.statements
      .filter(
        (i): i is ts.FunctionDeclaration =>
          ts.isFunctionDeclaration(i) &&
          !!i.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword),
      )
      .filter(
        (f) =>
          f.body?.statements[0]?.getText(actions).trim() !==
          "assertDemoMode();",
      )
      .map((f) => f.name?.text);
    expect(sansVerrou).toEqual([]);
  });

  it("inscription : l'action porte ses deux verrous", () => {
    const source = sansCommentaires(
      readFileSync(path.join(RACINE, "app/signup/actions.ts"), "utf8"),
    );
    expect(source).toContain(
      'process.env.SIGNUP_BLOCK_SELF_SERVICE === "true"',
    );
    expect(source).toContain(
      'process.env.SIGNUP_ALLOW_SELF_SERVICE !== "true"',
    );
  });
});
