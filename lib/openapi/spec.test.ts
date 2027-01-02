// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La specification OpenAPI doit dire ce que les routes font, ni plus ni moins.
//
// Jusqu'en decembre 2026 elle decrivait pour /users une reponse
// { users, total } avec riskScore et lastSeenAt, quand la route rend
// { data, meta } sans l'un ni l'autre ; des parametres que les routes ne
// lisent pas (service, since, limit sur /progress) ; un referentiel « GDPR »
// que /evidence-export refuse ; et elle oubliait trois routes. Son en-tete
// affirmait qu'un test surveillait cette coherence : il n'existait pas.
//
// Deux familles de controles :
//   1. par lecture des fichiers (comme app/api/cron/methodes.test.ts) : les
//      routes decrites sont celles qui existent, dans les deux sens ; les
//      parametres decrits sont ceux que la route lit, dans les deux sens ;
//      les enumerations sont celles du code ;
//   2. par execution : chaque route est appelee pour de vrai, base simulee,
//      et sa reponse est validee contre le schema de la specification. Une
//      propriete que le schema ne decrit pas est une erreur : ajouter un
//      champ a une route sans le documenter fait echouer ce test.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// Doublures : l'authentification, la base, et ce qui sort du processus.
// ---------------------------------------------------------------------------
const auth = vi.fn();
vi.mock("@/lib/api-auth", () => ({
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));
vi.mock("@/lib/webhooks/dispatcher", () => ({ fireWebhook: async () => {} }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/audit", () => ({
  auditLog: async () => true,
  AuditActions: new Proxy({}, { get: (_t, nom) => String(nom) }),
}));
vi.mock("@/lib/boucle-fermee/declencheur", async (original) => ({
  ...(await original<typeof import("@/lib/boucle-fermee/declencheur")>()),
  traiterDeclencheur: async (entree: { dry_run?: boolean }) => ({
    trigger_id: entree.dry_run ? null : "trig-1",
    replay: false,
    status: entree.dry_run ? "dry_run" : "assigned",
    saison: { slug: "remediation-flash", title: "Remédiation flash" },
    episode: {
      id: "e9",
      slug: "01-microsoft-flash",
      title: "Le faux Microsoft",
    },
    recipients: {
      requested: 2,
      matched: 2,
      assigned: 1,
      in_progress: 1,
      already_done: 0,
      throttled: 0,
      notified: 2,
    },
  }),
}));

type Ligne = Record<string, unknown>;
const base = vi.hoisted(() => ({
  appels: [] as { modele: string; methode: string; args: unknown }[],
}));

vi.mock("@/lib/db", () => {
  const jour = (j: string) => new Date(`${j}T09:00:00.000Z`);
  const episode = (id: string, slug: string, order: number) => ({
    id,
    slug,
    title: `Épisode ${order}`,
    order,
    durationMinutes: 6,
    xpReward: 50,
    isPublished: true,
  });
  const saison = (id: string, slug: string, title: string, eps: Ligne[]) => ({
    id,
    slug,
    title,
    description: `Saison ${title}`,
    coverEmoji: "🔑",
    order: 1,
    isPublished: true,
    tenantId: null,
    sourceModuleId: null,
    episodes: eps,
    _count: { episodes: eps.length },
    tenantConfigs: [],
    tenantGroupes: id === "s4" ? [{ groupId: "g1" }] : [],
  });
  const s1 = saison("s1", "mots-de-passe", "Mots de passe", [
    episode("e1", "01-longueur", 1),
    episode("e2", "02-reutilisation", 2),
  ]);
  const s2 = saison("s2", "phishing", "Phishing", [
    episode("e3", "01-mail", 1),
  ]);
  const s3 = saison("s3", "dpo-quotidien", "Le quotidien du DPO", [
    episode("e4", "01-registre", 1),
  ]);
  // La saison que la mesure 6 de Sapin II juge a part, prescrite a un groupe.
  const s4 = saison("s4", "sapin2-conformite", "Anti-corruption (Sapin II)", [
    episode("e5", "01-cadeaux", 1),
  ]);
  const u1 = {
    id: "u1",
    tenantId: "t1",
    email: "alice@exemple.test",
    name: "Alice Martin",
    role: "LEARNER",
    service: "Comptabilité",
    isActive: true,
    level: 3,
    coins: 145,
    createdAt: jour("2026-01-05"),
    groups: [{ groupId: "g1" }],
  };
  const u2 = {
    ...u1,
    id: "u2",
    email: "b@exemple.test",
    name: null,
    service: null,
  };
  const progression = (
    id: string,
    user: Ligne,
    s: Ligne,
    ep: Ligne,
    status: string,
    pct: number,
  ) => ({
    id,
    tenantId: "t1",
    userId: user.id,
    saisonId: s.id,
    episodeId: ep.id,
    user,
    saison: s,
    episode: ep,
    status,
    score: 120,
    bestScore: 130,
    quizScorePct: pct,
    bestQuizScorePct: pct,
    attempts: 2,
    startedAt: jour("2026-11-01"),
    completedAt: status === "COMPLETED" ? jour("2026-11-02") : null,
  });
  const journal = (id: string, action: string) => ({
    id,
    tenantId: "t1",
    action,
    actorEmail: "alice@exemple.test",
    targetType: "user",
    targetId: "u1",
    createdAt: jour("2026-11-20"),
    severity: "INFO",
  });
  const jeux: Record<string, Ligne[]> = {
    tenant: [
      {
        id: "t1",
        name: "Organisation d'essai",
        slug: "essai",
        plan: "pro",
        dataRetentionDays: 365,
      },
    ],
    user: [u1, u2],
    saison: [s1, s2, s3, s4],
    progress: [
      progression("p1", u1, s1, s1.episodes[0], "COMPLETED", 90),
      progression("p2", u1, s1, s1.episodes[1], "COMPLETED", 80),
      progression("p3", u2, s1, s1.episodes[0], "IN_PROGRESS", 40),
      progression("p4", u1, s3, s3.episodes[0], "COMPLETED", 100),
      progression("p5", u1, s4, s4.episodes[0], "COMPLETED", 100),
    ],
    tenantSaisonConfig: [
      { saisonId: "s1", isActive: true, isMandatory: true, customOrder: null },
    ],
    tenantSaisonGroupe: [{ saisonId: "s1", group: { slug: "compta" } }],
    group: [
      {
        id: "g1",
        tenantId: "t1",
        slug: "compta",
        name: "Comptabilité",
        isActive: true,
        members: [{ userId: "u1" }, { userId: "u2" }],
      },
    ],
    auditLog: [
      journal("a1", "DATA_EXPORTED"),
      journal("a2", "DATA_ERASURE_REQUESTED"),
    ],
  };

  // Ce que Prisma fait et dont les routes dependent : filtrer par egalite,
  // `in` et `not`, borner par `take`, et ne rendre que les champs de
  // `select`. Sans la projection, la doublure rendrait des colonnes que la
  // vraie base ne rend pas, et le test validerait une reponse fictive.
  const garde = (ligne: Ligne, where: Ligne | undefined) =>
    Object.entries(where ?? {}).every(([cle, v]) => {
      if (cle === "OR" || cle === "AND") return true;
      if (v !== null && typeof v === "object" && !(v instanceof Date)) {
        const c = v as { in?: unknown[]; not?: unknown };
        if (Array.isArray(c.in)) return c.in.includes(ligne[cle]);
        if ("not" in c) return ligne[cle] !== c.not;
        return true;
      }
      return ligne[cle] === v;
    });
  const projeter = (valeur: unknown, forme: unknown): unknown => {
    if (forme === true || forme === undefined || forme === null) return valeur;
    if (Array.isArray(valeur)) return valeur.map((v) => projeter(v, forme));
    if (valeur === null || typeof valeur !== "object") return valeur;
    const f = forme as { select?: Ligne; include?: Ligne };
    if (f.select) {
      return Object.fromEntries(
        Object.entries(f.select)
          .filter(([, sous]) => sous !== false)
          .map(([cle, sous]) => [cle, projeter((valeur as Ligne)[cle], sous)]),
      );
    }
    if (f.include) {
      const sortie: Ligne = { ...(valeur as Ligne) };
      for (const [cle, sous] of Object.entries(f.include)) {
        sortie[cle] = projeter((valeur as Ligne)[cle], sous);
      }
      return sortie;
    }
    return valeur;
  };
  type Args = { where?: Ligne; take?: number } | undefined;
  const modele = (nom: string) => {
    const lire = (args: Args) => {
      const lignes = (jeux[nom] ?? []).filter((l) => garde(l, args?.where));
      const bornees =
        typeof args?.take === "number" ? lignes.slice(0, args.take) : lignes;
      return bornees.map((l) => projeter(l, args));
    };
    const noter =
      <T>(methode: string, f: (args: Args) => T) =>
      async (args: Args) => {
        base.appels.push({ modele: nom, methode, args });
        return f(args);
      };
    return {
      findMany: noter("findMany", lire),
      findFirst: noter("findFirst", (a) => lire(a)[0] ?? null),
      findUnique: noter("findUnique", (a) => lire(a)[0] ?? null),
      count: noter("count", (a) => lire(a).length),
      groupBy: noter("groupBy", (a) => {
        const parAction = new Map<string, number>();
        for (const l of (jeux[nom] ?? []).filter((x) => garde(x, a?.where))) {
          const action = String(l.action);
          parAction.set(action, (parAction.get(action) ?? 0) + 1);
        }
        return [...parAction].map(([action, n]) => ({
          action,
          _count: { _all: n },
        }));
      }),
      create: noter("create", () => ({})),
      update: noter("update", () => ({})),
    };
  };
  return { db: new Proxy({}, { get: (_t, nom: string) => modele(nom) }) };
});

import { STATUTS } from "@/lib/boucle-fermee/declencheur";
import { SUPPORTED_FRAMEWORKS } from "@/lib/mapping-grc";
import { EXEMPLES_API } from "./exemples";
import { OPENAPI_SPEC } from "./spec";

// ---------------------------------------------------------------------------
// Lecture de la specification
// ---------------------------------------------------------------------------
type Schema = {
  $ref?: string;
  type?: string;
  nullable?: boolean;
  enum?: unknown[];
  format?: string;
  minimum?: number;
  maximum?: number;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean | Schema;
  items?: Schema;
  oneOf?: Schema[];
};
type Parametre = { name: string; in: string; schema?: Schema };
type Operation = {
  parameters?: Parametre[];
  security?: unknown[];
  tags?: string[];
  summary?: string;
  responses: Record<
    string,
    { description?: string; content?: Record<string, { schema?: Schema }> }
  >;
};
type Chemin = { servers?: { url: string }[] } & Record<string, unknown>;
const spec = OPENAPI_SPEC as unknown as {
  servers: { url: string }[];
  tags: { name: string }[];
  components: { schemas: Record<string, Schema> };
  paths: Record<string, Chemin>;
};

const RACINE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
);
const VERBES = ["get", "post", "put", "patch", "delete"] as const;

/** Dossier d'API ou vit la route : /api/v1, sauf serveur propre au chemin. */
function dossierApi(chemin: string): string {
  const propre = spec.paths[chemin].servers?.[0]?.url;
  // L'adresse est relative quand l'instance n'en a pas de reglee.
  const prefixe = propre
    ? new URL(propre, "https://instance.invalid").pathname
    : "/api/v1";
  return path.join(RACINE, "app", ...prefixe.split("/").filter(Boolean));
}
function fichierDeRoute(chemin: string): string {
  return path.join(
    dossierApi(chemin),
    ...chemin.split("/").filter(Boolean),
    "route.ts",
  );
}
function operations(): { chemin: string; verbe: string; op: Operation }[] {
  return Object.entries(spec.paths).flatMap(([chemin, item]) =>
    VERBES.filter((v) => item[v] !== undefined).map((verbe) => ({
      chemin,
      verbe,
      op: item[verbe] as Operation,
    })),
  );
}
function operation(chemin: string, verbe = "get"): Operation {
  const op = spec.paths[chemin]?.[verbe] as Operation | undefined;
  if (!op) throw new Error(`${verbe.toUpperCase()} ${chemin} n'est pas decrit`);
  return op;
}

// ---------------------------------------------------------------------------
// Validation d'une valeur contre un schema. Volontairement stricte : un objet
// dont le schema donne `properties` n'admet aucune autre propriete, sauf
// `additionalProperties`.
// ---------------------------------------------------------------------------
function valider(valeur: unknown, schema: Schema, ou = "reponse"): string[] {
  if (schema.$ref) {
    const nom = schema.$ref.replace("#/components/schemas/", "");
    const cible = spec.components.schemas[nom];
    if (!cible) return [`${ou} : $ref inconnue ${schema.$ref}`];
    return valider(valeur, cible, ou);
  }
  if (schema.oneOf) {
    const essais = schema.oneOf.map((s) => valider(valeur, s, ou));
    const bons = essais.filter((e) => e.length === 0).length;
    if (bons === 1) return [];
    return [
      `${ou} : ${bons} variante(s) de oneOf conviennent au lieu d'une`,
      ...essais.flat().slice(0, 6),
    ];
  }
  if (valeur === null) {
    return schema.nullable ? [] : [`${ou} : null sans nullable`];
  }
  if (schema.enum && !schema.enum.includes(valeur)) {
    return [`${ou} : ${JSON.stringify(valeur)} hors de l'enumeration`];
  }
  switch (schema.type) {
    case "string":
      if (typeof valeur !== "string") return [`${ou} : chaine attendue`];
      if (schema.format === "date-time" && !/^\d{4}-\d\d-\d\dT/.test(valeur)) {
        return [`${ou} : date ISO attendue`];
      }
      return [];
    case "integer":
    case "number": {
      const bon =
        schema.type === "integer"
          ? Number.isInteger(valeur)
          : typeof valeur === "number";
      if (!bon) {
        return [
          `${ou} : ${schema.type === "integer" ? "entier" : "nombre"} attendu`,
        ];
      }
      const n = valeur as number;
      // Les bornes annoncees valent promesse : un score « sur 100 » qui
      // rend 200 est une reponse non conforme.
      if (schema.minimum !== undefined && n < schema.minimum) {
        return [`${ou} : ${n} sous le minimum ${schema.minimum}`];
      }
      if (schema.maximum !== undefined && n > schema.maximum) {
        return [`${ou} : ${n} au-dessus du maximum ${schema.maximum}`];
      }
      return [];
    }
    case "boolean":
      return typeof valeur === "boolean" ? [] : [`${ou} : booleen attendu`];
    case "array": {
      if (!Array.isArray(valeur)) return [`${ou} : tableau attendu`];
      const items = schema.items;
      if (!items) return [`${ou} : tableau sans items`];
      return valeur.flatMap((v, i) => valider(v, items, `${ou}[${i}]`));
    }
    case "object": {
      if (typeof valeur !== "object" || Array.isArray(valeur)) {
        return [`${ou} : objet attendu`];
      }
      const objet = valeur as Record<string, unknown>;
      const proprietes = schema.properties ?? {};
      const erreurs: string[] = [];
      for (const requis of schema.required ?? []) {
        if (!(requis in objet)) erreurs.push(`${ou}.${requis} : manquant`);
      }
      for (const [cle, v] of Object.entries(objet)) {
        if (proprietes[cle]) {
          erreurs.push(...valider(v, proprietes[cle], `${ou}.${cle}`));
        } else if (typeof schema.additionalProperties === "object") {
          erreurs.push(
            ...valider(v, schema.additionalProperties, `${ou}.${cle}`),
          );
        } else if (schema.additionalProperties !== true) {
          erreurs.push(`${ou}.${cle} : propriete non decrite`);
        }
      }
      return erreurs;
    }
    default:
      return [`${ou} : schema sans type`];
  }
}

// ---------------------------------------------------------------------------
// Appel d'une vraie route
// ---------------------------------------------------------------------------
type Module = Partial<
  Record<"GET" | "POST", (req: Request) => Promise<Response>>
>;
async function appeler(
  chemin: string,
  requete = "",
  corps?: unknown,
): Promise<{ status: number; type: string; texte: string }> {
  const module_ = (await import(
    /* @vite-ignore */ fichierDeRoute(chemin)
  )) as Module;
  const url = `http://essai.test${chemin}${requete}`;
  const res = await (corps === undefined
    ? module_.GET!(
        new Request(url, { headers: { authorization: "Bearer hxa_x" } }),
      )
    : module_.POST!(
        new Request(url, {
          method: "POST",
          headers: {
            authorization: "Bearer hxa_x",
            "content-type": "application/json",
          },
          body: JSON.stringify(corps),
        }),
      ));
  return {
    status: res.status,
    type: (res.headers.get("content-type") ?? "").split(";")[0].trim(),
    texte: await res.text(),
  };
}

/** Valide une reponse reelle contre ce que la specification en dit. */
function conforme(
  op: Operation,
  r: { status: number; type: string; texte: string },
): string[] {
  const decrite = op.responses[String(r.status)];
  if (!decrite) return [`statut ${r.status} non decrit`];
  const contenu = decrite.content?.[r.type];
  if (!contenu?.schema) return [`${r.status} : type ${r.type} non decrit`];
  const estJson = r.type === "application/json" || r.type.endsWith("+json");
  return valider(estJson ? JSON.parse(r.texte) : r.texte, contenu.schema);
}

// Au moins un appel par route, et assez pour passer par chaque forme de
// reponse (formats d'export, filtres, liste vide).
const APPELS: Record<string, { requete: string; corps?: unknown }[]> = {
  "/users": [{ requete: "" }, { requete: "?limit=1" }],
  "/progress": [{ requete: "" }, { requete: "?status=COMPLETED&userId=u1" }],
  "/saisons": [{ requete: "" }],
  "/conformity-score": [{ requete: "" }],
  "/evidence-export": [
    { requete: "?framework=NIS2" },
    { requete: "?framework=NIS2&format=ciso-assistant-v1&controls=art-21-2-g" },
    { requete: "?framework=ISO27001:2022&format=raw" },
    { requete: "?framework=SAPIN2&format=raw" },
    { requete: "?framework=RGPD&format=oscal-v1" },
    { requete: "?framework=ANSSI-HG&format=splunk-cim-v1" },
    { requete: "?framework=NIST-CSF&format=sentinel-cef-v1" },
  ],
  "/team-module-performance": [
    { requete: "?module=mots-de-passe" },
    { requete: "?module=mots-de-passe&team=compta" },
  ],
  "/recommend-modules": [
    { requete: "?threat=phishing&limit=3" },
    { requete: "?q=zzz" },
  ],
  "/dpo-export": [{ requete: "" }],
  "/openapi.json": [{ requete: "" }],
  "/integrations/edr-trigger": [
    {
      requete: "",
      corps: { source: "mailinblack", logins: ["a@x.fr"], reason: "Phishing" },
    },
    {
      requete: "?dry_run=1",
      corps: { source: "vade", logins: ["a@x.fr"], reason: "Phishing" },
    },
  ],
};

beforeEach(() => {
  auth.mockReset();
  auth.mockResolvedValue({ ok: true, tenantId: "t1", apiKeyId: "k1" });
  base.appels.length = 0;
});

// ---------------------------------------------------------------------------
describe("le validateur de ce test", () => {
  // Un validateur qui laisse tout passer rendrait tout le reste vert.
  const objet: Schema = {
    type: "object",
    required: ["a"],
    properties: {
      a: { type: "integer" },
      b: { type: "string", nullable: true },
    },
  };
  it("accepte ce qui est conforme", () => {
    expect(valider({ a: 1, b: null }, objet)).toEqual([]);
  });
  it.each([
    [{ a: 1, c: true }, "propriete non decrite"],
    [{ b: "x" }, "manquant"],
    [{ a: "1" }, "entier attendu"],
    [{ a: 1, b: 2 }, "chaine attendue"],
    [[], "objet attendu"],
  ])("refuse %j", (valeur, motif) => {
    expect(valider(valeur, objet).join(" | ")).toContain(motif);
  });
  it("applique les bornes annoncees", () => {
    const score: Schema = { type: "integer", minimum: 0, maximum: 100 };
    expect(valider(100, score)).toEqual([]);
    expect(valider(200, score).join()).toContain("au-dessus du maximum");
    expect(valider(-1, score).join()).toContain("sous le minimum");
  });

  it("applique enum, items, oneOf et $ref", () => {
    expect(valider("x", { type: "string", enum: ["a"] })).toHaveLength(1);
    expect(
      valider([1, "2"], { type: "array", items: { type: "integer" } }),
    ).toEqual(["reponse[1] : entier attendu"]);
    const un: Schema = { oneOf: [{ type: "string" }, { type: "integer" }] };
    expect(valider(3, un)).toEqual([]);
    expect(valider(true, un)).not.toEqual([]);
    expect(valider(1, { $ref: "#/components/schemas/Absent" })).toHaveLength(1);
  });
});

describe("routes decrites et routes servies", () => {
  const servies = readdirSync(path.join(RACINE, "app", "api", "v1"))
    .filter((nom) =>
      existsSync(path.join(RACINE, "app", "api", "v1", nom, "route.ts")),
    )
    .map((nom) => `/${nom}`)
    .sort();
  const decritesV1 = Object.keys(spec.paths)
    .filter((c) => !spec.paths[c].servers)
    .sort();

  it("trouve les routes de app/api/v1", () => {
    expect(servies.length).toBeGreaterThanOrEqual(9);
  });

  it("chaque route de /api/v1 est decrite, et rien d'autre", () => {
    expect(decritesV1).toEqual(servies);
  });

  it.each(Object.keys(spec.paths))("%s : sa route existe", (chemin) => {
    expect(existsSync(fichierDeRoute(chemin)), fichierDeRoute(chemin)).toBe(
      true,
    );
  });

  it.each(Object.keys(spec.paths))(
    "%s : les verbes decrits sont ceux que la route exporte",
    (chemin) => {
      const fichier = fichierDeRoute(chemin);
      if (!existsSync(fichier)) return; // signale par le test du dessus
      const source = readFileSync(fichier, "utf8");
      const exportes = [
        ...source.matchAll(
          /export async function (GET|POST|PUT|PATCH|DELETE)\(/g,
        ),
      ]
        .map((m) => m[1].toLowerCase())
        .sort();
      const decrits = VERBES.filter(
        (v) => spec.paths[chemin][v] !== undefined,
      ).sort();
      expect(decrits).toEqual(exportes);
    },
  );

  it("le serveur annonce est celui de l'API", () => {
    expect(spec.servers[0].url.endsWith("/api/v1")).toBe(true);
  });
});

describe("parametres de requete", () => {
  it.each(
    operations().map((o) => [o.verbe.toUpperCase(), o.chemin, o.op] as const),
  )(
    "%s %s : ceux qui sont decrits sont ceux que la route lit",
    (_verbe, chemin, op) => {
      const fichier = fichierDeRoute(chemin);
      if (!existsSync(fichier)) return;
      const source = readFileSync(fichier, "utf8");
      const lus = [
        ...new Set(
          [...source.matchAll(/searchParams\.get\("([^"]+)"\)/g)].map(
            (m) => m[1],
          ),
        ),
      ].sort();
      const decrits = (op.parameters ?? [])
        .filter((p) => p.in === "query")
        .map((p) => p.name)
        .sort();
      expect(decrits).toEqual(lus);
    },
  );
});

describe("enumerations", () => {
  const liste = (fichier: string, motif: RegExp): string[] => {
    const trouve = motif.exec(readFileSync(path.join(RACINE, fichier), "utf8"));
    if (!trouve) {
      throw new Error(
        `Liste introuvable dans ${fichier} (${motif}). Le code a change de forme : adapter ce test, ne pas le retirer.`,
      );
    }
    return [...trouve[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  };
  const parametre = (chemin: string, nom: string) => {
    const p = (operation(chemin).parameters ?? []).find((x) => x.name === nom);
    if (!p?.schema) throw new Error(`${chemin} : parametre ${nom} non decrit`);
    return p.schema as Schema & { default?: string };
  };

  it("les referentiels de /evidence-export sont ceux du code", () => {
    expect(parametre("/evidence-export", "framework").enum).toEqual(
      SUPPORTED_FRAMEWORKS,
    );
  });

  it("les formats de /evidence-export, et celui par defaut, sont ceux de la route", () => {
    const route = "app/api/v1/evidence-export/route.ts";
    const format = parametre("/evidence-export", "format");
    expect(format.enum).toEqual(
      liste(route, /const SUPPORTED_FORMATS = \[([\s\S]*?)\] as const/),
    );
    expect([format.default]).toEqual(
      liste(route, /searchParams\.get\("format"\) \?\? ("[^"]+")/),
    );
  });

  it("les statuts de /progress sont ceux de la route", () => {
    expect(parametre("/progress", "status").enum).toEqual(
      liste(
        "app/api/v1/progress/route.ts",
        /const VALID_STATUS = \[([\s\S]*?)\] as const/,
      ),
    );
  });

  it("les statuts de la boucle fermee sont ceux du code", () => {
    expect(
      spec.components.schemas.TriggerResult.properties?.status.enum,
    ).toEqual([...STATUTS]);
  });

  it("le score de conformite et le taux d'activation sont bornes de 0 a 100", () => {
    // La route les calcule sur une seule population : ils ne sortent pas de
    // ces bornes (cf. lib/conformite/score-global.test.ts). La specification
    // le promet, et le test d'execution plus bas le verifie sur la reponse.
    const { properties } = spec.components.schemas.ConformityScore;
    for (const champ of ["conformityScore", "activationRate"])
      expect(properties?.[champ], champ).toMatchObject({
        minimum: 0,
        maximum: 100,
      });
  });

  it("les roles de /users sont ceux de la base", () => {
    const schema = readFileSync(
      path.join(RACINE, "prisma", "schema.prisma"),
      "utf8",
    );
    const roles = /enum Role \{([\s\S]*?)\}/
      .exec(schema)?.[1]
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[A-Z_]+$/.test(l));
    expect(roles?.length).toBeGreaterThan(0);
    expect(spec.components.schemas.User.properties?.role.enum).toEqual(roles);
  });
});

describe("coherence interne de la specification", () => {
  it("chaque operation a un resume, des etiquettes connues et une reponse 200 ou 202", () => {
    const etiquettes = spec.tags.map((t) => t.name);
    for (const { chemin, verbe, op } of operations()) {
      const ou = `${verbe} ${chemin}`;
      expect(op.summary, ou).toBeTruthy();
      expect(op.tags?.length, ou).toBeGreaterThan(0);
      for (const t of op.tags ?? []) expect(etiquettes, ou).toContain(t);
      expect(
        Object.keys(op.responses).some((s) => s === "200" || s === "202"),
        ou,
      ).toBe(true);
    }
  });

  it("chaque $ref designe un schema qui existe", () => {
    const refs = [
      ...JSON.stringify(OPENAPI_SPEC).matchAll(
        /"\$ref":"#\/components\/schemas\/([^"]+)"/g,
      ),
    ].map((m) => m[1]);
    expect(refs.length).toBeGreaterThan(0);
    for (const nom of refs) {
      expect(Object.keys(spec.components.schemas)).toContain(nom);
    }
  });

  it("les schemas s'en tiennent au vocabulaire d'OpenAPI 3.0", () => {
    // La version 3.0 n'est pas JSON Schema : pas de `type` en liste, pas de
    // `const`, `nullable` au lieu de "null". Un mot hors de cette liste est
    // probablement un mot d'une autre version, que les outils ignoreraient.
    const ADMIS = new Set([
      "$ref",
      "type",
      "nullable",
      "enum",
      "format",
      "properties",
      "required",
      "additionalProperties",
      "items",
      "oneOf",
      "description",
      "example",
      "default",
      "minimum",
      "maximum",
      "maxLength",
      "minItems",
      "maxItems",
    ]);
    const fautes: string[] = [];
    const visiter = (s: unknown, ou: string) => {
      if (s === null || typeof s !== "object") return;
      const schema = s as Record<string, unknown>;
      for (const cle of Object.keys(schema)) {
        if (!ADMIS.has(cle)) fautes.push(`${ou} : mot inconnu « ${cle} »`);
      }
      if ("$ref" in schema && Object.keys(schema).length > 1) {
        fautes.push(
          `${ou} : $ref accompagnee d'autres mots, qui seraient ignores`,
        );
      }
      if ("type" in schema && typeof schema.type !== "string") {
        fautes.push(`${ou} : type doit etre une chaine`);
      }
      if (schema.nullable === true && !("type" in schema)) {
        fautes.push(`${ou} : nullable sans type`);
      }
      if (schema.type === "array" && !("items" in schema)) {
        fautes.push(`${ou} : tableau sans items`);
      }
      if (Array.isArray(schema.required) && schema.required.length === 0) {
        fautes.push(`${ou} : required vide`);
      }
      const proprietes = schema.properties as
        Record<string, unknown> | undefined;
      for (const requis of (schema.required as string[] | undefined) ?? []) {
        if (!proprietes || !(requis in proprietes)) {
          fautes.push(`${ou} : ${requis} requis mais non decrit`);
        }
      }
      for (const [nom, sous] of Object.entries(proprietes ?? {})) {
        visiter(sous, `${ou}.${nom}`);
      }
      visiter(schema.items, `${ou}[]`);
      if (typeof schema.additionalProperties === "object") {
        visiter(schema.additionalProperties, `${ou}.*`);
      }
      for (const [i, sous] of ((schema.oneOf as unknown[]) ?? []).entries()) {
        visiter(sous, `${ou}|${i}`);
      }
    };
    for (const [nom, s] of Object.entries(spec.components.schemas)) {
      visiter(s, nom);
    }
    for (const { chemin, verbe, op } of operations()) {
      for (const p of op.parameters ?? []) {
        visiter(p.schema, `${verbe} ${chemin} ?${p.name}`);
      }
      for (const [statut, r] of Object.entries(op.responses)) {
        for (const [type, c] of Object.entries(r.content ?? {})) {
          visiter(c.schema, `${verbe} ${chemin} ${statut} ${type}`);
        }
      }
    }
    expect(fautes).toEqual([]);
  });

  it("chaque schema declare est employe", () => {
    const texte = JSON.stringify(OPENAPI_SPEC);
    for (const nom of Object.keys(spec.components.schemas)) {
      expect(texte, nom).toContain(`"#/components/schemas/${nom}"`);
    }
  });
});

describe("reponses reelles des routes", () => {
  it("chaque chemin decrit a ses appels d'essai, et aucun appel ne vise un chemin absent", () => {
    expect(Object.keys(APPELS).sort()).toEqual(Object.keys(spec.paths).sort());
  });

  const cas = Object.entries(APPELS).flatMap(([chemin, liste]) =>
    liste.map((a) => [chemin, a.requete || "(sans parametre)", a] as const),
  );

  it.each(cas)("%s %s : conforme au schema", async (chemin, _libelle, a) => {
    const verbe = a.corps === undefined ? "get" : "post";
    const r = await appeler(chemin, a.requete, a.corps);
    expect([200, 202], r.texte.slice(0, 200)).toContain(r.status);
    expect(conforme(operation(chemin, verbe), r)).toEqual([]);
  });

  it("/evidence-export : la formation Sapin II se juge sur sa saison, et le dit", async () => {
    const { texte } = await appeler(
      "/evidence-export",
      "?framework=SAPIN2&format=raw",
    );
    const corps = JSON.parse(texte) as {
      metrics: { completionRate: number; prescribedSeasons: object };
      evidences: {
        control_ref: string;
        status: string;
        score: number | null;
        scope_note?: string;
      }[];
    };
    expect(corps.metrics.prescribedSeasons).toMatchObject({
      "sapin2-conformite": {
        title: "Anti-corruption (Sapin II)",
        active: true,
        targeted: true,
        people: 2,
        episodes: 1,
        completedEpisodes: 1,
        completionRate: 0.5,
        everyone: 2,
        modules: { "01-cadeaux": { prescribed: 1, everyone: 1 } },
      },
    });
    expect(
      corps.evidences.map((e) => [e.control_ref, e.status, e.score ?? null]),
    ).toEqual([
      ["art-17-II-3", "not_assessed", null],
      ["art-17-II-6", "partial", 0.5],
      ["art-17-II-7", "not_assessed", null],
      ["art-17-II-8", "not_assessed", null],
    ]);
    expect(corps.evidences[1].scope_note).toContain(
      "(2 personnes, modules terminés : 1 sur 2)",
    );
  });

  it("les essais passent par chaque type de contenu decrit pour un succes", async () => {
    // Sinon un format decrit pourrait ne jamais etre exerce.
    const vus = new Map<string, Set<string>>();
    for (const [chemin, liste] of Object.entries(APPELS)) {
      for (const a of liste) {
        const r = await appeler(chemin, a.requete, a.corps);
        vus.set(chemin, (vus.get(chemin) ?? new Set()).add(r.type));
      }
    }
    for (const { chemin, op } of operations()) {
      const decrits = Object.keys(
        (op.responses["200"] ?? op.responses["202"]).content ?? {},
      ).sort();
      expect([...(vus.get(chemin) ?? [])].sort(), chemin).toEqual(decrits);
    }
  });

  it("/users : limit vaut 100 par defaut et plafonne a 500", async () => {
    const limite = async (requete: string) => {
      base.appels.length = 0;
      await appeler("/users", requete);
      return (base.appels[0].args as { take: number }).take;
    };
    const decrit = (operation("/users").parameters ?? []).find(
      (p) => p.name === "limit",
    )?.schema as { default: number; maximum: number; minimum: number };
    expect(await limite("")).toBe(decrit.default);
    expect(await limite("?limit=99999")).toBe(decrit.maximum);
    expect(await limite("?limit=1")).toBe(decrit.minimum);
  });

  it("/recommend-modules : limit vaut 5 par defaut et plafonne a 20", async () => {
    const decrit = (operation("/recommend-modules").parameters ?? []).find(
      (p) => p.name === "limit",
    )?.schema as { default: number; maximum: number };
    expect(decrit).toMatchObject({ default: 5, maximum: 20 });
    const source = readFileSync(fichierDeRoute("/recommend-modules"), "utf8");
    expect(source).toContain('searchParams.get("limit") ?? "5"');
    expect(source).toMatch(/\|\| 5, 1\),\s*20,/);
  });
});

describe("erreurs", () => {
  const securisees = operations().filter(
    (o) => !(Array.isArray(o.op.security) && o.op.security.length === 0),
  );

  it("toute operation sous cle decrit 401 et 402, et la route les rend tels quels", async () => {
    expect(securisees.length).toBeGreaterThanOrEqual(9);
    for (const [status, error] of [
      [401, "missing_token"],
      [402, "plan_upgrade_required"],
    ] as const) {
      for (const { chemin, verbe, op } of securisees) {
        auth.mockResolvedValue({ ok: false, error, status });
        const r = await appeler(
          chemin,
          "",
          verbe === "post"
            ? { source: "x", logins: ["a@x.fr"], reason: "y" }
            : undefined,
        );
        expect(r.status, `${verbe} ${chemin}`).toBe(status);
        expect(conforme(op, r), `${verbe} ${chemin} ${status}`).toEqual([]);
      }
    }
  });

  it("la specification elle-meme se lit sans cle", async () => {
    auth.mockResolvedValue({ ok: false, error: "missing_token", status: 401 });
    const r = await appeler("/openapi.json");
    expect(r.status).toBe(200);
    expect(operation("/openapi.json").security).toEqual([]);
  });

  it.each([
    ["/evidence-export", "", 400],
    ["/evidence-export", "?framework=GDPR", 400],
    ["/evidence-export", "?framework=NIS2&format=humanix-v1", 400],
    ["/team-module-performance", "", 400],
    ["/team-module-performance", "?module=absent", 404],
    ["/team-module-performance", "?module=mots-de-passe&team=absente", 404],
    ["/recommend-modules", "", 400],
  ])("%s%s : %i, decrit et conforme", async (chemin, requete, status) => {
    const r = await appeler(chemin, requete);
    expect(r.status).toBe(status);
    expect(conforme(operation(chemin), r)).toEqual([]);
  });

  it("/integrations/edr-trigger : un corps invalide rend 400, decrit et conforme", async () => {
    const r = await appeler("/integrations/edr-trigger", "", { source: "x" });
    expect(r.status).toBe(400);
    expect(conforme(operation("/integrations/edr-trigger", "post"), r)).toEqual(
      [],
    );
  });

  it("les routes plafonnees decrivent 429", () => {
    for (const { chemin, op } of operations()) {
      const source = readFileSync(fichierDeRoute(chemin), "utf8");
      expect("429" in op.responses, chemin).toBe(
        source.includes("checkRateLimit("),
      );
    }
  });
});

// ---------------------------------------------------------------------------
// La page publique /integrations/api montre ces exemples. Elle affichait des
// reponses qu'aucune route ne rendait.
// ---------------------------------------------------------------------------
describe("exemples de la page /integrations/api", () => {
  it("chaque route de donnees sous cle a son exemple, une fois", () => {
    const attendues = operations()
      .filter(
        (o) =>
          o.verbe === "get" &&
          !spec.paths[o.chemin].servers &&
          !(Array.isArray(o.op.security) && o.op.security.length === 0),
      )
      .map((o) => o.chemin)
      .sort();
    expect(EXEMPLES_API.map((e) => e.path).sort()).toEqual(attendues);
  });

  it.each(EXEMPLES_API.map((e) => [e.path, e] as const))(
    "%s : la reponse montree est conforme au schema",
    (chemin, exemple) => {
      // Passe par JSON, comme la page : une date ou un undefined glisse dans
      // l'exemple ne serait pas ce que le lecteur voit.
      const montree = JSON.parse(JSON.stringify(exemple.reponse)) as unknown;
      const schema =
        operation(chemin).responses["200"].content?.["application/json"]
          ?.schema;
      expect(schema, chemin).toBeDefined();
      expect(valider(montree, schema as Schema)).toEqual([]);
    },
  );

  it.each(EXEMPLES_API.map((e) => [e.path, e] as const))(
    "%s : chaque requete n'emploie que des parametres decrits et des valeurs admises",
    (chemin, exemple) => {
      const decrits = new Map(
        (operation(chemin).parameters ?? []).map((p) => [p.name, p.schema]),
      );
      expect(exemple.requetes.length).toBeGreaterThan(0);
      for (const { requete } of exemple.requetes) {
        for (const [nom, valeur] of new URLSearchParams(requete)) {
          expect([...decrits.keys()], `${chemin}${requete}`).toContain(nom);
          const admises = decrits.get(nom)?.enum;
          if (admises) expect(admises, `${nom}=${valeur}`).toContain(valeur);
        }
      }
    },
  );

  it("la page les affiche, sans exemple ecrit a la main", () => {
    const page = readFileSync(
      path.join(RACINE, "app", "integrations", "api", "page.tsx"),
      "utf8",
    );
    expect(page).toContain("EXEMPLES_API.map(");
    expect(page).toContain("OPENAPI_SPEC");
    // Un bloc de reponse ecrit en dur dans la page echapperait a tout
    // controle : aucune accolade ouvrante de JSON n'y traine.
    expect(page).not.toMatch(/response=\{`/);
  });
});
