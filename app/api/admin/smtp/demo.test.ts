// SPDX-License-Identifier: AGPL-3.0-or-later
// Sur l'instance de demo, le compte administrateur est partage : les routes
// de reglage SMTP n'y enregistrent rien, n'y suppriment rien et n'ouvrent
// aucune connexion d'essai. La lecture reste possible.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  upsert: vi.fn(),
  deleteMany: vi.fn(),
  findUnique: vi.fn(),
  tester: vi.fn(),
  audit: vi.fn(),
  chiffrer: vi.fn(() => "chiffre"),
}));

vi.mock("@/lib/auth", () => ({
  auth: async () => ({
    user: { id: "u1", email: "admin@entreprise.example", role: "ADMIN" },
  }),
}));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/lib/db", () => ({
  db: {
    tenantSmtpConfig: {
      upsert: m.upsert,
      deleteMany: m.deleteMany,
      findUnique: m.findUnique,
    },
  },
}));
vi.mock("@/lib/audit", () => ({
  auditLog: m.audit,
  AuditActions: new Proxy({}, { get: (_c, nom) => String(nom) }),
}));
vi.mock("@/lib/smtp/encryption", () => ({ encryptSmtpPassword: m.chiffrer }));
vi.mock("@/lib/smtp/sender", () => ({ testTenantSmtp: m.tester }));

import { DELETE, GET, PUT } from "./config/route";
import { POST as TEST } from "./test/route";

const REGLAGE = {
  host: "smtp.entreprise.example",
  port: 587,
  secure: false,
  username: "envoi",
  password: "valeur-d-essai",
  fromEmail: "securite@entreprise.example",
};
const put = () =>
  PUT(
    new Request("http://hx.localhost/api/admin/smtp/config", {
      method: "PUT",
      body: JSON.stringify(REGLAGE),
    }),
  );

beforeEach(() => {
  vi.clearAllMocks();
  m.findUnique.mockResolvedValue(null);
  m.deleteMany.mockResolvedValue({ count: 1 });
  m.tester.mockResolvedValue({ ok: true, latencyMs: 12 });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sur l'instance de demo", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
  });

  it("PUT repond 403 demo_mode et n'enregistre rien", async () => {
    const res = await put();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "demo_mode" });
    expect(m.upsert).not.toHaveBeenCalled();
    expect(m.chiffrer).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("DELETE repond 403 demo_mode et ne supprime rien", async () => {
    const res = await DELETE();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "demo_mode" });
    expect(m.deleteMany).not.toHaveBeenCalled();
  });

  it("l'essai repond 403 demo_mode sans appeler le serveur SMTP", async () => {
    const res = await TEST();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "demo_mode" });
    expect(m.tester).not.toHaveBeenCalled();
    expect(m.audit).not.toHaveBeenCalled();
  });

  it("la lecture reste ouverte", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ configured: false, config: null });
  });
});

describe("hors de l'instance de demo", () => {
  it("PUT enregistre le reglage", async () => {
    const res = await put();
    expect(res.status).toBe(200);
    expect(m.upsert).toHaveBeenCalledTimes(1);
  });

  it("DELETE supprime le reglage", async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(m.deleteMany).toHaveBeenCalledTimes(1);
  });

  it("l'essai appelle le serveur SMTP", async () => {
    const res = await TEST();
    expect(res.status).toBe(200);
    expect(m.tester).toHaveBeenCalledWith("t1");
  });
});
