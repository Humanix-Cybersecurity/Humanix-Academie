// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les VRAIES actions de la console CISO Assistant, base et instance simulees.
//
//   - la connexion s'enregistre avec un jeton d'acces personnel, chiffre, et
//     plus aucun compte ni mot de passe n'est lu ni garde ;
//   - a la modification, un champ vide conserve le jeton ; a la creation, le
//     jeton est obligatoire, et le refus est RENDU (un message leve par une
//     action serveur est remplace par un texte generique en production) ;
//   - « Tester la connexion » dit qu'un jeton est refuse, et ne tente rien
//     sur une connexion sans jeton ;
//   - le jeton n'entre ni dans le journal d'audit, ni dans l'erreur gardee en
//     base, ni dans ce que l'action rend au navigateur ;
//   - l'option des campagnes n'est plus ecrite.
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

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  auth: async () => ({
    user: { id: "u1", email: "admin@entreprise.example", role: "ADMIN" },
  }),
}));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/lib/db", async () => ({
  db: (await import("@/lib/ciso-assistant/instance.test-util")).fausseBase,
}));
const audit = vi.fn();
vi.mock("@/lib/audit", () => ({
  auditLog: (a: unknown) => {
    audit(a);
    return Promise.resolve(true);
  },
}));
vi.mock("@/lib/ciso-assistant/sync", () => ({
  runCisoSync: vi.fn(async () => ({ runId: "run-1" })),
}));

import {
  TOKEN_MASK,
  TOKEN_REQUIRED_MESSAGE,
} from "@/lib/ciso-assistant/client";
import {
  decryptCisoToken,
  encryptCisoToken,
} from "@/lib/ciso-assistant/encryption";
import {
  FausseInstance,
  base,
  connexion,
} from "@/lib/ciso-assistant/instance.test-util";
import { saveConnection, testConnection } from "./actions";

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

// Valeurs d'essai tirees au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");
const AUTRE_JETON = randomBytes(32).toString("hex");

function formulaire(champs: Record<string, string>): FormData {
  const f = new FormData();
  const tous = {
    baseUrl: "https://ciso.entreprise.example",
    folderName: "Humanix Académie",
    verifySSL: "on",
    ...champs,
  };
  for (const [nom, valeur] of Object.entries(tous)) f.set(nom, valeur);
  return f;
}

const rangee = () => base.connexions.get("t1");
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
  base.vider();
  audit.mockReset();
  mockLookup.mockReset();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  instance = new FausseInstance(JETON);
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(instance.repondre as never);
});

describe("saveConnection : une nouvelle connexion", () => {
  it("le jeton est obligatoire, et le refus est rendu, pas leve", async () => {
    const r = await saveConnection(formulaire({}));

    expect(r).toEqual({
      ok: false,
      message:
        "Jeton d'accès personnel obligatoire pour une nouvelle connexion.",
    });
    expect(rangee()).toBeUndefined();
    expect(audit).not.toHaveBeenCalled();
  });

  it("le jeton est range chiffre, sans compte ni mot de passe", async () => {
    const r = await saveConnection(formulaire({ token: `  ${JETON}\n` }));

    expect(r).toEqual({ ok: true });
    const c = rangee();
    expect(c?.tokenEnc).toEqual(expect.any(String));
    expect(c?.tokenEnc).not.toContain(JETON);
    // Les blancs autour d'un collage sont retires, rien d'autre.
    expect(decryptCisoToken(String(c?.tokenEnc))).toBe(JETON);
    // Colonnes obligatoires du schema : videes, jamais nulles.
    expect(c).toMatchObject({ username: "", passwordEnc: "" });
  });

  it("un compte et un mot de passe envoyes par un ancien formulaire sont ignores", async () => {
    await saveConnection(
      formulaire({
        token: JETON,
        username: "connecteur@entreprise.example",
        password: "ancien-mot-de-passe",
      }),
    );

    expect(JSON.stringify(rangee())).not.toContain("connecteur@");
    expect(rangee()).toMatchObject({ username: "", passwordEnc: "" });
  });

  it("le jeton n'entre pas dans le journal d'audit", async () => {
    await saveConnection(formulaire({ token: JETON }));

    expect(audit).toHaveBeenCalledTimes(1);
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "CISO_CONNECTION_CONFIGURED",
    });
    expect(JSON.stringify(audit.mock.calls)).not.toContain(JETON);
    expect(JSON.stringify(audit.mock.calls)).not.toContain(
      String(rangee()?.tokenEnc),
    );
  });

  it.each([
    ["un blanc au milieu", `${JETON.slice(0, 20)} ${JETON.slice(20)}`],
    [
      "un retour a la ligne au milieu",
      `${JETON.slice(0, 20)}\n${JETON.slice(20)}`,
    ],
    ["un caractere accentue", `${JETON.slice(0, 20)}é${JETON.slice(20)}`],
  ])(
    "un jeton mal colle (%s) est refuse, sans etre recopie",
    async (_n, token) => {
      const r = await saveConnection(formulaire({ token }));

      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.message).toContain("jeton");
        expect(r.message).not.toContain(JETON.slice(0, 20));
      }
      expect(rangee()).toBeUndefined();
    },
  );

  it.each([
    ["sans adresse", { baseUrl: "" }],
    ["adresse sans http(s)", { baseUrl: "ciso.entreprise.example" }],
    ["adresse du responsable invalide", { ownerEmail: "pas-une-adresse" }],
  ])("%s : refus rendu, rien n'est ecrit", async (_nom, champs) => {
    const r = await saveConnection(formulaire({ token: JETON, ...champs }));

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(10);
    expect(rangee()).toBeUndefined();
  });
});

describe("saveConnection : une connexion existante", () => {
  it("champ vide : le jeton en place est conserve tel quel", async () => {
    const tokenEnc = encryptCisoToken(JETON);
    connexion({ tokenEnc });

    const r = await saveConnection(
      formulaire({ baseUrl: "https://grc.entreprise.example" }),
    );

    expect(r).toEqual({ ok: true });
    expect(rangee()).toMatchObject({
      baseUrl: "https://grc.entreprise.example",
      tokenEnc,
    });
  });

  it("un nouveau jeton remplace l'ancien", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });

    await saveConnection(formulaire({ token: AUTRE_JETON }));

    expect(decryptCisoToken(String(rangee()?.tokenEnc))).toBe(AUTRE_JETON);
  });

  it("ancienne connexion par mot de passe, champ vide : refusee, rien ne change", async () => {
    const passwordEnc = encryptCisoToken("ancien-mot-de-passe");
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc,
    });

    const r = await saveConnection(formulaire({}));

    // Le message n'est pas celui d'une nouvelle connexion.
    expect(r).toEqual({
      ok: false,
      message:
        "Jeton d'accès personnel obligatoire : cette connexion n'en a pas encore.",
    });
    expect(rangee()).toMatchObject({ tokenEnc: null, passwordEnc });
    expect(audit).not.toHaveBeenCalled();
  });

  it("des qu'un jeton est enregistre, le compte et le mot de passe sont effaces", async () => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
    });

    await saveConnection(formulaire({ token: JETON }));

    expect(rangee()).toMatchObject({ username: "", passwordEnc: "" });
    expect(decryptCisoToken(String(rangee()?.tokenEnc))).toBe(JETON);
  });

  it("un secret mort ne survit pas non plus a une simple modification", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
    });

    await saveConnection(formulaire({ folderName: "Autre dossier" }));

    expect(rangee()).toMatchObject({
      folderName: "Autre dossier",
      username: "",
      passwordEnc: "",
    });
  });

  // Une page restee ouverte depuis l'ancienne version envoie encore ces deux
  // champs : sur une connexion deja en place aussi, ils ne sont pas ranges.
  it("un ancien formulaire ne ramene ni compte ni mot de passe", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });

    const r = await saveConnection(
      formulaire({
        username: "connecteur@entreprise.example",
        password: "ancien-mot-de-passe",
      }),
    );

    expect(r).toEqual({ ok: true });
    expect(JSON.stringify(rangee())).not.toContain("connecteur@");
    expect(rangee()).toMatchObject({ username: "", passwordEnc: "" });
    expect(decryptCisoToken(String(rangee()?.tokenEnc))).toBe(JETON);
  });
});

describe("saveConnection : l'option des campagnes n'existe plus", () => {
  it("elle n'est ecrite ni a la creation ni a la modification", async () => {
    await saveConnection(formulaire({ token: JETON, syncCampaigns: "on" }));
    expect(rangee()).not.toHaveProperty("syncCampaigns");

    base.vider();
    connexion({ tokenEnc: encryptCisoToken(JETON), syncCampaigns: false });
    await saveConnection(
      formulaire({ syncCampaigns: "on", createFindings: "on" }),
    );
    // Temoin : les autres options, elles, sont bien ecrites.
    expect(rangee()).toMatchObject({
      createFindings: true,
      syncCampaigns: false,
    });
  });
});

describe("testConnection", () => {
  it("temoin : un jeton accepte", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });

    const r = await testConnection();

    expect(r.ok).toBe(true);
    expect(rangee()).toMatchObject({
      lastTestStatus: "ok",
      lastTestError: null,
    });
    expect(instance.appels[0].headers.authorization).toBe(`Token ${JETON}`);
  });

  it("jeton refuse : statut auth_failed, et le message dit d'en creer un nouveau", async () => {
    connexion({ tokenEnc: encryptCisoToken(AUTRE_JETON) });

    const r = await testConnection();

    expect(r.ok).toBe(false);
    expect(r.detail).toContain("Jeton refusé, expiré ou révoqué (HTTP 401)");
    expect(r.detail).toContain("créez-en un nouveau");
    expect(rangee()).toMatchObject({ lastTestStatus: "auth_failed" });
    expect(String(rangee()?.lastTestError)).toContain("Jeton refusé");
    expect(audit.mock.calls[0][0]).toMatchObject({
      action: "CISO_CONNECTION_TESTED",
      outcome: "FAILURE",
      metadata: { reason: "auth_failed" },
    });
  });

  it("connexion sans jeton : rien n'est tente, et le message dit de la reconfigurer", async () => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
      lastTestStatus: "ok",
    });

    const r = await testConnection();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockLookup).not.toHaveBeenCalled();
    expect(r.ok).toBe(false);
    expect(`${r.message} ${r.detail ?? ""}`).toContain(TOKEN_REQUIRED_MESSAGE);
    // Le dernier test connu n'est plus « ok ».
    expect(rangee()).toMatchObject({
      lastTestStatus: "auth_failed",
      lastTestError: TOKEN_REQUIRED_MESSAGE,
    });
  });

  it("le jeton n'est ni rendu au navigateur, ni garde en base, ni ecrit a l'audit", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });
    instance.pannes.push({
      chemin: /^\/api\/folders\/$/,
      status: 500,
      corps: `<pre>Authorization: Token ${JETON}</pre>`,
    });
    const r1 = await testConnection();

    instance.pannes.length = 0;
    instance.pannes.push({
      method: "POST",
      chemin: /^\/api\/folders\/$/,
      status: 400,
      corps: `{"recu":"Authorization: Token ${JETON}"}`,
    });
    const r2 = await testConnection();

    expect(r1.ok).toBe(false);
    expect(r2.ok).toBe(false);
    const ecrit = [
      JSON.stringify([r1, r2]),
      JSON.stringify(rangee(), (cle, v) => (cle === "tokenEnc" ? "" : v)),
      JSON.stringify(audit.mock.calls),
    ].join("\n");
    expect(ecrit).not.toContain(JETON);
    // Temoin : le corps de l'instance est bien cite, masque.
    expect(String(rangee()?.lastTestError)).toContain(TOKEN_MASK);
    expect(r2.detail).toContain(TOKEN_MASK);
  });
});
