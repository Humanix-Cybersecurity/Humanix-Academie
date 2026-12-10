// SPDX-License-Identifier: AGPL-3.0-or-later
// Sur l'instance de demo, rien ne sort par le SMTP d'un tenant : ni message,
// ni connexion d'essai. Le compte administrateur y est partage, donc le
// reglage SMTP ne peut pas etre tenu pour sur.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  createTransport: vi.fn(),
  sendMail: vi.fn(),
  verify: vi.fn(),
  close: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
  recordCourriel: vi.fn(),
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: m.createTransport },
}));
vi.mock("@/lib/db", () => ({
  db: { tenantSmtpConfig: { findUnique: m.findUnique, update: m.update } },
}));
vi.mock("@/lib/metrics/registry", () => ({ recordCourriel: m.recordCourriel }));
vi.mock("./encryption", () => ({ decryptSmtpPassword: () => "essai" }));

import { sendMailViaTenantSmtp, testTenantSmtp } from "./sender";

const CONFIG = {
  host: "smtp.entreprise.example",
  port: 587,
  secure: false,
  username: "envoi",
  passwordEnc: "chiffre",
  fromEmail: "securite@entreprise.example",
  fromName: null,
};
const MAIL = {
  to: "ada@entreprise.example",
  subject: "Essai",
  html: "<p>x</p>",
};

beforeEach(() => {
  vi.clearAllMocks();
  m.findUnique.mockResolvedValue(CONFIG);
  m.sendMail.mockResolvedValue({ messageId: "msg-1" });
  m.verify.mockResolvedValue(true);
  m.createTransport.mockReturnValue({
    sendMail: m.sendMail,
    verify: m.verify,
    close: m.close,
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sur l'instance de demo", () => {
  beforeEach(() => {
    vi.stubEnv("DEMO_MODE", "true");
  });

  it("l'envoi est refuse avant toute lecture de la configuration", async () => {
    expect(await sendMailViaTenantSmtp("t1", MAIL)).toEqual({
      ok: false,
      reason: "demo_mode",
    });
    expect(m.findUnique).not.toHaveBeenCalled();
    expect(m.createTransport).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(m.recordCourriel).toHaveBeenCalledWith({
      voie: "smtp_tenant",
      resultat: "demo_mode",
    });
  });

  it("l'essai de connexion n'ouvre aucune connexion et n'ecrit rien", async () => {
    expect(await testTenantSmtp("t1")).toEqual({
      ok: false,
      reason: "demo_mode",
    });
    expect(m.findUnique).not.toHaveBeenCalled();
    expect(m.createTransport).not.toHaveBeenCalled();
    expect(m.verify).not.toHaveBeenCalled();
    expect(m.update).not.toHaveBeenCalled();
  });
});

describe("hors de l'instance de demo", () => {
  it.each([undefined, "false", "1", "TRUE"])(
    "DEMO_MODE=%s : le message part par le SMTP du tenant",
    async (valeur) => {
      if (valeur !== undefined) vi.stubEnv("DEMO_MODE", valeur);
      expect(await sendMailViaTenantSmtp("t1", MAIL)).toEqual({
        ok: true,
        messageId: "msg-1",
      });
      expect(m.sendMail).toHaveBeenCalledTimes(1);
      expect(m.close).toHaveBeenCalled();
    },
  );

  it("l'essai de connexion se fait et son resultat est note", async () => {
    const issue = await testTenantSmtp("t1");
    expect(issue.ok).toBe(true);
    expect(m.verify).toHaveBeenCalledTimes(1);
    expect(m.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ isVerified: true }),
      }),
    );
  });
});
