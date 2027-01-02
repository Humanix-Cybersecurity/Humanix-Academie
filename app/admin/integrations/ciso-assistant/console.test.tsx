// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que la console CISO Assistant AFFICHE : le formulaire et la page sont
// rendus pour de bon (sans navigateur), puis lus.
//
//   - un champ pour le jeton d'acces personnel, jamais reaffiche, a la place du
//     compte et du mot de passe ;
//   - le texte d'aide dit ou creer le jeton dans CISO Assistant, qu'il
//     expire, et ce que cela arrete ;
//   - un bandeau quand la connexion enregistree n'a pas de jeton ;
//   - l'interrupteur des campagnes a disparu ;
//   - rien de secret ne part dans la page.

import { randomBytes } from "node:crypto";
import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {} }),
  redirect: (cible: string) => {
    throw new Error(`redirection vers ${cible}`);
  },
}));
vi.mock("./actions", () => ({
  saveConnection: vi.fn(),
  testConnection: vi.fn(),
  deleteConnection: vi.fn(),
  startSync: vi.fn(),
}));
// La garde de la console a ses propres tests (lib/acces-console.test.ts).
vi.mock("@/lib/acces-console", () => ({
  exigerAdministration: async () => ({}),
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

import { TOKEN_REQUIRED_MESSAGE } from "@/lib/ciso-assistant/client";
import { encryptCisoToken } from "@/lib/ciso-assistant/encryption";
import { base, connexion } from "@/lib/ciso-assistant/instance.test-util";
import CisoSyncForm from "./CisoSyncForm";
import CisoAssistantAdminPage from "./page";

const FRAMEWORKS = ["ISO27001:2022", "NIS2"];
const LIBELLES = { ok: "OK", auth_failed: "Jeton refusé ou absent" };

type Existante = NonNullable<Parameters<typeof CisoSyncForm>[0]["existing"]>;

function existante(champs: Partial<Existante> = {}): Existante {
  return {
    baseUrl: "https://ciso.entreprise.example",
    hasToken: true,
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
}

/** Le formulaire rendu, sans retours a la ligne ni entites d'apostrophe. */
function rendu(existing: Existante | null): string {
  return renderToStaticMarkup(
    <CisoSyncForm
      existing={existing}
      frameworks={FRAMEWORKS}
      testStatusLabels={LIBELLES}
    />,
  )
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

/** Le texte que la personne lit : le rendu sans ses balises. */
function texte(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

/** Les balises <input> du rendu, avec leurs attributs. */
function champs(html: string): Array<Record<string, string>> {
  return [...html.matchAll(/<input\b([^>]*)>/g)].map((m) => {
    const attributs: Record<string, string> = {};
    for (const a of m[1].matchAll(/([a-zA-Z-]+)(?:="([^"]*)")?/g)) {
      attributs[a[1].toLowerCase()] = a[2] ?? "";
    }
    return attributs;
  });
}

describe("le formulaire : un jeton, pas un compte", () => {
  it("demande un jeton d'acces personnel, dans un champ masque et vide", () => {
    const html = rendu(null);
    const jeton = champs(html).filter((c) => c.name === "token");

    expect(jeton).toHaveLength(1);
    expect(jeton[0].type).toBe("password");
    expect(jeton[0]).not.toHaveProperty("value");
    expect(jeton[0].autocomplete).toBe("off");
    expect(html).toContain("Jeton d'accès personnel");
  });

  it("ne demande plus ni compte ni mot de passe", () => {
    for (const html of [rendu(null), rendu(existante())]) {
      const noms = champs(html).map((c) => c.name);
      expect(noms).not.toContain("username");
      expect(noms).not.toContain("password");
      expect(champs(html).filter((c) => c.type === "password")).toHaveLength(1);
      // (« password reuse » reste le nom d'une menace du catalogue.)
      expect(texte(html)).not.toMatch(
        /mot de passe|le password|Utilisateur \(email\)|un compte CISO/i,
      );
    }
  });

  it("a la creation le jeton est obligatoire ; a la modification, vide = conserve", () => {
    const creation = champs(rendu(null)).find((c) => c.name === "token");
    expect(creation).toHaveProperty("required");

    const modification = champs(rendu(existante())).find(
      (c) => c.name === "token",
    );
    expect(modification).not.toHaveProperty("required");
    expect(modification?.placeholder).toBe("(inchangé si laissé vide)");
  });

  it("dit ou creer le jeton dans CISO Assistant, dans l'ordre de l'interface", () => {
    const html = rendu(null);
    const chemin = [
      "« My profile »",
      "« Settings »",
      "« Security settings »",
      "« Personal Access Tokens »",
      "« Generate new token »",
    ];
    const positions = chemin.map((etape) => html.indexOf(etape));
    expect(positions.every((p) => p > 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    // Ce chemin n'a ete lu que dans une version : le texte le dit.
    expect(html).toContain("version 4.3.5");
  });

  it("dit la duree, la limite de cinq jetons et le cas des comptes « tiers »", () => {
    const html = rendu(null);
    expect(html).toContain("de 1 à 365 jours");
    expect(html).toContain("30 par défaut");
    expect(html).toMatch(/cinq jetons/);
    expect(html).toMatch(/compte « tiers » n'y a pas droit/);
    expect(html).toContain("affiché qu'une fois");
  });

  it("dit que le jeton expire, et ce que cela arrete", () => {
    expect(rendu(null)).toContain(
      "Le jeton expire : à l'échéance, la synchronisation s'arrête jusqu'à la saisie d'un nouveau jeton.",
    );
  });

  it("dit que l'offre hebergee par l'editeur n'ouvre son API qu'aux adresses autorisees", () => {
    const html = rendu(null);
    expect(html).toMatch(
      /offre hébergée par l'éditeur de CISO Assistant, l'API n'est ouverte qu'aux adresses autorisées/,
    );
  });
});

describe("le formulaire : connexion enregistree sans jeton", () => {
  const ancienne = () =>
    rendu(existante({ hasToken: false, lastTestStatus: "ok" }));

  it("affiche un bandeau qui dit quoi faire", () => {
    const html = ancienne();
    expect(html).toContain(TOKEN_REQUIRED_MESSAGE);
    expect(html).toMatch(/role="alert"/);
    expect(html).toMatch(/rien n'est envoyé/);
  });

  it("rend le jeton obligatoire, et ne propose pas de synchroniser", () => {
    const html = ancienne();
    expect(champs(html).find((c) => c.name === "token")).toHaveProperty(
      "required",
    );
    expect(html).not.toContain("Synchroniser maintenant");
  });

  it("temoin : avec un jeton et un test reussi, ni bandeau, et la synchronisation est proposee", () => {
    const html = rendu(existante({ lastTestStatus: "ok" }));
    expect(html).not.toContain(TOKEN_REQUIRED_MESSAGE);
    expect(html).not.toMatch(/role="alert"/);
    expect(html).toContain("Synchroniser maintenant");
  });
});

describe("le formulaire : les interrupteurs", () => {
  it("celui des campagnes a disparu, les onze autres sont la", () => {
    const cases = champs(rendu(existante()))
      .filter((c) => c.type === "checkbox")
      .map((c) => c.name);
    expect(cases).toEqual([
      "verifySSL",
      "createAppliedControls",
      "createFindings",
      "createRiskScenarios",
      "syncOwnerAsActor",
      "createIncidents",
      "pushMetrologySamples",
      "syncGroupsAsTeams",
      "enableLiveMode",
      "createWorkforceAsset",
      "syncThreats",
      "createDashboard",
    ]);
    expect(rendu(existante())).not.toMatch(/campagne|Campaign/i);
  });
});

describe("la page : rien de secret ne part au navigateur", () => {
  const AUTH_SECRET_INITIAL = process.env.AUTH_SECRET;
  beforeAll(() => {
    process.env.AUTH_SECRET = randomBytes(24).toString("hex");
  });
  afterAll(() => {
    if (AUTH_SECRET_INITIAL === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = AUTH_SECRET_INITIAL;
  });
  beforeEach(() => base.vider());

  async function page(): Promise<string> {
    return renderToStaticMarkup(await CisoAssistantAdminPage())
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ");
  }

  it("ni le jeton, ni son chiffre, ni un ancien compte", async () => {
    const jeton = randomBytes(32).toString("hex");
    const tokenEnc = encryptCisoToken(jeton);
    const passwordEnc = encryptCisoToken("ancien-mot-de-passe");
    connexion({
      tokenEnc,
      username: "connecteur@entreprise.example",
      passwordEnc,
    });

    const html = await page();

    expect(html).toContain("https://ciso.entreprise.example");
    expect(html).not.toContain(jeton);
    expect(html).not.toContain(tokenEnc);
    expect(html).not.toContain(passwordEnc);
    expect(html).not.toContain("connecteur@entreprise.example");
    expect(html).toContain("(inchangé si laissé vide)");
  });

  it("le formulaire, composant client, ne recoit que « hasToken »", async () => {
    // Les proprietes d'un composant client partent au navigateur avec la
    // page, qu'il les affiche ou non : on les lit dans l'arbre rendu.
    const jeton = randomBytes(32).toString("hex");
    const tokenEnc = encryptCisoToken(jeton);
    const passwordEnc = encryptCisoToken("ancien-mot-de-passe");
    connexion({
      tokenEnc,
      username: "connecteur@entreprise.example",
      passwordEnc,
      syncCampaigns: true,
    });

    const recues: Record<string, unknown>[] = [];
    const parcourir = (noeud: ReactNode): void => {
      if (Array.isArray(noeud)) return noeud.forEach(parcourir);
      if (!isValidElement<{ children?: ReactNode }>(noeud)) return;
      if (noeud.type === CisoSyncForm) {
        recues.push(noeud.props as Record<string, unknown>);
      }
      parcourir(noeud.props.children);
    };
    parcourir(await CisoAssistantAdminPage());

    expect(recues).toHaveLength(1);
    const existing = recues[0].existing as Record<string, unknown>;
    expect(existing.hasToken).toBe(true);
    for (const interdit of [
      "tokenEnc",
      "token",
      "username",
      "passwordEnc",
      "syncCampaigns",
    ]) {
      expect(existing, interdit).not.toHaveProperty(interdit);
    }
    const envoye = JSON.stringify(recues[0]);
    expect(envoye).not.toContain(tokenEnc);
    expect(envoye).not.toContain(passwordEnc);
    expect(envoye).not.toContain("connecteur@entreprise.example");
  });

  it("une connexion sans jeton arrive au formulaire comme telle : bandeau", async () => {
    connexion({
      tokenEnc: null,
      username: "connecteur@entreprise.example",
      passwordEnc: encryptCisoToken("ancien-mot-de-passe"),
    });

    expect(await page()).toContain(TOKEN_REQUIRED_MESSAGE);
  });

  it("explique la connexion par jeton, sans compte ni mot de passe", async () => {
    const html = await page();
    expect(html).toMatch(/jeton d'accès personnel/);
    expect(texte(html)).not.toMatch(
      /le password|mot de passe|un compte avec droits/i,
    );
    expect(html).toMatch(/chiffré en AES-256-GCM/);
  });
});
