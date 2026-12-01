// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La VRAIE synchronisation (runCisoSync), contre une instance et une base
// simulees. Ce que ces tests tiennent :
//
//   - la synchronisation se connecte par le jeton range chiffre, sans jamais
//     appeler l'ancienne route de connexion ;
//   - une connexion enregistree sans jeton (avant ce changement : compte et
//     mot de passe) ne tente rien, et le dit ;
//   - un jeton refuse arrete tout avant la premiere ecriture ;
//   - le jeton n'entre jamais dans le journal de synchronisation, ni dans le
//     journal d'audit, ni dans la console : c'est ce journal que la console
//     d'administration diffuse ;
//   - les campagnes d'hameconnage ne sont plus envoyees ;
//   - le responsable est envoye comme acteur, et un acteur introuvable
//     n'empeche pas la synchronisation ;
//   - le seuil du scenario de risque est strict : plus de 30 %.
//
// L'instance est une doublure (instance.test-util.ts) : rien ici ne dit ce
// qu'une instance reelle repond.

import { randomBytes } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as dnsPromises from "node:dns/promises";
import { fetch as fetchUndici } from "undici";
import type { CisoBundle, CisoEvidence } from "./build-bundle";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(),
}));
vi.mock("@/lib/db", async () => ({
  db: (await import("./instance.test-util")).fausseBase,
}));
const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
}));
const bundle = vi.fn();
vi.mock("./build-bundle", () => ({
  buildCisoBundle: (...a: unknown[]) => bundle(...a),
}));
const pdf = vi.fn();
vi.mock("./evidence-pdf", () => ({
  renderSignedEvidencePdf: (...a: unknown[]) => pdf(...a),
}));
vi.mock("./pdf-signing", () => ({
  getCurrentPublicKeyPem: () => ({
    pem: "",
    fingerprint: "SHA256:essai-essai-essai-essai",
    ephemeral: false,
  }),
}));
vi.mock("@/lib/grc-metrics", () => ({
  computeGrcMetrics: async () => ({
    tenantScore: 0.62,
    completionRate: 0.5,
    phishingReportRate: 0.4,
  }),
}));

import { TOKEN_MASK, TOKEN_REQUIRED_MESSAGE } from "./client";
import { encryptCisoToken } from "./encryption";
import {
  FausseInstance,
  base,
  connexion,
  finDuRun,
  type Run,
} from "./instance.test-util";
import { runCisoSync } from "./sync";

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

// Valeurs d'essai tirees au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");
const RSSI = "rssi@entreprise.example";
const ADMIN = {
  userId: "u1",
  email: "admin@entreprise.example",
  role: "ADMIN",
};

/** Listes de l'instance dont une ecriture peut porter un responsable. */
const LISTES_A_RESPONSABLE = [
  "/api/evidences/",
  "/api/applied-controls/",
  "/api/findings/",
  "/api/risk-scenarios/",
  "/api/metrology/metric-instances/",
  "/api/incidents/",
  "/api/assets/",
];
const TOUTES_LES_OPTIONS = {
  createAppliedControls: true,
  createFindings: true,
  createRiskScenarios: true,
  createIncidents: true,
  pushMetrologySamples: true,
  createWorkforceAsset: true,
  syncThreats: true,
  createDashboard: true,
  syncGroupsAsTeams: true,
};

function preuve(ref: string, status: CisoEvidence["status"]): CisoEvidence {
  return {
    control_ref: ref,
    control_name: `Contrôle ${ref}`,
    category: "Personnes",
    status,
    ...(status !== "not_assessed" && {
      score: status === "compliant" ? 0.9 : status === "partial" ? 0.5 : 0.1,
    }),
    artifacts: [],
  };
}

/** Un lot de preuves : `nc` non conformes, `partiels` partielles, le reste conforme. */
function lot(total: number, nc: number, partiels: number): CisoBundle {
  const evidences = Array.from({ length: total }, (_, i) =>
    preuve(
      `C.${i + 1}`,
      i < nc ? "non_compliant" : i < nc + partiels ? "partial" : "compliant",
    ),
  );
  return {
    version: "1.0",
    format: "ciso-assistant-v1",
    tenant: { id: "t1", name: "Entreprise Exemple" },
    framework: { ref: "NIS2", title: "NIS2", publisher: "UE", url: "" },
    generated_at: "2026-12-01T10:00:00.000Z",
    summary: {
      total_controls: total,
      assessed_controls: total,
      compliant: total - nc - partiels,
      partial: partiels,
      non_compliant: nc,
    },
    evidences,
    out_of_scope: [],
    meta: { tenant_id: "t1", humanix_version: "v1.0", docs: "" },
  };
}

let instance: FausseInstance;
let consoles: ReturnType<typeof vi.spyOn>[];

async function synchroniser(): Promise<Run> {
  const { runId } = await runCisoSync({
    tenantId: "t1",
    framework: "NIS2",
    triggeredBy: ADMIN.userId,
    actor: ADMIN,
  });
  return finDuRun(runId);
}

/** Tout ce qui a ete ecrit hors du produit : journal, audit, console. */
function toutCeQuiEstEcrit(run: Run): string {
  return [
    run.logs,
    JSON.stringify(audit.mock.calls),
    consoles
      .flatMap((c) => c.mock.calls)
      .flat()
      .map((v) => (v instanceof Error ? `${v.message} ${v.stack}` : String(v)))
      .join("\n"),
  ].join("\n");
}

/** Les ecritures recues sur les listes a responsable. */
function ecrituresAResponsable() {
  return instance.appels.filter(
    (a) =>
      (a.method === "POST" || a.method === "PATCH") &&
      LISTES_A_RESPONSABLE.some((l) => a.path.startsWith(l)) &&
      !a.path.endsWith("/upload/"),
  );
}

const AUTH_SECRET_INITIAL = process.env.AUTH_SECRET;
beforeAll(() => {
  process.env.AUTH_SECRET = randomBytes(24).toString("hex");
});
afterAll(() => {
  if (AUTH_SECRET_INITIAL === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = AUTH_SECRET_INITIAL;
});

beforeEach(() => {
  vi.restoreAllMocks();
  base.vider();
  audit.mockReset();
  bundle.mockReset();
  bundle.mockResolvedValue(lot(7, 1, 1));
  pdf.mockReset();
  pdf.mockResolvedValue({
    pdf: Buffer.from("%PDF-1.7 essai"),
    signature: { signature: "signature-d-essai" },
  });
  mockLookup.mockReset();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  instance = new FausseInstance(JETON);
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(instance.repondre as never);
  consoles = [
    vi.spyOn(console, "error").mockImplementation(() => {}),
    vi.spyOn(console, "warn").mockImplementation(() => {}),
    vi.spyOn(console, "log").mockImplementation(() => {}),
  ];
});

describe("synchronisation par jeton", () => {
  it("se connecte par le jeton range chiffre, et ecrit les preuves", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run).toMatchObject({ evidencesTotal: 7, evidencesOk: 7 });
    expect(instance.liste("/api/evidences/")).toHaveLength(7);
    for (const appel of instance.appels) {
      expect(appel.headers.authorization, appel.path).toBe(`Token ${JETON}`);
    }
    expect(run.logs).toContain(
      "[INFO] Connexion par jeton d'accès personnel : https://ciso.entreprise.example",
    );
    expect(run.logs).toContain("[OK] Jeton accepté");
    expect(run.logs).not.toMatch(/Knox|Login/);
  });

  it("n'appelle jamais l'ancienne route de connexion", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), ...TOUTES_LES_OPTIONS });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });

    await synchroniser();

    expect(instance.appels.length).toBeGreaterThan(30);
    for (const appel of instance.appels) {
      expect(appel.path).not.toContain("/api/iam/");
      expect(appel.brut ?? "").not.toMatch(/"(password|username)"/);
    }
    expect(instance.appels[0]).toMatchObject({
      method: "GET",
      path: "/api/folders/",
    });
  });

  it("un jeton refuse arrete tout avant la premiere ecriture, et le journal dit quoi faire", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), ...TOUTES_LES_OPTIONS });
    // Le jeton a expire, ou a ete revoque dans CISO Assistant.
    instance.jeton = randomBytes(32).toString("hex");

    const run = await synchroniser();

    expect(run.status).toBe("failed");
    expect(run.logs).toContain(
      "[FAIL] Erreur fatale (auth_failed) : Jeton refusé, expiré ou révoqué " +
        "(HTTP 401) : créez-en un nouveau dans CISO Assistant et " +
        "enregistrez-le dans la configuration de la connexion.",
    );
    expect(instance.appels.map((a) => `${a.method} ${a.path}`)).toEqual([
      "GET /api/folders/",
    ]);
    const echec = audit.mock.calls.map((c) => c[0]).at(-1);
    expect(echec).toMatchObject({
      action: "CISO_SYNC_FAILED",
      metadata: { reason: "auth_failed" },
    });
  });
});

describe("connexion enregistree sans jeton (ancienne connexion par mot de passe)", () => {
  beforeEach(() => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      // Chiffre comme l'etait le mot de passe : il ne doit plus etre relu.
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
      lastTestStatus: "ok",
      ...TOUTES_LES_OPTIONS,
    });
  });

  it("ne tente rien : ni resolution, ni requete, ni lecture des donnees", async () => {
    const run = await synchroniser();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockLookup).not.toHaveBeenCalled();
    expect(bundle).not.toHaveBeenCalled();
    expect(pdf).not.toHaveBeenCalled();
    expect(run.status).toBe("failed");
    expect(run.finishedAt).toBeInstanceOf(Date);
  });

  it("le journal dit, en une ligne, ce qu'il faut faire", async () => {
    const run = await synchroniser();

    expect(TOKEN_REQUIRED_MESSAGE).toBe(
      "Connexion à reconfigurer : jeton d'accès personnel requis.",
    );
    const lignes = run.logs.split("\n").filter(Boolean);
    expect(lignes).toHaveLength(1);
    expect(lignes[0]).toMatch(
      /^\d\d:\d\d:\d\d \[FAIL\] Connexion à reconfigurer : jeton d'accès personnel requis\.$/,
    );
    expect(audit.mock.calls.map((c) => c[0].action)).toEqual([
      "CISO_SYNC_STARTED",
      "CISO_SYNC_FAILED",
    ]);
    expect(audit.mock.calls[1][0]).toMatchObject({
      outcome: "FAILURE",
      metadata: { framework: "NIS2", reason: "auth_failed" },
    });
    expect(audit.mock.calls[1][0].message).toContain(TOKEN_REQUIRED_MESSAGE);
  });
});

describe("le jeton n'entre dans aucun journal", () => {
  // L'instance, ou un mandataire devant elle, recopie la requete dans sa
  // reponse d'erreur. Ces reponses sont citees dans le journal.
  const echo = () =>
    `{"detail":"refuse","recu":"Authorization: Token ${JETON}"}`;

  it("quand l'instance le recopie dans ses refus", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), ...TOUTES_LES_OPTIONS });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });
    instance.pannes.push(
      // Une preuve refusee sur sept : la ligne FAIL cite le corps.
      {
        method: "POST",
        chemin: /^\/api\/evidences\/$/,
        status: 400,
        corps: echo(),
        fois: 1,
      },
      { chemin: /\/upload\/$/, status: 500, corps: echo() },
      {
        method: "POST",
        chemin: /^\/api\/threats\/$/,
        status: 400,
        corps: echo(),
      },
      {
        method: "POST",
        chemin: /^\/api\/assets\/$/,
        status: 400,
        corps: echo(),
      },
      { chemin: /metric-definitions/, status: 403, corps: echo() },
      { chemin: /risk-scenarios/, status: 400, corps: echo() },
    );

    const run = await synchroniser();

    expect(run.status).toBe("partial");
    const ecrit = toutCeQuiEstEcrit(run);
    expect(ecrit).not.toContain(JETON);
    // Temoin : les corps de l'instance sont bien cites, masques.
    expect(run.logs.split(TOKEN_MASK).length).toBeGreaterThan(5);
    expect(run.logs).toMatch(/\[FAIL\] C\.1 : HTTP 400 .*\[jeton masqué\]/);
    expect(run.logs).toMatch(/PDF non attaché pour C\.2 : HTTP 500/);
  });

  it("quand l'echec est fatal et que l'instance le recopie", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });
    instance.pannes.push({
      method: "POST",
      chemin: /^\/api\/folders\/$/,
      status: 400,
      corps: echo(),
    });

    const run = await synchroniser();

    expect(run.status).toBe("failed");
    const ecrit = toutCeQuiEstEcrit(run);
    expect(ecrit).not.toContain(JETON);
    expect(run.logs).toContain(TOKEN_MASK);
    expect(JSON.stringify(audit.mock.calls)).toContain(TOKEN_MASK);
  });

  it("quand l'erreur ne vient pas du client : une ligne de journal est toujours masquee", async () => {
    // Seconde barriere, dans la synchronisation elle-meme : quelle que soit
    // l'origine d'un message, la ligne ecrite ne porte pas le jeton.
    connexion({ tokenEnc: encryptCisoToken(JETON) });
    pdf.mockRejectedValue(new Error(`rendu impossible (${JETON})`));

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run.logs).toContain(`rendu impossible (${TOKEN_MASK})`);
    expect(toutCeQuiEstEcrit(run)).not.toContain(JETON);
  });

  it("ni entier ni par morceaux dans l'echec fatal et son entree d'audit", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });
    // L'entree d'audit borne le message a 200 caracteres : le jeton est a
    // cheval sur la borne.
    bundle.mockRejectedValue(new Error(`${"x".repeat(170)}${JETON} fin`));

    const run = await synchroniser();

    expect(run.status).toBe("failed");
    const ecrit = toutCeQuiEstEcrit(run);
    expect(ecrit).not.toContain(JETON);
    expect(ecrit).not.toContain(JETON.slice(0, 8));
    expect(run.logs).toContain(TOKEN_MASK);
  });
});

describe("les campagnes d'hameconnage ne sont plus envoyees", () => {
  it("meme avec l'ancienne option encore cochee en base", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      syncCampaigns: true,
      ...TOUTES_LES_OPTIONS,
    });
    // Tout ce qu'il fallait pour que l'ancien code cree une campagne.
    instance.ajouter("/api/frameworks/", { name: "ISO 27001:2022" });
    instance.ajouter("/api/frameworks/", { name: "RGPD" });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });

    const run = await synchroniser();

    expect(run.status).toBe("success");
    for (const chemin of [
      "/api/campaigns/",
      "/api/perimeters/",
      "/api/frameworks/",
    ]) {
      expect(
        instance.appels.filter((a) => a.path.startsWith(chemin)),
        chemin,
      ).toEqual([]);
    }
    expect(instance.liste("/api/campaigns/")).toEqual([]);
    expect(instance.liste("/api/perimeters/")).toEqual([]);
    // Les campagnes du produit ne sont meme plus lues pour cela.
    expect(base.lecturesDesCampagnes).toBe(0);
    expect(run.logs).not.toMatch(/campa/i);
  });
});

describe("le responsable est envoye comme acteur", () => {
  it("chaque ecriture porte l'acteur, et l'instance les accepte toutes", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      ownerEmail: RSSI,
      syncOwnerAsActor: true,
      ...TOUTES_LES_OPTIONS,
    });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });
    const { userId, acteurId } = instance.utilisateur(RSSI);

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run.logs).toContain(`[OK] Responsable ${RSSI} → acteur ${acteurId}`);
    const ecritures = ecrituresAResponsable().filter(
      (a) => a.method === "POST",
    );
    // Sept preuves, un controle applique, deux constats, un scenario de
    // risque, un incident, un actif, six instances de metrique.
    expect(ecritures).toHaveLength(19);
    for (const e of ecritures) {
      const responsable = e.body?.owner ?? e.body?.owners;
      expect(responsable, e.path).toEqual([acteurId]);
      expect(JSON.stringify(e.body)).not.toContain(userId);
    }
    // Aucune ecriture refusee pour son responsable.
    expect(run.logs).not.toMatch(/Invalid pk/);
    expect(instance.liste("/api/incidents/")[0].owners).toEqual([acteurId]);
  });

  it("instance sans acteurs (avant la v3.10.0) : l'utilisateur, et le journal le dit", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      ownerEmail: RSSI,
      syncOwnerAsActor: true,
    });
    instance.acteurs = false;
    const { userId } = instance.utilisateur(RSSI);

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run.logs).toContain(
      `[OK] Responsable ${RSSI} → utilisateur ${userId}`,
    );
    expect(run.logs).toContain("3.10.0");
    for (const e of ecrituresAResponsable()) {
      expect(e.body?.owner).toEqual([userId]);
    }
  });

  it("acteur introuvable : aucun responsable envoye, un avertissement, et la synchronisation aboutit", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      ownerEmail: RSSI,
      syncOwnerAsActor: true,
      ...TOUTES_LES_OPTIONS,
    });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });
    instance.utilisateur(RSSI, { sansActeur: true });

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run).toMatchObject({ evidencesOk: 7, evidencesFail: 0 });
    const avertissement = run.logs
      .split("\n")
      .find((l) => l.includes("[WARN] Responsable"));
    expect(avertissement).toContain(`Responsable ${RSSI} non affecté`);
    expect(avertissement).toContain("aucun acteur");
    expect(avertissement).toContain("sans responsable");
    expect(ecrituresAResponsable().length).toBeGreaterThan(15);
    for (const e of ecrituresAResponsable()) {
      expect(e.body, e.path).not.toHaveProperty("owner");
      expect(e.body, e.path).not.toHaveProperty("owners");
    }
  });

  it("GET /api/actors/ en panne : meme prudence, la synchronisation aboutit", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      ownerEmail: RSSI,
      syncOwnerAsActor: true,
    });
    instance.utilisateur(RSSI);
    instance.pannes.push({ chemin: /^\/api\/actors\/$/, status: 500 });

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(run.logs).toMatch(/\[WARN\] Responsable .* non affecté/);
    for (const e of ecrituresAResponsable()) {
      expect(e.body).not.toHaveProperty("owner");
    }
  });

  it.each([
    ["option eteinte", { ownerEmail: RSSI, syncOwnerAsActor: false }],
    ["pas d'adresse", { ownerEmail: null, syncOwnerAsActor: true }],
  ])("%s : ni recherche, ni responsable", async (_nom, champs) => {
    connexion({ tokenEnc: encryptCisoToken(JETON), ...champs });
    instance.utilisateur(RSSI);

    const run = await synchroniser();

    expect(run.status).toBe("success");
    expect(instance.recus("GET", "/api/users/")).toEqual([]);
    expect(instance.recus("GET", "/api/actors/")).toEqual([]);
    for (const e of ecrituresAResponsable()) {
      expect(e.body).not.toHaveProperty("owner");
    }
  });
});

describe("le scenario de risque : plus de 30 %, pas 30 %", () => {
  beforeEach(() => {
    connexion({ tokenEnc: encryptCisoToken(JETON), createRiskScenarios: true });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });
  });

  it("a 30 % tout juste, le declencheur « plus de 30 % » ne joue pas", async () => {
    bundle.mockResolvedValue(lot(10, 3, 0));

    const run = await synchroniser();

    expect(run.logs).not.toContain(">30% du panel");
    // Trois controles affaiblis : c'est le declenchement precoce qui joue.
    expect(run.logs).toContain("3 contrôles affaiblis (déclenchement précoce)");
  });

  it("au-dela de 30 %, il joue", async () => {
    bundle.mockResolvedValue(lot(10, 4, 0));

    const run = await synchroniser();

    expect(run.logs).toContain("4/10 contrôles non conformes (>30% du panel)");
  });
});

describe("le client retrouve lui-meme ce que l'instance ne filtre pas", () => {
  it("deux synchronisations ne dedoublent ni les menaces ni les etiquettes", async () => {
    // ?ref_id= et ?label= ne sont pas des filtres de l'amont : la liste
    // revient entiere, avec ce que d'autres y ont range.
    connexion({ tokenEnc: encryptCisoToken(JETON), syncThreats: true });
    instance.ajouter("/api/filtering-labels/", { label: "autre-outil" });
    instance.ajouter("/api/filtering-labels/", { label: "production" });

    await synchroniser();
    const menaces = instance.liste("/api/threats/").length;
    const etiquettes = instance.liste("/api/filtering-labels/").length;
    await synchroniser();

    expect(menaces).toBeGreaterThan(10);
    expect(instance.liste("/api/threats/")).toHaveLength(menaces);
    expect(etiquettes).toBe(5);
    expect(instance.liste("/api/filtering-labels/")).toHaveLength(5);
    // La seconde fois, chaque menace est mise a jour, aucune n'est creee.
    expect(instance.recus("POST", "/api/threats/")).toHaveLength(menaces);
    expect(instance.recus("PATCH", /^\/api\/threats\//)).toHaveLength(menaces);
  });
});
