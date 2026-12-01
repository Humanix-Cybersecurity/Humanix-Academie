// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le flux diffuse par GET /api/admin/ciso-sync/[runId]/stream ne porte jamais
// le jeton d'acces personnel.
//
// La route relit le journal de la synchronisation et le pousse tel quel au
// navigateur. Le test fait donc tourner la VRAIE synchronisation contre une
// instance qui recopie le jeton dans ses reponses d'erreur, puis lit le flux
// de la VRAIE route. Base et instance sont des doublures.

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
vi.mock("@/lib/audit", () => ({ auditLog: async () => true }));
vi.mock("@/lib/ciso-assistant/build-bundle", () => ({
  buildCisoBundle: async () => ({
    evidences: ["C.1", "C.2", "C.3"].map((ref) => ({
      control_ref: ref,
      control_name: `Contrôle ${ref}`,
      status: "compliant",
      score: 0.9,
      artifacts: [],
    })),
    summary: { compliant: 3, partial: 0, non_compliant: 0 },
  }),
}));
vi.mock("@/lib/ciso-assistant/evidence-pdf", () => ({
  renderSignedEvidencePdf: async () => ({
    pdf: Buffer.from("%PDF-1.7 essai"),
    signature: { signature: "signature-d-essai" },
  }),
}));
vi.mock("@/lib/ciso-assistant/pdf-signing", () => ({
  getCurrentPublicKeyPem: () => ({
    pem: "",
    fingerprint: "SHA256:essai-essai-essai-essai",
    ephemeral: false,
  }),
}));

import { TOKEN_MASK } from "@/lib/ciso-assistant/client";
import { encryptCisoToken } from "@/lib/ciso-assistant/encryption";
import {
  FausseInstance,
  base,
  connexion,
  finDuRun,
} from "@/lib/ciso-assistant/instance.test-util";
import { runCisoSync } from "@/lib/ciso-assistant/sync";
import { GET } from "./route";

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

// Valeur d'essai tiree au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");
const ADMIN = {
  userId: "u1",
  email: "admin@entreprise.example",
  role: "ADMIN",
};

let instance: FausseInstance;

/** Synchronise, puis rend ce que la route diffuse pour ce run. */
async function flux(): Promise<string> {
  const { runId } = await runCisoSync({
    tenantId: "t1",
    framework: "NIS2",
    triggeredBy: ADMIN.userId,
    actor: ADMIN,
  });
  await finDuRun(runId);
  const res = await GET(
    new Request(`http://test/api/admin/ciso-sync/${runId}/stream`),
    {
      params: Promise.resolve({ runId }),
    },
  );
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/event-stream");
  return res.text();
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
  mockLookup.mockReset();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  instance = new FausseInstance(JETON);
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(instance.repondre as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("flux du journal de synchronisation", () => {
  const echo = () => `{"recu":"Authorization: Token ${JETON}"}`;

  it("temoin : le flux porte le journal, puis l'evenement de fin", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });

    const diffuse = await flux();

    expect(diffuse).toContain("event: log");
    expect(diffuse).toContain("Jeton accepté");
    expect(diffuse).toContain('event: done\ndata: {"status":"success"');
    expect(diffuse).not.toContain(JETON);
  });

  it("ne porte pas le jeton quand l'instance le recopie dans ses refus", async () => {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      createWorkforceAsset: true,
    });
    instance.pannes.push(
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
        chemin: /^\/api\/assets\/$/,
        status: 400,
        corps: echo(),
      },
    );

    const diffuse = await flux();

    expect(diffuse).toContain('"status":"partial"');
    expect(diffuse).not.toContain(JETON);
    // Temoin : les refus de l'instance sont bien diffuses, masques.
    expect(diffuse.split(TOKEN_MASK).length).toBeGreaterThan(3);
  });

  it("ne porte pas le jeton quand la synchronisation echoue d'emblee", async () => {
    connexion({ tokenEnc: encryptCisoToken(JETON) });
    instance.pannes.push({
      method: "POST",
      chemin: /^\/api\/folders\/$/,
      status: 400,
      corps: echo(),
    });

    const diffuse = await flux();

    expect(diffuse).toContain('"status":"failed"');
    expect(diffuse).toContain("Erreur fatale");
    expect(diffuse).toContain(TOKEN_MASK);
    expect(diffuse).not.toContain(JETON);
  });

  it("une connexion sans jeton : le flux dit de la reconfigurer", async () => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
    });

    const diffuse = await flux();

    expect(diffuse).toContain(
      "Connexion à reconfigurer : jeton d'accès personnel requis.",
    );
    expect(diffuse).toContain('"status":"failed"');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
