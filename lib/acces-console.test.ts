// SPDX-License-Identifier: AGPL-3.0-or-later
// Chaque page des deux consoles contrôle son accès elle-même.
//
// Un gabarit ne garde pas ses pages : Next ne le rejoue pas à chaque
// navigation, et sa documentation demande de contrôler l'accès au plus près
// de la lecture. La garde vit donc dans lib/acces-console.ts, et chaque
// page de /admin et de /superadmin l'appelle en première instruction.
//
// Quatre parties :
//   1. les deux gardes, cas par cas ;
//   2. la règle, lue dans les sources : toute page des deux arbres commence
//      par sa garde ;
//   3. la même règle pour les actions serveur et les routes de la console de
//      la plateforme, qui s'exécutent sans qu'une page soit rendue ;
//   4. aucun gabarit ne décide seul d'un accès.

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

// ---------------------------------------------------------------------------
// Console de la plateforme : actions serveur et routes.
//
// Une action serveur se déclenche par une requête qui ne rend pas sa page, et
// une route n'en traverse aucune. Chacune appelle donc la garde en première
// instruction, comme la page. Ce qui suit lit les sources : une action ou une
// route ajoutée sans sa garde fait tomber le test.
// ---------------------------------------------------------------------------

/** Tous les fichiers de code d'un dossier, hors tests. */
function sources(dossier: string): string[] {
  const resultat: string[] = [];
  const parcourir = (d: string) => {
    for (const entree of readdirSync(d)) {
      const chemin = path.join(d, entree);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (/\.tsx?$/.test(entree) && !/\.test\.tsx?$/.test(entree))
        resultat.push(chemin);
    }
  };
  parcourir(path.join(RACINE, dossier));
  return resultat.sort();
}

function estDirective(instruction: ts.Statement | undefined): boolean {
  return (
    !!instruction &&
    ts.isExpressionStatement(instruction) &&
    ts.isStringLiteral(instruction.expression) &&
    instruction.expression.text === "use server"
  );
}

/** Vrai quand tout le fichier est déclaré « use server ». */
function estFichierDActions(source: ts.SourceFile): boolean {
  return estDirective(source.statements[0]);
}

function aLeModificateur(
  instruction: ts.FunctionDeclaration | ts.VariableStatement,
  genre: ts.SyntaxKind,
): boolean {
  return !!instruction.modifiers?.some((m) => m.kind === genre);
}

/**
 * Ce qu'un fichier exporte et qui s'exécute : ses fonctions d'un côté, tout
 * le reste de l'autre (constante, réexport, export par défaut). Les types ne
 * comptent pas.
 */
function exportsExecutables(source: ts.SourceFile): {
  fonctions: ts.FunctionDeclaration[];
  autres: string[];
} {
  const fonctions: ts.FunctionDeclaration[] = [];
  const autres: string[] = [];
  for (const instruction of source.statements) {
    if (ts.isFunctionDeclaration(instruction)) {
      if (aLeModificateur(instruction, ts.SyntaxKind.ExportKeyword))
        fonctions.push(instruction);
    } else if (ts.isVariableStatement(instruction)) {
      if (aLeModificateur(instruction, ts.SyntaxKind.ExportKeyword)) {
        for (const d of instruction.declarationList.declarations)
          autres.push(d.name.getText(source));
      }
    } else if (ts.isExportDeclaration(instruction)) {
      if (!instruction.isTypeOnly) autres.push(instruction.getText(source));
    } else if (ts.isExportAssignment(instruction)) {
      autres.push("export par défaut");
    }
  }
  return { fonctions, autres };
}

/** Les fonctions exportées qui ne commencent pas par la garde. */
function sansGarde(source: ts.SourceFile, garde: string): string[] {
  const { fonctions } = exportsExecutables(source);
  const importee = importsDeLaGarde(source).includes(garde);
  return fonctions
    .filter(
      (f) =>
        !importee ||
        !aLeModificateur(f, ts.SyntaxKind.AsyncKeyword) ||
        gardeAttendue(f.body?.statements[0]) !== garde,
    )
    .map((f) => f.name?.text ?? "(sans nom)");
}

/** Les fonctions qui se déclarent action serveur dans leur propre corps. */
function actionsAuFilDuCode(source: ts.SourceFile): string[] {
  const trouvees: string[] = [];
  const visiter = (noeud: ts.Node) => {
    if (
      (ts.isFunctionDeclaration(noeud) ||
        ts.isFunctionExpression(noeud) ||
        ts.isArrowFunction(noeud) ||
        ts.isMethodDeclaration(noeud)) &&
      noeud.body &&
      ts.isBlock(noeud.body) &&
      estDirective(noeud.body.statements[0])
    ) {
      trouvees.push(
        `ligne ${source.getLineAndCharacterOfPosition(noeud.getStart(source)).line + 1}`,
      );
    }
    ts.forEachChild(noeud, visiter);
  };
  visiter(source);
  return trouvees;
}

/** Le fichier qu'un import désigne, quand il est dans le dépôt. */
function fichierImporte(depuis: string, module: string): string | null {
  let base: string;
  if (module.startsWith("@/")) base = path.join(RACINE, module.slice(2));
  else if (module.startsWith("."))
    base = path.resolve(path.dirname(depuis), module);
  else return null;
  for (const suffixe of [".ts", ".tsx", "/index.ts", "/index.tsx"]) {
    try {
      if (statSync(base + suffixe).isFile()) return base + suffixe;
    } catch {
      // Ce suffixe n'existe pas : on essaie le suivant.
    }
  }
  return null;
}

describe("console de la plateforme : actions serveur et routes", () => {
  const GARDE = "exigerSuperAdmin";
  const DOSSIERS = ["app/superadmin", "app/api/superadmin"];
  // Les réglages qu'une route a le droit d'exporter à côté de ses méthodes.
  const REGLAGES_DE_ROUTE = [
    "dynamic",
    "dynamicParams",
    "fetchCache",
    "maxDuration",
    "preferredRegion",
    "revalidate",
    "runtime",
  ];
  const relatif = (chemin: string) => path.relative(RACINE, chemin);

  const tous = DOSSIERS.flatMap(sources);
  const actions = tous.filter((f) => estFichierDActions(analyser(f)));
  const routes = tous.filter((f) => /[\\/]route\.tsx?$/.test(f));

  it("parcourt bien la console (au moins 5 fichiers d'actions, 18 actions, 2 routes)", () => {
    expect(actions.length).toBeGreaterThanOrEqual(5);
    const total = actions.reduce(
      (n, f) => n + exportsExecutables(analyser(f)).fonctions.length,
      0,
    );
    expect(total).toBeGreaterThanOrEqual(18);
    expect(routes.length).toBeGreaterThanOrEqual(2);
  });

  it(`chaque action serveur commence par « await ${GARDE}() »`, () => {
    const fautives = actions.flatMap((f) =>
      sansGarde(analyser(f), GARDE).map((nom) => `${relatif(f)} : ${nom}`),
    );
    expect(fautives).toEqual([]);
  });

  it("un fichier d'actions n'exporte que des fonctions déclarées", () => {
    // Une action écrite en constante fléchée, réexportée ou exportée par
    // défaut échapperait à la lecture ci-dessus.
    const fautifs = actions.flatMap((f) =>
      exportsExecutables(analyser(f)).autres.map(
        (nom) => `${relatif(f)} : ${nom}`,
      ),
    );
    expect(fautifs).toEqual([]);
  });

  it(`chaque route commence par « await ${GARDE}() »`, () => {
    const fautives = routes.flatMap((f) => {
      const source = analyser(f);
      const { fonctions, autres } = exportsExecutables(source);
      return [
        ...sansGarde(source, GARDE),
        ...autres.filter((nom) => !REGLAGES_DE_ROUTE.includes(nom)),
        ...(fonctions.length === 0 ? ["aucune méthode lue"] : []),
      ].map((nom) => `${relatif(f)} : ${nom}`);
    });
    expect(fautives).toEqual([]);
  });

  it("aucune action n'est déclarée au fil d'une page ou d'un composant", () => {
    // Une fonction qui porte sa propre directive « use server » est une
    // action comme une autre, hors des fichiers lus plus haut.
    const fautives = [...tous, ...sources("components/superadmin")].flatMap(
      (f) =>
        actionsAuFilDuCode(analyser(f)).map(
          (ligne) => `${relatif(f)} : ${ligne}`,
        ),
    );
    expect(fautives).toEqual([]);
  });

  it("les écrans de la console n'appellent que des actions de la console", () => {
    // Une action rangée ailleurs suivrait la règle de son propre dossier,
    // pas celle-ci.
    const fautifs: string[] = [];
    for (const f of [...tous, ...sources("components/superadmin")]) {
      for (const instruction of analyser(f).statements) {
        if (
          !ts.isImportDeclaration(instruction) ||
          instruction.importClause?.isTypeOnly ||
          !ts.isStringLiteral(instruction.moduleSpecifier)
        )
          continue;
        const cible = fichierImporte(f, instruction.moduleSpecifier.text);
        if (!cible || !estFichierDActions(analyser(cible))) continue;
        if (
          !relatif(cible)
            .split(path.sep)
            .join("/")
            .startsWith("app/superadmin/")
        )
          fautifs.push(`${relatif(f)} importe ${relatif(cible)}`);
      }
    }
    expect(fautifs).toEqual([]);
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
