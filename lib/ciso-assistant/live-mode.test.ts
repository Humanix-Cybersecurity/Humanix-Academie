// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le mode temps reel (mini-synchronisation sur evenement), contre une
// instance et une base simulees.
//
//   - il se connecte par le jeton, sans l'ancienne route de connexion ;
//   - une connexion enregistree sans jeton ne tente rien, et le journal
//     d'audit dit pourquoi ;
//   - le jeton n'entre ni dans le journal d'audit ni dans la console.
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

import { TOKEN_MASK, TOKEN_REQUIRED_MESSAGE } from "./client";
import { encryptCisoToken } from "./encryption";
import { FausseInstance, base, connexion } from "./instance.test-util";
import { triggerCisoLiveSync } from "./live-mode";

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

// Valeurs d'essai tirees au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");

let instance: FausseInstance;
let consoles: ReturnType<typeof vi.spyOn>[];

/** Declenche le mode temps reel et attend la fin de sa mini-synchronisation. */
async function evenement(): Promise<Record<string, unknown>> {
  vi.useFakeTimers();
  triggerCisoLiveSync("t1", "episode.completed");
  // La fenetre de regroupement est de cinq secondes.
  await vi.advanceTimersByTimeAsync(5000);
  vi.useRealTimers();
  await vi.waitFor(() => expect(audit).toHaveBeenCalled());
  return audit.mock.calls[0][0] as Record<string, unknown>;
}

function ecritDansLaConsole(): string {
  return consoles
    .flatMap((c) => c.mock.calls)
    .flat()
    .map((v) => (v instanceof Error ? `${v.message} ${v.stack}` : String(v)))
    .join("\n");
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
  // Le mode temps reel ne rafraichit que ce qui a deja ete synchronise.
  base.runs.push({
    id: "run-ancien",
    tenantId: "t1",
    framework: "NIS2",
    status: "success",
    logs: "",
    finishedAt: new Date("2026-11-30T10:00:00.000Z"),
  });
  audit.mockReset();
  bundle.mockReset();
  bundle.mockResolvedValue({
    evidences: [
      {
        control_ref: "A.6.3",
        control_name: "Sensibilisation",
        status: "compliant",
        score: 0.9,
        artifacts: [],
      },
    ],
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
afterEach(() => {
  vi.useRealTimers();
});

describe("mode temps reel par jeton", () => {
  it("rafraichit les preuves avec le jeton, sans l'ancienne route de connexion", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), enableLiveMode: true });

    const entree = await evenement();

    expect(entree).toMatchObject({
      action: "CISO_LIVE_SYNC",
      outcome: "SUCCESS",
    });
    expect(instance.liste("/api/evidences/")).toHaveLength(1);
    expect(instance.appels.length).toBeGreaterThanOrEqual(3);
    for (const appel of instance.appels) {
      expect(appel.headers.authorization, appel.path).toBe(`Token ${JETON}`);
      expect(appel.path).not.toContain("/api/iam/");
    }
    expect(base.connexions.get("t1")).toMatchObject({ liveSyncCount: 1 });
  });

  it("sans jeton (ancienne connexion par mot de passe) : rien n'est tente, et l'audit dit pourquoi", async () => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
      enableLiveMode: true,
    });

    const entree = await evenement();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockLookup).not.toHaveBeenCalled();
    expect(bundle).not.toHaveBeenCalled();
    expect(entree).toMatchObject({
      action: "CISO_LIVE_SYNC",
      outcome: "FAILURE",
      tenantId: "t1",
    });
    expect(entree.message).toBe(
      `Live sync impossible : ${TOKEN_REQUIRED_MESSAGE}`,
    );
    expect(entree.metadata).toMatchObject({ reason: "auth_failed" });
    // Ce n'est pas une panne : rien dans la console du serveur.
    expect(ecritDansLaConsole()).toBe("");
    expect(base.connexions.get("t1")).toMatchObject({ liveSyncCount: 0 });
  });

  it("jeton refuse : l'audit dit quoi faire, et rien n'est ecrit", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), enableLiveMode: true });
    instance.jeton = randomBytes(32).toString("hex");

    const entree = await evenement();

    expect(entree).toMatchObject({ outcome: "FAILURE" });
    expect(String(entree.message)).toContain(
      "Jeton refusé, expiré ou révoqué (HTTP 401)",
    );
    expect(instance.recus("POST", /./)).toEqual([]);
  });

  it("le jeton n'entre ni dans l'audit ni dans la console, meme recopie par l'instance", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), enableLiveMode: true });
    instance.pannes.push({
      method: "POST",
      chemin: /^\/api\/folders\/$/,
      status: 400,
      corps: `{"recu":"Authorization: Token ${JETON}"}`,
    });

    const entree = await evenement();

    expect(entree).toMatchObject({ outcome: "FAILURE" });
    expect(JSON.stringify(audit.mock.calls)).not.toContain(JETON);
    expect(JSON.stringify(audit.mock.calls)).toContain(TOKEN_MASK);
    expect(ecritDansLaConsole()).not.toContain(JETON);
    expect(ecritDansLaConsole()).toContain(TOKEN_MASK);
  });

  it("une erreur venue d'ailleurs est masquee elle aussi", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON), enableLiveMode: true });
    instance.ajouter("/api/folders/", { name: "Humanix Académie" });
    bundle.mockRejectedValue(new Error(`${"x".repeat(470)}${JETON} fin`));

    await evenement();

    // L'entree d'audit borne l'erreur a 500 caracteres : le jeton est a
    // cheval sur la borne.
    const ecrit = `${JSON.stringify(audit.mock.calls)}\n${ecritDansLaConsole()}`;
    expect(ecrit).not.toContain(JETON);
    expect(ecrit).not.toContain(JETON.slice(0, 8));
    expect(ecrit).toContain(TOKEN_MASK);
  });
});

describe("un seul regroupement pour tout le processus", () => {
  it("deux copies du module ne lancent qu'une synchronisation par fenetre", async () => {
    // Le mode temps reel est declenche par deux routes et par une page, que
    // Next compile separement : chacune recoit sa copie de ce module.
    vi.resetModules();
    const routes = await import("./live-mode");
    const baseDesRoutes = await import("./instance.test-util");
    vi.resetModules();
    const page = await import("./live-mode");
    const baseDeLaPage = await import("./instance.test-util");
    expect(page.triggerCisoLiveSync).not.toBe(routes.triggerCisoLiveSync);

    // Selon ce que l'outil de test garde de ses doublures, chaque copie lit
    // la fausse base de ce fichier ou la sienne. Meme contenu partout : une
    // connexion sans jeton, qui laisse exactement une entree d'audit par
    // synchronisation tentee, sans aucune requete.
    for (const util of [{ base, connexion }, baseDesRoutes, baseDeLaPage]) {
      util.base.vider();
      util.base.runs.push({
        id: "run-ancien",
        tenantId: "t1",
        framework: "NIS2",
        status: "success",
        logs: "",
        finishedAt: new Date("2026-11-30T10:00:00.000Z"),
      });
      util.connexion({ tokenEnc: null, enableLiveMode: true });
    }

    vi.useFakeTimers();
    routes.triggerCisoLiveSync("t1", "episode.completed");
    await vi.advanceTimersByTimeAsync(1000);
    page.triggerCisoLiveSync("t1", "phishing.user_clicked");
    // Bien au-dela des deux fenetres de cinq secondes.
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    await vi.waitFor(() => expect(audit).toHaveBeenCalled());
    // Le temps qu'une seconde synchronisation, s'il y en avait une, ecrive
    // elle aussi son entree.
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(audit).toHaveBeenCalledTimes(1);
    // La fenetre garde le dernier evenement, quelle que soit la copie.
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "CISO_LIVE_SYNC",
      metadata: { triggerEvent: "phishing.user_clicked" },
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
