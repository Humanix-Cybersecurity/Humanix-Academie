// SPDX-License-Identifier: AGPL-3.0-or-later
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tenants = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { tenant: { findMany: () => tenants() } },
}));

const sendEmail = vi.fn();
vi.mock("@/lib/email", () => ({
  isEmailConfigured: () => true,
  sendEmail: (courriel: unknown) => sendEmail(courriel),
}));

import {
  destinatairesRapport,
  envoyerRapportsMensuels,
  moisPrecedent,
  composerRapport,
} from "./comite-direction";

describe("destinatairesRapport", () => {
  it("retient ADMIN et RSSI", () => {
    expect(
      destinatairesRapport([
        { email: "a@x.fr", role: "ADMIN" },
        { email: "r@x.fr", role: "RSSI" },
      ]),
    ).toEqual(["a@x.fr", "r@x.fr"]);
  });

  it("ecarte LEARNER et MANAGER", () => {
    expect(
      destinatairesRapport([
        { email: "l@x.fr", role: "LEARNER" },
        { email: "m@x.fr", role: "MANAGER" },
      ]),
    ).toEqual([]);
  });

  it("ecarte SUPERADMIN : ce sont les comptes Humanix, pas ceux du client", () => {
    expect(
      destinatairesRapport([
        { email: "nous@humanix-cybersecurity.fr", role: "SUPERADMIN" },
      ]),
    ).toEqual([]);
  });

  it("ecarte un email vide ou nul", () => {
    // La purge RGPD vide l'email tout en conservant l'utilisateur. Un
    // destinataire nul ferait echouer l'envoi pour TOUT le lot.
    expect(
      destinatairesRapport([
        { email: null, role: "ADMIN" },
        { email: "   ", role: "ADMIN" },
        { email: "vrai@x.fr", role: "ADMIN" },
      ]),
    ).toEqual(["vrai@x.fr"]);
  });

  it("dedoublonne sans tenir compte de la casse", () => {
    expect(
      destinatairesRapport([
        { email: "Dir@x.fr", role: "ADMIN" },
        { email: "dir@x.fr", role: "RSSI" },
      ]),
    ).toEqual(["Dir@x.fr"]);
  });
});

describe("moisPrecedent", () => {
  it("donne le mois d'avant", () => {
    expect(moisPrecedent(new Date(2026, 8, 1))).toBe("août 2026");
  });

  it("repasse a l'annee precedente en janvier", () => {
    // Le piege classique : un cron du 1er janvier doit rapporter decembre
    // de l'annee d'AVANT, pas decembre de l'annee courante.
    expect(moisPrecedent(new Date(2026, 0, 1))).toBe("décembre 2025");
  });
});

describe("composerRapport", () => {
  it("echappe le HTML du nom de tenant", () => {
    const r = composerRapport({
      nomTenant: 'ACME <script>alert("x")</script>',
      mois: "août 2026",
      urlRapport: "https://humanix-academie.fr/api/admin/conformity-report",
    });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("&lt;script&gt;");
  });

  it("porte le lien et jamais de piece jointe", () => {
    const r = composerRapport({
      nomTenant: "ACME",
      mois: "août 2026",
      urlRapport: "https://humanix-academie.fr/rapport",
    });
    expect(r.subject).toBe("Rapport de conformité ACME - août 2026");
    expect(r.text).toContain("https://humanix-academie.fr/rapport");
    expect(r.text).toContain("journalisée");
  });
});

// Le lien du rapport. Le rapport est programme : sans adresse, il s'abstient
// plutot que d'ecrire celle d'une autre instance. Il lisait la variable
// seule, par `?? ""` : dans une image construite avec la variable vide, il
// s'abstenait toujours, quoi que dise l'environnement du conteneur.
describe("envoyerRapportsMensuels : l'adresse du lien", () => {
  const NOMS = [
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_BASE_URL",
    "AUTH_URL",
  ] as const;
  const avant = NOMS.map((nom) => [nom, process.env[nom]] as const);
  const regler = (env: Partial<Record<(typeof NOMS)[number], string>>) => {
    for (const nom of NOMS) {
      if (env[nom] === undefined) delete process.env[nom];
      else process.env[nom] = env[nom];
    }
  };
  const UN_ESPACE = [
    {
      id: "t1",
      name: "Entreprise",
      users: [{ email: "rssi@entreprise.example", role: "RSSI" }],
    },
  ];

  beforeEach(() => {
    tenants.mockReset().mockResolvedValue(UN_ESPACE);
    sendEmail.mockReset().mockResolvedValue({ ok: true });
  });
  afterEach(() => {
    for (const [nom, valeur] of avant) {
      if (valeur === undefined) delete process.env[nom];
      else process.env[nom] = valeur;
    }
  });

  it("s'abstient quand aucune adresse n'est reglee", async () => {
    regler({});
    const r = await envoyerRapportsMensuels(new Date("2026-12-01T06:00:00Z"));
    expect(r.envoyes).toBe(0);
    expect(r.erreurs).toEqual([
      expect.stringContaining("lien impossible a construire"),
    ]);
    expect(tenants).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("suit AUTH_URL quand la variable publique est vide, comme dans l'image publiee", async () => {
    regler({
      NEXT_PUBLIC_APP_URL: "",
      NEXT_PUBLIC_BASE_URL: "",
      AUTH_URL: "https://academie.entreprise.example",
    });
    const r = await envoyerRapportsMensuels(new Date("2026-12-01T06:00:00Z"));
    expect(r.erreurs).toEqual([]);
    expect(r.envoyes).toBe(1);
    expect(sendEmail.mock.calls[0][0].text).toContain(
      "https://academie.entreprise.example/api/admin/conformity-report",
    );
  });

  it("suit la variable publique quand elle est reglee, sans barre en double", async () => {
    regler({
      NEXT_PUBLIC_APP_URL: "https://academie.entreprise.example/",
      AUTH_URL: "https://autre.entreprise.example",
    });
    await envoyerRapportsMensuels(new Date("2026-12-01T06:00:00Z"));
    expect(sendEmail.mock.calls[0][0].text).toContain(
      "https://academie.entreprise.example/api/admin/conformity-report",
    );
  });
});
