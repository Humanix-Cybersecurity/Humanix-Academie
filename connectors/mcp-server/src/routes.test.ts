// Ce que le connecteur demande, le produit doit le servir.
//
// Le connecteur vit dans le meme depot que le produit. Ce test lit les routes
// de app/api/v1 et les compare a ce que les outils appellent vraiment, par
// HTTP, contre un serveur local qui note chaque requete.
//
// Pourquoi il existe : jusqu'en decembre 2026, trois outils sur six appelaient
// /api/v1/compliance-score, /api/v1/summary et /api/v1/campaigns/recent, que
// le produit n'a jamais servies, et un quatrieme envoyait par defaut un format
// que sa route refusait. Les tests de tools.test.ts remplacent api.ts par des
// doublures : ils etaient verts.
//
// Il lit les fichiers du produit au lieu de les importer : le connecteur a
// ses propres dependances et ne peut pas charger une route Next.

import { createServer, type Server } from "node:http";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HumanixConfig } from "./api.js";
import { callTool, TOOLS } from "./tools.js";

const SRC = path.dirname(fileURLToPath(import.meta.url));
const DEPOT = path.resolve(SRC, "..", "..", "..");
const ROUTES_V1 = path.join(DEPOT, "app", "api", "v1");

/** Fichier de la route qui sert ce chemin, selon la convention de Next. */
function fichierDeRoute(chemin: string): string {
  return path.join(
    DEPOT,
    "app",
    ...chemin.split("/").filter(Boolean),
    "route.ts",
  );
}

/** Liste de chaines d'un tableau litteral du produit, lue dans sa source. */
function listeDuProduit(fichier: string, declaration: RegExp): string[] {
  const source = readFileSync(path.join(DEPOT, fichier), "utf8");
  const bloc = declaration.exec(source);
  if (!bloc) {
    throw new Error(
      `Liste introuvable dans ${fichier} (${declaration}). Le produit a change de forme : adapter ce test, ne pas le retirer.`,
    );
  }
  return [...bloc[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

// Un appel valide par outil, et assez d'appels pour que chaque argument
// declare soit envoye au moins une fois.
const EXEMPLES: Record<string, Record<string, unknown>[]> = {
  humanix_evidence_export: [
    { framework: "NIS2" },
    { framework: "ISO27001:2022", format: "oscal-v1" },
  ],
  humanix_compliance_score: [{}],
  humanix_team_module_performance: [
    { module: "mots-de-passe" },
    { module: "mots-de-passe", team: "compta" },
  ],
  humanix_recommend_modules_for_threat: [{ threat: "whaling", limit: 3 }],
};

type Requete = {
  methode: string;
  chemin: string;
  parametres: Record<string, string>;
};

let serveur: Server;
let cfg: HumanixConfig;
const recues: Requete[] = [];

beforeAll(async () => {
  serveur = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    recues.push({
      methode: req.method ?? "",
      chemin: url.pathname,
      parametres: Object.fromEntries(url.searchParams),
    });
    res.writeHead(200, { "content-type": "application/json" });
    res.end("{}");
  });
  await new Promise<void>((ok) => serveur.listen(0, "127.0.0.1", ok));
  const adresse = serveur.address();
  if (adresse === null || typeof adresse === "string") {
    throw new Error("serveur local sans port");
  }
  cfg = { baseUrl: `http://127.0.0.1:${adresse.port}`, apiKey: "hxa_essai" };
});

afterAll(async () => {
  await new Promise<void>((ok) => serveur.close(() => ok()));
});

/** Lance un outil et rend les requetes qu'il a emises. */
async function requetesDe(
  outil: string,
  args: Record<string, unknown>,
): Promise<Requete[]> {
  recues.length = 0;
  const r = await callTool(outil, args, cfg);
  expect(r, `${outil}(${JSON.stringify(args)})`).toMatchObject({ ok: true });
  return [...recues];
}

describe("le depot du produit est lisible depuis le connecteur", () => {
  it("trouve les routes de app/api/v1", () => {
    // Sans ces fichiers, tout ce qui suit ne comparerait rien : le test doit
    // echouer, pas passer a vide.
    expect(
      existsSync(ROUTES_V1),
      `${ROUTES_V1} est absent : ce test se lance depuis le depot Humanix-Academie.`,
    ).toBe(true);
    const routes = readdirSync(ROUTES_V1).filter((nom) =>
      existsSync(path.join(ROUTES_V1, nom, "route.ts")),
    );
    expect(routes.length).toBeGreaterThanOrEqual(4);
  });
});

describe("chemins ecrits dans le code du connecteur", () => {
  // Un chemin appele est ecrit dans une chaine : il suit un guillemet ou un
  // accent grave. Les fichiers cites en commentaire ne sont pas des appels.
  const sources = readdirSync(SRC).filter(
    (nom) => nom.endsWith(".ts") && !nom.endsWith(".test.ts"),
  );
  const chemins = new Set<string>();
  for (const nom of sources) {
    const texte = readFileSync(path.join(SRC, nom), "utf8");
    for (const m of texte.matchAll(/["'`](\/api\/[A-Za-z0-9_\-/.]+)/g)) {
      chemins.add(m[1].replace(/[/.]+$/, ""));
    }
  }

  it("en trouve au moins un par outil", () => {
    expect(chemins.size).toBeGreaterThanOrEqual(TOOLS.length);
  });

  it.each([...chemins])("%s est une route du produit", (chemin) => {
    expect(
      existsSync(fichierDeRoute(chemin)),
      `${chemin} n'est servi par aucune route (${fichierDeRoute(chemin)})`,
    ).toBe(true);
  });
});

describe("chaque outil, appele pour de vrai", () => {
  it("a un exemple d'appel, et aucun exemple ne vise un outil retire", () => {
    expect(Object.keys(EXEMPLES).sort()).toEqual(
      TOOLS.map((t) => t.name).sort(),
    );
  });

  it.each(TOOLS.map((t) => [t.name, t] as const))(
    "%s : chaque argument declare est exerce par un exemple",
    (nom, outil) => {
      const exerces = new Set(
        (EXEMPLES[nom] ?? []).flatMap((args) => Object.keys(args)),
      );
      expect([...exerces].sort()).toEqual(
        Object.keys(outil.inputSchema.properties).sort(),
      );
    },
  );

  const appels = Object.entries(EXEMPLES).flatMap(([nom, liste]) =>
    liste.map((args) => [nom, JSON.stringify(args), args] as const),
  );

  it.each(appels)(
    "%s %s : une requete GET vers une route qui existe",
    async (nom, _libelle, args) => {
      const requetes = await requetesDe(nom, args);
      expect(requetes.length).toBeGreaterThanOrEqual(1);
      for (const r of requetes) {
        // Lecture seule par construction : aucun outil n'ecrit.
        expect(r.methode).toBe("GET");
        const fichier = fichierDeRoute(r.chemin);
        expect(
          existsSync(fichier),
          `${r.chemin} n'est servi par aucune route (${fichier})`,
        ).toBe(true);
        expect(readFileSync(fichier, "utf8")).toMatch(
          /export async function GET\(/,
        );
      }
    },
  );

  it.each(appels)(
    "%s %s : chaque parametre envoye est lu par la route",
    async (nom, _libelle, args) => {
      const requetes = await requetesDe(nom, args);
      for (const r of requetes) {
        const fichier = fichierDeRoute(r.chemin);
        if (!existsSync(fichier)) continue; // deja signale par le test du dessus
        const source = readFileSync(fichier, "utf8");
        for (const parametre of Object.keys(r.parametres)) {
          // Un parametre que la route ne lit pas est ignore en silence : le
          // produit repond 200 a une question qu'il n'a pas entendue.
          expect(
            source.includes(`searchParams.get("${parametre}")`),
            `${r.chemin} ne lit pas le parametre "${parametre}"`,
          ).toBe(true);
        }
      }
    },
  );
});

describe("valeurs annoncees a l'agent et acceptees par le produit", () => {
  const export_ = TOOLS.find((t) => t.name === "humanix_evidence_export");
  const proprietes = (export_?.inputSchema.properties ?? {}) as Record<
    string,
    { enum?: string[]; default?: string }
  >;

  it("chaque format propose est un format de la route d'export", () => {
    const acceptes = listeDuProduit(
      "app/api/v1/evidence-export/route.ts",
      /const SUPPORTED_FORMATS = \[([\s\S]*?)\] as const/,
    );
    expect(acceptes.length).toBeGreaterThan(0);
    const proposes = proprietes.format?.enum ?? [];
    expect(proposes.length).toBeGreaterThan(0);
    for (const format of proposes) expect(acceptes).toContain(format);
    expect(acceptes).toContain(proprietes.format?.default);
  });

  it("le format envoye quand l'agent n'en donne pas est accepte", async () => {
    const acceptes = listeDuProduit(
      "app/api/v1/evidence-export/route.ts",
      /const SUPPORTED_FORMATS = \[([\s\S]*?)\] as const/,
    );
    const [requete] = await requetesDe("humanix_evidence_export", {
      framework: "NIS2",
    });
    // Sans format dans la requete, la route applique le sien. S'il y en a
    // un, il doit etre de ceux qu'elle accepte.
    const envoye = requete.parametres.format;
    if (envoye !== undefined) expect(acceptes).toContain(envoye);
  });

  it("chaque mot-cle de menace annonce est une cle de la table du produit", () => {
    const source = readFileSync(
      path.join(DEPOT, "lib", "threat-modules.ts"),
      "utf8",
    );
    const table = /THREAT_TO_MODULES[^=]*= \{([\s\S]*?)\n\};/.exec(source);
    expect(table, "THREAT_TO_MODULES introuvable").not.toBeNull();
    const cles = [
      ...(table?.[1] ?? "").matchAll(/^ {2}([a-z0-9_]+): \[/gm),
    ].map((m) => m[1]);
    expect(cles.length).toBeGreaterThan(10);

    const outil = TOOLS.find(
      (t) => t.name === "humanix_recommend_modules_for_threat",
    );
    // Les mots-cles sont donnes a l'agent dans la description, entre
    // « : » et le premier point.
    const liste = /pas des phrases : ([a-z0-9_, ]+)\./.exec(
      outil?.description ?? "",
    );
    expect(liste, "liste de mots-cles introuvable").not.toBeNull();
    const annonces = (liste?.[1] ?? "").split(", ");
    expect(annonces.length).toBeGreaterThan(10);
    for (const mot of annonces) expect(cles).toContain(mot);
    // Les deux traductions donnees en exemple a l'agent.
    expect(cles).toContain("whaling");
    expect(cles).toContain("password");
  });

  it("chaque referentiel propose est un referentiel du produit", () => {
    const acceptes = listeDuProduit(
      "lib/mapping-grc.ts",
      /export const SUPPORTED_FRAMEWORKS: FrameworkRef\[\] = \[([\s\S]*?)\];/,
    );
    expect(acceptes.length).toBeGreaterThan(0);
    const proposes = proprietes.framework?.enum ?? [];
    expect(proposes.length).toBeGreaterThan(0);
    for (const referentiel of proposes) expect(acceptes).toContain(referentiel);
  });
});
