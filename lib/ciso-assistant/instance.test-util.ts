// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Doublures partagees par les tests du connecteur CISO Assistant : une
// instance qui repond sans reseau, et la base du produit.
//
// Ce n'est pas un fichier de test (pas de suffixe .test.ts), et ce n'est PAS
// une instance : la doublure repond d'apres la lecture du code amont (depot
// intuitem/ciso-assistant-community, etiquettes v3.16.3 et v4.3.5, lues le
// 2026-12-01). Un test qui s'en sert etablit ce que NOTRE client envoie et
// comprend, pas ce qu'une instance reelle repond.
//
// Ce qu'elle reproduit :
//   - une requete sans « Authorization: Token <jeton attendu> » recoit 401 ;
//   - /api/iam/login/ n'existe pas (404), comme depuis la v3.18.3 ;
//   - une liste est rendue sous {count, next, previous, results} ;
//   - un filtre que l'amont ne declare pas est IGNORE, pas refuse : ?ref_id=
//     sur les menaces et les definitions de metriques, ?label= sur les
//     etiquettes rendent toute la liste ;
//   - « owner » et « owners » sont valides contre les ACTEURS depuis la
//     v3.10.0 (contre les utilisateurs avant), et un identifiant inconnu fait
//     refuser l'ecriture entiere (400) ;
//   - GET /api/actors/ rend {id, str, type, specific: {str, id}}, n'existe
//     pas avant la v3.10.0 (404) ; ?search= y filtre a la v4.3.5 et n'y est
//     pas declare a la v3.16.3 (`rechercheActeurs`) ;
//   - creer un utilisateur cree son acteur.

export type Appel = {
  method: string;
  /** Chemin sans la requete, ex. /api/evidences/ */
  path: string;
  query: URLSearchParams;
  headers: Record<string, string>;
  /** Corps JSON decode, ou undefined (GET, envoi de fichier). */
  body: Record<string, unknown> | undefined;
  /** Corps tel qu'il est parti, s'il est textuel. */
  brut: string | undefined;
};

export type Objet = Record<string, unknown> & { id: string };

type Panne = {
  method?: string;
  chemin: RegExp;
  status: number;
  /** Corps rendu tel quel ; par defaut un objet JSON vide. */
  corps?: string;
  /** En-tete Location, pour une redirection. */
  location?: string;
  /** Nombre de reponses forcees avant de rendre la main ; par defaut toutes. */
  fois?: number;
};

/** Filtres que l'amont DECLARE sur chaque liste ; tout autre est ignore. */
export const FILTRES: Record<string, string[]> = {
  "/api/folders/": [],
  "/api/evidences/": ["folder"],
  "/api/applied-controls/": ["folder"],
  "/api/findings-assessments/": ["folder"],
  "/api/findings/": ["findings_assessment"],
  "/api/users/": ["email"],
  "/api/actors/": [],
  "/api/risk-matrices/": [],
  "/api/risk-assessments/": ["folder"],
  "/api/risk-scenarios/": ["risk_assessment"],
  "/api/teams/": ["folder"],
  "/api/terminologies/": ["field_path"],
  "/api/filtering-labels/": ["folder"],
  "/api/metrology/metric-definitions/": ["folder"],
  "/api/metrology/metric-instances/": ["folder"],
  "/api/metrology/custom-metric-samples/": [],
  "/api/metrology/dashboards/": ["folder"],
  "/api/metrology/dashboard-widgets/": ["dashboard"],
  "/api/incidents/": ["folder"],
  "/api/assets/": ["folder"],
  "/api/threats/": ["folder"],
  // Encore servies par l'instance : le connecteur ne doit plus les appeler.
  "/api/frameworks/": [],
  "/api/perimeters/": ["folder"],
  "/api/campaigns/": ["folder"],
};

/** Listes dont une ecriture porte un responsable, et le nom du champ. */
const CHAMP_RESPONSABLE: Record<string, "owner" | "owners"> = {
  "/api/evidences/": "owner",
  "/api/applied-controls/": "owner",
  "/api/findings/": "owner",
  "/api/risk-scenarios/": "owner",
  "/api/metrology/metric-instances/": "owner",
  "/api/assets/": "owner",
  "/api/incidents/": "owners",
};

function json(status: number, corps: unknown): Response {
  return new Response(JSON.stringify(corps), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export class FausseInstance {
  /** Tous les appels recus, dans l'ordre. */
  readonly appels: Appel[] = [];
  /** Le jeton que l'instance accepte. */
  jeton: string;
  /** false : instance anterieure a la v3.10.0, sans acteurs. */
  acteurs = true;
  /** false : ?search= est sans effet sur /api/actors/ (cas de la v3.16.3). */
  rechercheActeurs = true;
  /** false : creer un utilisateur est refuse (403). */
  creationUtilisateur = true;
  /** Reponses forcees ; la premiere regle qui correspond l'emporte. */
  pannes: Panne[] = [];

  private readonly listes = new Map<string, Objet[]>();
  private compteur = 0;

  constructor(jeton: string) {
    this.jeton = jeton;
  }

  liste(chemin: string): Objet[] {
    let l = this.listes.get(chemin);
    if (!l) {
      l = [];
      this.listes.set(chemin, l);
    }
    return l;
  }

  /** Pose un objet dans une liste, comme s'il existait deja. */
  ajouter(chemin: string, champs: Record<string, unknown>): Objet {
    this.compteur += 1;
    const prefixe = chemin.replace(/^\/api\//, "").replace(/\W+/g, "-");
    const objet: Objet = { id: `${prefixe}${this.compteur}`, ...champs };
    this.liste(chemin).push(objet);
    return objet;
  }

  /** Un compte de l'instance, avec son acteur si l'instance en a. */
  utilisateur(
    email: string,
    opts: { sansActeur?: boolean } = {},
  ): { userId: string; acteurId: string | null } {
    const user = this.ajouter("/api/users/", { email, is_active: true });
    if (!this.acteurs || opts.sansActeur) {
      return { userId: user.id, acteurId: null };
    }
    const acteur = this.ajouter("/api/actors/", {
      str: email,
      type: "user",
      specific: { str: email, id: user.id },
    });
    return { userId: user.id, acteurId: acteur.id };
  }

  /** Les appels dont la methode et le chemin correspondent. */
  recus(method: string, chemin: string | RegExp): Appel[] {
    return this.appels.filter(
      (a) =>
        a.method === method &&
        (typeof chemin === "string" ? a.path === chemin : chemin.test(a.path)),
    );
  }

  /** A donner au double du `fetch` d'undici. */
  repondre = async (
    url: unknown,
    init?: {
      method?: string;
      headers?: Record<string, string>;
      body?: unknown;
    },
  ): Promise<Response> => {
    const cible = new URL(String(url));
    const method = init?.method ?? "GET";
    const headers: Record<string, string> = {};
    for (const [nom, valeur] of Object.entries(init?.headers ?? {})) {
      headers[nom.toLowerCase()] = valeur;
    }
    const brut = typeof init?.body === "string" ? init.body : undefined;
    let body: Record<string, unknown> | undefined;
    if (brut !== undefined) {
      try {
        body = JSON.parse(brut) as Record<string, unknown>;
      } catch {
        body = undefined;
      }
    }
    const appel: Appel = {
      method,
      path: cible.pathname,
      query: cible.searchParams,
      headers,
      body,
      brut,
    };
    this.appels.push(appel);

    for (const panne of this.pannes) {
      if (panne.method && panne.method !== method) continue;
      if (!panne.chemin.test(appel.path)) continue;
      if (panne.fois !== undefined) {
        if (panne.fois <= 0) continue;
        panne.fois -= 1;
      }
      return new Response(
        panne.location ? null : (panne.corps ?? "{}"),
        panne.location
          ? { status: panne.status, headers: { location: panne.location } }
          : { status: panne.status },
      );
    }

    // La route de connexion par mot de passe n'existe plus (v3.18.3).
    if (appel.path === "/api/iam/login/") {
      return new Response("<h1>Not Found</h1>", { status: 404 });
    }
    if (headers.authorization !== `Token ${this.jeton}`) {
      return json(401, { detail: "Invalid token." });
    }

    const envoi = /^\/api\/evidences\/([^/]+)\/upload\/$/.exec(appel.path);
    if (envoi) return this.deposer(appel, envoi[1]);

    if (appel.path in FILTRES) {
      if (method === "GET") return this.lister(appel);
      if (method === "POST") return this.creer(appel);
      return json(405, { detail: "Method not allowed." });
    }
    const element = /^(.*\/)([^/]+)\/$/.exec(appel.path);
    if (element && element[1] in FILTRES && method === "PATCH") {
      return this.modifier(appel, element[1], element[2]);
    }
    return new Response("<h1>Not Found</h1>", { status: 404 });
  };

  private lister(appel: Appel): Response {
    if (appel.path === "/api/actors/" && !this.acteurs) {
      return new Response("<h1>Not Found</h1>", { status: 404 });
    }
    let objets = [...this.liste(appel.path)];
    for (const filtre of FILTRES[appel.path]) {
      const voulu = appel.query.get(filtre);
      if (voulu !== null) objets = objets.filter((o) => o[filtre] === voulu);
    }
    const recherche = appel.query.get("search");
    if (appel.path === "/api/actors/" && recherche && this.rechercheActeurs) {
      objets = objets.filter((o) =>
        String(o.str).toLowerCase().includes(recherche.toLowerCase()),
      );
    }
    return json(200, {
      count: objets.length,
      next: null,
      previous: null,
      results: objets,
    });
  }

  /** Refus d'un responsable que l'instance ne connait pas, sinon null. */
  private refusResponsable(appel: Appel, chemin: string): Response | null {
    const champ = CHAMP_RESPONSABLE[chemin];
    const valeur = champ ? appel.body?.[champ] : undefined;
    if (valeur === undefined) return null;
    const connus = this.liste(this.acteurs ? "/api/actors/" : "/api/users/");
    const identifiants = Array.isArray(valeur) ? valeur : [valeur];
    for (const identifiant of identifiants) {
      if (!connus.some((o) => o.id === identifiant)) {
        return json(400, {
          [champ]: [
            `Invalid pk "${String(identifiant)}" - object does not exist.`,
          ],
        });
      }
    }
    return null;
  }

  private creer(appel: Appel): Response {
    if (!appel.body) return json(400, { detail: "JSON parse error" });
    if (appel.path === "/api/users/" && !this.creationUtilisateur) {
      return json(403, { detail: "Permission denied." });
    }
    const refus = this.refusResponsable(appel, appel.path);
    if (refus) return refus;
    if (appel.path === "/api/users/") {
      const { userId } = this.utilisateur(String(appel.body.email));
      return json(201, { id: userId, email: appel.body.email });
    }
    return json(201, this.ajouter(appel.path, appel.body));
  }

  private modifier(appel: Appel, chemin: string, id: string): Response {
    const objet = this.liste(chemin).find((o) => o.id === id);
    if (!objet) return json(404, { detail: "Not found." });
    const refus = this.refusResponsable(appel, chemin);
    if (refus) return refus;
    Object.assign(objet, appel.body ?? {});
    return json(200, objet);
  }

  private deposer(appel: Appel, id: string): Response {
    if (appel.method !== "POST") return json(405, { detail: "Not allowed." });
    // L'analyseur de l'amont (FileUploadParser) exige un nom de fichier.
    if (!/filename=/.test(appel.headers["content-disposition"] ?? "")) {
      return json(400, { detail: "Missing filename." });
    }
    const preuve = this.liste("/api/evidences/").find((o) => o.id === id);
    if (!preuve) return json(404, { detail: "Not found." });
    preuve.attachment = appel.headers["content-disposition"];
    return json(200, {});
  }
}

// ---------------------------------------------------------------------------
// La base du produit, reduite a ce que le connecteur lit et ecrit.
// ---------------------------------------------------------------------------

export type Connexion = Record<string, unknown> & {
  id: string;
  tenantId: string;
  baseUrl: string;
  tokenEnc: string | null;
};

export type Run = Record<string, unknown> & {
  id: string;
  tenantId: string;
  framework: string;
  status: string;
  logs: string;
  finishedAt: Date | null;
};

/** Etat de la fausse base ; `vider()` avant chaque test. */
export const base = {
  connexions: new Map<string, Connexion>(),
  runs: [] as Run[],
  /** Groupes du produit, envoyes comme equipes quand l'option est active. */
  groupes: [] as Array<Record<string, unknown>>,
  /** Campagnes d'hameconnage du produit : plus rien ne doit les lire ici. */
  lecturesDesCampagnes: 0,
  vider() {
    this.connexions.clear();
    this.runs.length = 0;
    this.groupes.length = 0;
    this.lecturesDesCampagnes = 0;
  },
};

/** Une connexion telle que le schema la range, options eteintes. */
export function connexion(
  champs: Partial<Connexion> & { tokenEnc: string | null },
): Connexion {
  const c: Connexion = {
    id: "conn-1",
    tenantId: "t1",
    baseUrl: "https://ciso.entreprise.example",
    username: "",
    passwordEnc: "",
    folderName: "Humanix Académie",
    ownerEmail: null,
    verifySSL: true,
    createAppliedControls: false,
    createFindings: false,
    createRiskScenarios: false,
    syncOwnerAsActor: false,
    createIncidents: false,
    pushMetrologySamples: false,
    syncGroupsAsTeams: false,
    syncCampaigns: false,
    enableLiveMode: false,
    lastLiveSyncAt: null,
    lastLiveSyncEvent: null,
    liveSyncCount: 0,
    createWorkforceAsset: false,
    syncThreats: false,
    createDashboard: false,
    lastTestedAt: null,
    lastTestStatus: null,
    lastTestError: null,
    ...champs,
  };
  base.connexions.set(c.tenantId, c);
  return c;
}

function appliquer(cible: Record<string, unknown>, data: object): void {
  for (const [cle, valeur] of Object.entries(data)) {
    const increment =
      valeur && typeof valeur === "object" && "increment" in valeur
        ? (valeur as { increment: number }).increment
        : null;
    cible[cle] = increment === null ? valeur : Number(cible[cle]) + increment;
  }
}

function runsDe(where: {
  tenantId?: string;
  status?: string | { in: string[] };
}): Run[] {
  return base.runs.filter((r) => {
    if (where.tenantId && r.tenantId !== where.tenantId) return false;
    if (typeof where.status === "string") return r.status === where.status;
    if (where.status) return where.status.in.includes(r.status);
    return true;
  });
}

/** A rendre par `vi.mock("@/lib/db")`. */
export const fausseBase = {
  cisoAssistantConnection: {
    findUnique: async (a: { where: { tenantId: string } }) =>
      base.connexions.get(a.where.tenantId) ?? null,
    update: async (a: { where: { tenantId: string }; data: object }) => {
      const c = base.connexions.get(a.where.tenantId);
      if (!c) throw new Error("connexion absente");
      appliquer(c, a.data);
      return c;
    },
    upsert: async (a: {
      where: { tenantId: string };
      create: Record<string, unknown> & { tenantId: string };
      update: object;
    }) => {
      const existante = base.connexions.get(a.where.tenantId);
      if (existante) {
        appliquer(existante, a.update);
        return existante;
      }
      const creee = { id: "conn-1", ...a.create } as Connexion;
      base.connexions.set(creee.tenantId, creee);
      return creee;
    },
    delete: async (a: { where: { tenantId: string } }) => {
      base.connexions.delete(a.where.tenantId);
      return {};
    },
  },
  cisoAssistantSyncRun: {
    create: async (a: {
      data: { tenantId: string; framework: string; status: string };
    }) => {
      const run: Run = {
        id: `run-${base.runs.length + 1}`,
        logs: "",
        startedAt: new Date(),
        finishedAt: null,
        evidencesTotal: 0,
        evidencesOk: 0,
        evidencesFail: 0,
        ...a.data,
      };
      base.runs.push(run);
      return run;
    },
    update: async (a: { where: { id: string }; data: object }) => {
      const run = base.runs.find((r) => r.id === a.where.id);
      if (!run) throw new Error("run absent");
      appliquer(run, a.data);
      return run;
    },
    findUnique: async (a: { where: { id: string } }) =>
      base.runs.find((r) => r.id === a.where.id) ?? null,
    count: async (a: { where: { tenantId?: string; status?: string } }) =>
      runsDe(a.where).length,
    findMany: async (a: {
      where: { tenantId?: string; status?: string | { in: string[] } };
      distinct?: string[];
    }) => {
      const runs = runsDe(a.where);
      if (!a.distinct?.includes("framework")) return runs;
      return runs.filter(
        (r, i) => runs.findIndex((x) => x.framework === r.framework) === i,
      );
    },
  },
  // appendLog : UPDATE ... SET logs = logs || ${ligne} WHERE id = ${runId}
  $executeRaw: async (
    _requete: TemplateStringsArray,
    ...valeurs: unknown[]
  ) => {
    const [ligne, runId] = valeurs;
    const run = base.runs.find((r) => r.id === runId);
    if (!run) throw new Error("run absent");
    run.logs += String(ligne);
    return 1;
  },
  tenant: {
    findUniqueOrThrow: async (a: { where: { id: string } }) => ({
      id: a.where.id,
      name: "Entreprise Exemple",
      createdAt: new Date("2026-01-05T08:00:00.000Z"),
    }),
  },
  group: { findMany: async () => base.groupes },
  phishingCampaign: {
    findMany: async () => {
      base.lecturesDesCampagnes += 1;
      return [
        {
          id: "camp-1",
          title: "Faux colis de décembre",
          template: "colis",
          channel: "EMAIL",
          scheduledAt: new Date("2026-11-20T09:00:00.000Z"),
          sentAt: new Date("2026-11-20T09:00:00.000Z"),
          isActive: true,
          createdAt: new Date("2026-11-18T09:00:00.000Z"),
        },
      ];
    },
  },
};

/** Attend la fin d'une synchronisation lancee sans etre attendue. */
export async function finDuRun(runId: string): Promise<Run> {
  for (let tour = 0; tour < 2000; tour += 1) {
    const run = base.runs.find((r) => r.id === runId);
    if (run && run.status !== "running" && run.finishedAt) {
      // Laisse partir l'ecriture du journal d'audit qui suit.
      await new Promise((r) => setImmediate(r));
      return run;
    }
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`le run ${runId} ne s'est pas termine`);
}
