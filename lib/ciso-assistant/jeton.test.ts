// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Connexion a CISO Assistant par jeton d'acces personnel, et rien d'autre.
//
// La route POST /api/iam/login/ n'existe plus en amont depuis la v3.18.3 :
// tout le connecteur commencait par elle. Le client n'emploie plus que le
// jeton, envoye tel quel dans « Authorization: Token <jeton> ».
//
// Ce que ces tests tiennent :
//   - le jeton part tel quel, dans chaque requete, et aucun appel ne vise
//     l'ancienne route ni ne porte de compte ou de mot de passe ;
//   - le test de connexion distingue un jeton refuse, une instance
//     injoignable et une reponse inattendue ;
//   - le jeton ne sort jamais du client : ni dans un message d'erreur, ni
//     dans un resultat, ni dans la console, meme quand l'instance le recopie
//     dans sa reponse.
//
// L'instance est une doublure (instance.test-util.ts) : rien ici ne dit ce
// qu'une instance reelle repond.

import { randomBytes } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as dnsPromises from "node:dns/promises";
import { fetch as fetchUndici } from "undici";
import {
  CisoAssistantClient,
  CisoError,
  TOKEN_MASK,
  TOKEN_REQUIRED_MESSAGE,
  maskToken,
  testCisoConnection,
} from "./client";
import * as chiffrement from "./encryption";
import { FausseInstance } from "./instance.test-util";
import type { CisoEvidence } from "./build-bundle";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
// Le client prend le `fetch` d'undici, pas celui du global : c'est lui qu'on
// double (voir client.test.ts).
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(),
}));

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

// Valeurs d'essai tirees au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");
const BASE = "https://ciso.entreprise.example";
const conn = {
  baseUrl: BASE,
  token: JETON,
  folderName: "Humanix Académie",
  verifySSL: true,
};

const AUDIT = {
  ownerEmail: null,
  coverageStart: "2026-01-01T00:00:00.000Z",
  coverageEnd: "2026-12-01T00:00:00.000Z",
  contentVersion: "1.18.0",
  expiryDate: "2027-12-01",
};

const PREUVE: CisoEvidence = {
  control_ref: "A.6.3",
  control_name: "Sensibilisation",
  category: "Personnes",
  status: "compliant",
  score: 0.73,
  artifacts: [],
};

let instance: FausseInstance;
const AUTH_SECRET_INITIAL = process.env.AUTH_SECRET;

beforeAll(() => {
  process.env.AUTH_SECRET = randomBytes(24).toString("hex");
});
afterAll(() => {
  if (AUTH_SECRET_INITIAL === undefined) delete process.env.AUTH_SECRET;
  else process.env.AUTH_SECRET = AUTH_SECRET_INITIAL;
});

beforeEach(() => {
  mockLookup.mockReset();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  instance = new FausseInstance(JETON);
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(instance.repondre as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("le jeton est range chiffre", () => {
  it("se chiffre et se relit, sous la forme iv:chiffre en base64url", () => {
    const range = chiffrement.encryptCisoToken(JETON);
    expect(range).not.toContain(JETON);
    expect(range).toMatch(/^[A-Za-z0-9_-]{16}:[A-Za-z0-9_-]+$/);
    expect(chiffrement.decryptCisoToken(range)).toBe(JETON);
    // Un vecteur d'initialisation par chiffrement : jamais deux fois le meme.
    expect(chiffrement.encryptCisoToken(JETON)).not.toBe(range);
  });

  it("refuse un jeton vide et un chiffre retouche", () => {
    expect(() => chiffrement.encryptCisoToken("")).toThrow();
    const range = chiffrement.encryptCisoToken(JETON);
    const [iv, corps] = range.split(":");
    const retouche = `${iv}:${corps.slice(0, -2)}${corps.endsWith("AA") ? "BB" : "AA"}`;
    expect(() => chiffrement.decryptCisoToken(retouche)).toThrow();
  });

  it("readCisoToken rend le jeton, ou rien quand la connexion n'en a pas", () => {
    const tokenEnc = chiffrement.encryptCisoToken(JETON);
    expect(chiffrement.readCisoToken({ tokenEnc })).toBe(JETON);
    expect(chiffrement.readCisoToken({ tokenEnc: null })).toBeNull();
    // Un ancien mot de passe encore en base ne tient pas lieu de jeton.
    const ancienne = {
      tokenEnc: null,
      passwordEnc: chiffrement.encryptCisoToken("ancien-mot-de-passe"),
    };
    expect(chiffrement.readCisoToken(ancienne)).toBeNull();
  });

  it("plus rien ne chiffre ni ne relit un mot de passe", () => {
    expect(Object.keys(chiffrement).sort()).toEqual([
      "decryptCisoToken",
      "encryptCisoToken",
      "readCisoToken",
    ]);
  });
});

describe("le jeton part tel quel, et rien d'autre", () => {
  it("chaque requete porte « Authorization: Token <jeton> »", async () => {
    const client = new CisoAssistantClient(conn);
    await client.ensureFolder();
    await client.loadExistingEvidences();
    const r = await client.upsertEvidence(PREUVE, "https://h.example", AUDIT);
    expect(r.ok).toBe(true);
    if (r.ok) {
      await client.uploadAttachment(r.id, "preuve.pdf", Buffer.from("%PDF"));
    }
    expect(instance.appels.length).toBeGreaterThanOrEqual(5);
    for (const appel of instance.appels) {
      expect(appel.headers.authorization, appel.path).toBe(`Token ${JETON}`);
    }
    // Le depot du fichier passe par le meme envoi que le reste.
    expect(instance.recus("POST", /\/upload\/$/)).toHaveLength(1);
  });

  it("aucun appel ne vise l'ancienne route de connexion, aucun ne porte de compte ni de mot de passe", async () => {
    const client = new CisoAssistantClient(conn);
    await client.ensureFolder();
    await client.loadExistingEvidences();
    await client.upsertEvidence(PREUVE, "https://h.example", AUDIT);
    for (const appel of instance.appels) {
      expect(appel.path).not.toContain("/api/iam/");
      expect(appel.brut ?? "").not.toMatch(/password|username/i);
    }
    // La premiere requete est deja un appel authentifie de l'API.
    expect(instance.appels[0]).toMatchObject({
      method: "GET",
      path: "/api/folders/",
    });
    expect("login" in client).toBe(false);
  });

  it("sans jeton, le client ne se construit pas et rien ne part", () => {
    for (const token of ["", "   "]) {
      let erreur: unknown;
      try {
        new CisoAssistantClient({ ...conn, token });
      } catch (e) {
        erreur = e;
      }
      expect(erreur).toBeInstanceOf(CisoError);
      expect((erreur as CisoError).reason).toBe("auth_failed");
      expect((erreur as CisoError).message).toBe(TOKEN_REQUIRED_MESSAGE);
    }
    expect(TOKEN_REQUIRED_MESSAGE).toBe(
      "Connexion à reconfigurer : jeton d'accès personnel requis.",
    );
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("testCisoConnection : trois echecs distincts", () => {
  it("temoin : un jeton accepte, le dossier et le nombre de preuves", async () => {
    const dossier = instance.ajouter("/api/folders/", {
      name: "Humanix Académie",
    });
    instance.ajouter("/api/evidences/", { name: "une", folder: dossier.id });
    instance.ajouter("/api/evidences/", { name: "autre", folder: "ailleurs" });

    expect(await testCisoConnection(conn)).toEqual({
      ok: true,
      folderId: dossier.id,
      existingEvidences: 1,
    });
    // Deux lectures, celles que toute synchronisation fait de toute facon.
    expect(instance.appels.map((a) => `${a.method} ${a.path}`)).toEqual([
      "GET /api/folders/",
      "GET /api/evidences/",
    ]);
  });

  it.each([401, 403])(
    "HTTP %i : jeton refuse, et le message dit quoi faire",
    async (status) => {
      instance.pannes.push({
        chemin: /^\/api\/folders\/$/,
        status,
        corps: '{"detail":"Invalid token."}',
      });
      const r = await testCisoConnection(conn);
      expect(r).toEqual({
        ok: false,
        reason: "auth_failed",
        error:
          `Jeton refusé, expiré ou révoqué (HTTP ${status}) : créez-en un ` +
          "nouveau dans CISO Assistant et enregistrez-le dans la " +
          "configuration de la connexion." +
          // Sur l'offre hebergee, un 403 peut venir d'une adresse non
          // autorisee : le message le dit, pour ce code seulement.
          (status === 403
            ? " Sur l'offre hébergée par l'éditeur, un refus 403 peut aussi " +
              "venir d'une adresse non autorisée (« Settings », « Infrastructure »)."
            : ""),
      });
      // On s'arrete la : rien n'est ecrit avec un jeton refuse.
      expect(instance.appels).toHaveLength(1);
    },
  );

  it("un jeton que l'instance ne connait pas est refuse (401 de la doublure)", async () => {
    const r = await testCisoConnection({
      ...conn,
      token: randomBytes(32).toString("hex"),
    });
    expect(r).toMatchObject({ ok: false, reason: "auth_failed" });
  });

  it("instance injoignable : connexion refusee par le reseau", async () => {
    fetchSpy.mockRejectedValue(
      Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("connect ECONNREFUSED 93.184.216.34"), {
          code: "ECONNREFUSED",
        }),
      }),
    );
    const r = await testCisoConnection(conn);
    expect(r).toMatchObject({ ok: false, reason: "unreachable" });
    if (!r.ok) expect(r.error).toContain("ECONNREFUSED");
  });

  it("instance injoignable : certificat refuse, et le message dit pourquoi", async () => {
    // Etait classe « schema incompatible » : la connexion ne s'etablit pas.
    fetchSpy.mockRejectedValue(
      Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("self-signed certificate"), {
          code: "DEPTH_ZERO_SELF_SIGNED_CERT",
        }),
      }),
    );
    const r = await testCisoConnection(conn);
    expect(r).toMatchObject({ ok: false, reason: "unreachable" });
    if (!r.ok) expect(r.error).toContain("self-signed certificate");
  });

  it("instance injoignable : le nom d'hote ne se resout pas", async () => {
    mockLookup.mockRejectedValue(new Error("getaddrinfo ENOTFOUND"));
    const r = await testCisoConnection(conn);
    expect(r).toMatchObject({ ok: false, reason: "unreachable" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([404, 500, 502])(
    "reponse inattendue : HTTP %i sur le premier appel",
    async (status) => {
      instance.pannes.push({ chemin: /^\/api\/folders\/$/, status });
      const r = await testCisoConnection(conn);
      expect(r).toEqual({
        ok: false,
        reason: "schema_error",
        error:
          `Réponse inattendue de l'instance : HTTP ${status} sur ` +
          "GET /api/folders/. Vérifiez « URL de base ».",
      });
    },
  );

  it("reponse inattendue : une page HTML au lieu de l'API", async () => {
    instance.pannes.push({
      chemin: /^\/api\/folders\/$/,
      status: 200,
      corps: "<!DOCTYPE html><title>Connexion</title>",
    });
    const r = await testCisoConnection(conn);
    expect(r).toEqual({
      ok: false,
      reason: "schema_error",
      error:
        "Réponse inattendue de l'instance : GET /api/folders/ a rendu autre " +
        "chose que du JSON (HTTP 200). Vérifiez « URL de base ».",
    });
    // Surtout pas de creation de dossier a l'aveugle.
    expect(instance.recus("POST", "/api/folders/")).toHaveLength(0);
  });

  it("reponse inattendue : du JSON qui n'est pas une liste", async () => {
    instance.pannes.push({
      chemin: /^\/api\/folders\/$/,
      status: 200,
      corps: '{"detail":"ok"}',
    });
    const r = await testCisoConnection(conn);
    expect(r).toMatchObject({ ok: false, reason: "schema_error" });
    if (!r.ok) expect(r.error).toContain("ne rend pas de liste");
    expect(instance.recus("POST", "/api/folders/")).toHaveLength(0);
  });

  it("une connexion sans jeton n'appelle rien : a reconfigurer", async () => {
    const r = await testCisoConnection({ ...conn, token: "" });
    expect(r).toEqual({
      ok: false,
      reason: "auth_failed",
      error: TOKEN_REQUIRED_MESSAGE,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockLookup).not.toHaveBeenCalled();
  });
});

describe("maskToken", () => {
  it("remplace chaque occurrence du jeton, forme encodee comprise", () => {
    expect(maskToken(`a ${JETON} b ${JETON}`, JETON)).toBe(
      `a ${TOKEN_MASK} b ${TOKEN_MASK}`,
    );
    const special = "ab+cd/ef=";
    expect(
      maskToken(`?t=${encodeURIComponent(special)} et ${special}`, special),
    ).toBe(`?t=${TOKEN_MASK} et ${TOKEN_MASK}`);
    expect(TOKEN_MASK).toBe("[jeton masqué]");
  });

  it("laisse le texte intact sans jeton, et ne masque rien d'autre", () => {
    expect(maskToken("rien a cacher", JETON)).toBe("rien a cacher");
    expect(maskToken("texte", "")).toBe("texte");
    expect(maskToken("texte", null)).toBe("texte");
  });
});

describe("le jeton ne sort jamais du client", () => {
  // L'instance, ou un mandataire devant elle, recopie la requete dans sa
  // reponse : page de diagnostic, erreur detaillee, journal renvoye.
  const ECHO = `{"detail":"refuse","recu":"Authorization: Token ${JETON}"}`;

  it("ni dans le resultat du test de connexion (jeton refuse)", async () => {
    instance.pannes.push({ chemin: /folders/, status: 401, corps: ECHO });
    const r = await testCisoConnection(conn);
    expect(JSON.stringify(r)).not.toContain(JETON);
  });

  it("ni quand la reponse inattendue est celle qui le recopie", async () => {
    instance.pannes.push({
      chemin: /folders/,
      status: 200,
      corps: `<p>${JETON}`,
    });
    const r = await testCisoConnection(conn);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(JETON);

    instance.pannes.length = 0;
    instance.ajouter("/api/folders/", { name: "Humanix Académie" });
    instance.pannes.push({ chemin: /evidences/, status: 500, corps: ECHO });
    const r2 = await testCisoConnection(conn);
    // Le jeton etait accepte : c'est la seconde lecture qui surprend.
    expect(r2).toEqual({
      ok: false,
      reason: "schema_error",
      error:
        "Réponse inattendue de l'instance : HTTP 500 sur GET /api/evidences/.",
    });
  });

  it("ni dans une valeur que l'instance rendrait a la place d'un identifiant", async () => {
    // L'identifiant du dossier est rendu au navigateur par le test de
    // connexion, et ecrit au journal d'audit : une reponse JSON est masquee
    // avant d'etre analysee, pas seulement un corps d'erreur.
    instance.ajouter("/api/folders/", {
      name: "Humanix Académie",
      id: `dossier-${JETON}`,
    });
    const r = await testCisoConnection(conn);
    expect(r).toMatchObject({ ok: true, folderId: `dossier-${TOKEN_MASK}` });
    expect(JSON.stringify(r)).not.toContain(JETON);
  });

  it("ni dans l'erreur d'une preuve refusee, que le journal recopie", async () => {
    const client = new CisoAssistantClient(conn);
    await client.ensureFolder();
    await client.loadExistingEvidences();
    instance.pannes.push({
      method: "POST",
      chemin: /^\/api\/evidences\/$/,
      status: 400,
      corps: ECHO,
    });
    const r = await client.upsertEvidence(PREUVE, "https://h.example", AUDIT);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(JETON);
    // Temoin : c'est bien le corps de l'instance qui est rendu, masque.
    expect(JSON.stringify(r)).toContain(TOKEN_MASK);
  });

  it("ni par morceaux : le masque passe avant la troncature", async () => {
    // Les messages sont bornes (200 ou 300 caracteres). Un jeton a cheval
    // sur la borne ne serait plus reconnu s'il etait coupe avant d'etre
    // masque : ses premiers caracteres resteraient dans le message.
    const client = new CisoAssistantClient(conn);
    await client.ensureFolder();
    await client.loadExistingEvidences();
    for (const avant of [270, 290]) {
      instance.pannes.length = 0;
      instance.pannes.push({
        method: "POST",
        chemin: /^\/api\/evidences\/$/,
        status: 400,
        corps: `${"x".repeat(avant)}${JETON} fin`,
      });
      const r = await client.upsertEvidence(
        { ...PREUVE, control_ref: `A.${avant}` },
        "https://h.example",
        AUDIT,
      );
      const texte = JSON.stringify(r);
      expect(texte).not.toContain(JETON.slice(0, 8));
    }
  });

  it("ni dans l'erreur d'un depot de fichier refuse", async () => {
    const client = new CisoAssistantClient(conn);
    instance.pannes.push({ chemin: /upload/, status: 500, corps: ECHO });
    const r = await client.uploadAttachment("ev-1", "p.pdf", Buffer.from("x"));
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(JETON);
    expect(JSON.stringify(r)).toContain(TOKEN_MASK);
  });

  it("ni par morceaux dans l'erreur d'un depot de fichier", async () => {
    const client = new CisoAssistantClient(conn);
    for (const avant of [270, 290]) {
      instance.pannes.length = 0;
      instance.pannes.push({
        chemin: /upload/,
        status: 500,
        corps: `${"x".repeat(avant)}${JETON} fin`,
      });
      const r = await client.uploadAttachment(
        "ev-1",
        "p.pdf",
        Buffer.from("x"),
      );
      expect(JSON.stringify(r)).not.toContain(JETON.slice(0, 8));
    }
  });

  it("ni dans l'adresse d'une redirection refusee", async () => {
    const client = new CisoAssistantClient(conn);
    const location = `https://ailleurs.example/?token=${JETON}`;
    instance.pannes.push({ chemin: /folders/, status: 302, location });
    const erreur = await client.ensureFolder().catch((e: unknown) => e);
    expect(erreur).toBeInstanceOf(CisoError);
    expect((erreur as CisoError).reason).toBe("redirect_refused");
    expect((erreur as CisoError).message).not.toContain(JETON);

    instance.pannes.length = 0;
    instance.pannes.push({ chemin: /upload/, status: 307, location });
    const r = await client.uploadAttachment("ev-1", "p.pdf", Buffer.from("x"));
    expect(JSON.stringify(r)).not.toContain(JETON);
  });

  it("ni par morceaux dans l'adresse d'une redirection", async () => {
    const client = new CisoAssistantClient(conn);
    instance.pannes.push({
      chemin: /folders/,
      status: 302,
      location: `https://ailleurs.example/${"a".repeat(165)}${JETON}`,
    });
    const erreur = await client.ensureFolder().catch((e: unknown) => e);
    expect((erreur as CisoError).message).not.toContain(JETON.slice(0, 8));
  });

  it("ni dans une erreur de transport qui cite l'en-tete", async () => {
    // undici refuse un en-tete mal forme en citant sa VALEUR dans le message
    // (« ... is an invalid header value »).
    const cite = new TypeError(
      `Headers.append: "Token ${JETON}" is an invalid header value.`,
    );
    fetchSpy.mockRejectedValue(cite);

    const r = await testCisoConnection(conn);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain(JETON);

    const client = new CisoAssistantClient(conn);
    const e1 = await client.ensureFolder().catch((e: unknown) => e);
    expect(e1).toBeInstanceOf(CisoError);
    expect(String((e1 as Error).message)).not.toContain(JETON);
    expect(String((e1 as Error).message)).toContain(TOKEN_MASK);
    // L'erreur d'origine, qui porte le jeton, n'est pas gardee en cause.
    expect((e1 as { cause?: unknown }).cause).toBeUndefined();

    const e2 = await client
      .uploadAttachment("ev-1", "p.pdf", Buffer.from("x"))
      .catch((e: unknown) => e);
    expect(e2).toBeInstanceOf(CisoError);
    expect(String((e2 as Error).message)).not.toContain(JETON);
  });

  it("ni dans la console du serveur", async () => {
    const consoles = [
      vi.spyOn(console, "error").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "log").mockImplementation(() => {}),
    ];
    const client = new CisoAssistantClient(conn);
    await client.ensureFolder();
    // Le scenario de risque est la seule ecriture qui trace son echec.
    instance.pannes.push({
      chemin: /risk-scenarios/,
      status: 400,
      corps: ECHO,
    });
    const r = await client.upsertRiskScenario({
      riskAssessmentId: "ra-1",
      framework: "NIS2",
      triggers: ["essai"],
    });
    expect(r.ok).toBe(false);
    const ecrit = consoles.flatMap((c) => c.mock.calls).flat();
    // Temoin : la trace existe bien, et c'est le corps de l'instance.
    expect(ecrit.join(" ")).toContain("RiskScenario");
    expect(ecrit.join(" ")).toContain(TOKEN_MASK);
    expect(ecrit.map(String).join(" ")).not.toContain(JETON);
  });
});
