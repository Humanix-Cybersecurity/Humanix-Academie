// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les pages publiques du connecteur CISO Assistant ne disent que ce que le
// code fait. Ces tests lisent les pages et les confrontent au code :
//
//   - la connexion decrite est le jeton d'acces personnel ;
//   - chaque appel d'API annonce par la page de reference est REELLEMENT fait
//     par le client, tel qu'annonce, et la page n'annonce aucun filtre que
//     CISO Assistant ignore ;
//   - les interrupteurs annonces sont ceux de la console, du schema et de
//     l'action, et leur nombre est celui qui est ecrit ;
//   - les campagnes ne sont plus annoncees, et la page dit pourquoi ;
//   - le responsable est un acteur ;
//   - le seuil du scenario de risque est celui du code ;
//   - le lien vers la specification mene a un fichier qui existe.
//
// Un test ne sait pas ce qui est vrai dans une instance CISO Assistant : il
// confronte les pages a NOTRE code, et l'instance est une doublure.

import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
vi.mock("@/lib/db", async () => ({
  db: (await import("@/lib/ciso-assistant/instance.test-util")).fausseBase,
}));
vi.mock("@/lib/audit", () => ({ auditLog: async () => true }));
vi.mock("@/lib/ciso-assistant/build-bundle", () => ({
  buildCisoBundle: async () => ({
    evidences: [
      ["C.1", "non_compliant", 0.1],
      ["C.2", "partial", 0.5],
      ["C.3", "compliant", 0.9],
    ].map(([ref, status, score]) => ({
      control_ref: ref,
      control_name: `Contrôle ${ref}`,
      status,
      score,
      artifacts: [],
    })),
    summary: { compliant: 1, partial: 1, non_compliant: 1 },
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
vi.mock("@/lib/grc-metrics", () => ({
  computeGrcMetrics: async () => ({
    tenantScore: 0.62,
    completionRate: 0.5,
    phishingReportRate: 0.4,
  }),
}));

import { encryptCisoToken } from "@/lib/ciso-assistant/encryption";
import {
  FILTRES,
  FausseInstance,
  base,
  connexion,
  finDuRun,
} from "@/lib/ciso-assistant/instance.test-util";
import { runCisoSync } from "@/lib/ciso-assistant/sync";

const RACINE = process.cwd();
const lire = (...chemin: string[]) =>
  readFileSync(join(RACINE, ...chemin), "utf8");
/** Le texte sans retours a la ligne : une phrase de JSX tient sur plusieurs. */
const aPlat = (texte: string) =>
  texte.replace(/\{" "\}/g, " ").replace(/\s+/g, " ");

const PRESENTATION = lire("app/integrations/ciso-assistant/page.tsx");
const REFERENCE = lire(
  "app/integrations/ciso-assistant/fonctionnalites/page.tsx",
);
const presentation = aPlat(PRESENTATION);
const reference = aPlat(REFERENCE);
const DOC =
  "https://github.com/Humanix-Cybersecurity/Humanix-Academie/blob/main/docs/INTEGRATION_CISO_ASSISTANT.md";

type Fiche = {
  slug: string;
  interrupteur: string | undefined;
  appels: string[];
  bloc: string;
};

/** Les fiches du tableau FEATURES de la page de reference. */
function fiches(): Fiche[] {
  const tableau =
    /const FEATURES: Feature\[\] = \[([\s\S]*?)\n\];/.exec(REFERENCE)?.[1] ??
    "";
  return tableau
    .split(/\n  \{\n/)
    .slice(1)
    .map((bloc) => ({
      bloc,
      slug: /slug: "([^"]+)"/.exec(bloc)?.[1] ?? "",
      interrupteur: /toggleName: "([^"]+)"/.exec(bloc)?.[1],
      appels: [
        ...(/endpoints: \[([\s\S]*?)\],\n/.exec(bloc)?.[1] ?? "").matchAll(
          /"([^"]+)"/g,
        ),
      ].map((m) => m[1]),
    }));
}

const FICHES = fiches();
const fiche = (slug: string) => {
  const f = FICHES.find((x) => x.slug === slug);
  if (!f) throw new Error(`fiche ${slug} introuvable`);
  return f;
};

describe("la page de reference se lit", () => {
  it("seize fiches, toutes avec un identifiant et des appels", () => {
    expect(FICHES).toHaveLength(16);
    for (const f of FICHES) {
      expect(f.slug).not.toBe("");
      expect(f.appels.length, f.slug).toBeGreaterThan(0);
    }
  });
});

describe("la connexion decrite est le jeton d'acces personnel", () => {
  it.each([
    ["page de presentation", presentation],
    ["page de reference", reference],
  ])("%s : ni compte, ni mot de passe, ni ancienne route", (_nom, page) => {
    expect(page).not.toContain("/api/iam/login/");
    expect(page).not.toMatch(/Knox/);
    expect(page).not.toMatch(/password/i);
    expect(page).not.toMatch(/compte, mot de passe/);
    expect(page).not.toMatch(/mot de passe CISO Assistant/);
    expect(page).not.toMatch(/identifiants CISO Assistant/);
    expect(page).not.toMatch(/\bcreds\b/);
    expect(page).toMatch(/jeton d'accès personnel/);
  });

  it("la console decrite demande une adresse et un jeton, a renouveler", () => {
    expect(presentation).toContain(
      "URL de base et jeton d'accès personnel (chiffré en AES-256-GCM).",
    );
    expect(presentation).toMatch(/à renouveler à son échéance/);
    // Le schema ne montre plus une ouverture de session.
    expect(presentation).toContain("jeton d'accès personnel de CISO Assistant");
  });

  it("la fiche du chiffrement parle du jeton, dit depuis quelle version il existe, et ce qui n'a pas ete essaye", () => {
    const f = aPlat(fiche("chiffrement").bloc);
    expect(f).toMatch(/Le jeton d'accès personnel CISO Assistant est chiffré/);
    expect(f).toContain("Authorization: Token");
    expect(f).toContain("2.5.8");
    expect(f).toContain("Non essayé contre une instance réelle");
  });

  it("le format de stockage annonce est celui du code : deux parties", () => {
    process.env.AUTH_SECRET ??= randomBytes(24).toString("hex");
    const range = encryptCisoToken(randomBytes(32).toString("hex"));
    expect(range.split(":")).toHaveLength(2);
    const annonce = /Format de stockage : ([^ ]+) /.exec(
      fiche("chiffrement").bloc.replace(/\s+/g, " "),
    )?.[1];
    expect(annonce).toBe("iv:chiffré");
  });
});

describe("les interrupteurs annonces sont ceux qui existent", () => {
  const annonces = FICHES.flatMap((f) =>
    f.interrupteur ? [f.interrupteur] : [],
  );
  const formulaire = lire(
    "app/admin/integrations/ciso-assistant/CisoSyncForm.tsx",
  );
  const cases = [
    ...formulaire.matchAll(/type="checkbox"\s+name="([^"]+)"/g),
  ].map((m) => m[1]);
  const action = lire("app/admin/integrations/ciso-assistant/actions.ts");
  const modele =
    /model CisoAssistantConnection \{[\s\S]*?\n\}/.exec(
      lire("prisma/schema.prisma"),
    )?.[0] ?? "";

  it("onze, comme il est ecrit", () => {
    expect(annonces).toHaveLength(11);
    expect(new Set(annonces).size).toBe(11);
    expect(reference).toContain(
      "16 surfaces métier alimentées, 11 interrupteurs indépendants",
    );
    expect(presentation).toContain("Voir les 16 fonctionnalités en détail");
  });

  it("chacun est une case de la console, et reciproquement", () => {
    expect(cases).toContain("verifySSL");
    expect([...annonces].sort()).toEqual(
      cases.filter((c) => c !== "verifySSL").sort(),
    );
  });

  it("chacun est une colonne du schema, lue par l'action", () => {
    for (const nom of annonces) {
      expect(modele, nom).toMatch(new RegExp(`\\n\\s+${nom}\\s+Boolean\\b`));
      expect(action, nom).toContain(`formData.get("${nom}")`);
    }
  });

  it("celui des campagnes n'existe plus nulle part, sauf la colonne conservee", () => {
    expect(annonces).not.toContain("syncCampaigns");
    expect(cases).not.toContain("syncCampaigns");
    expect(action).not.toContain("syncCampaigns");
    expect(lire("lib/ciso-assistant/sync.ts")).not.toContain("syncCampaigns");
    expect(modele).toMatch(/\n\s+syncCampaigns\s+Boolean\b/);
  });
});

describe("les campagnes ne sont plus annoncees", () => {
  it("la page de reference n'a plus de fiche, et dit pourquoi", () => {
    expect(FICHES.map((f) => f.slug)).not.toContain("campaigns");
    expect(REFERENCE).not.toContain("/api/campaigns/");
    expect(REFERENCE).not.toContain("/api/perimeters/");
    expect(REFERENCE).not.toContain("/api/frameworks/");
    const horsPerimetre =
      /Hors périmètre - explicitement([\s\S]*?)<\/section>/.exec(
        REFERENCE,
      )?.[1] ?? "";
    expect(aPlat(horsPerimetre)).toContain(
      "créer une campagne dans CISO Assistant y crée une évaluation de conformité par référentiel chargé",
    );
    expect(aPlat(horsPerimetre)).toMatch(/ne sont plus transmises/);
  });

  it("le client n'a plus de quoi en creer", () => {
    const client = lire("lib/ciso-assistant/client.ts");
    for (const reste of [
      "/api/campaigns/",
      "/api/perimeters/",
      "/api/frameworks/",
      "/api/compliance-assessments/",
      "ensureCampaign",
    ]) {
      expect(client, reste).not.toContain(reste);
    }
  });

  it("le comparatif ne les cite plus, et compte les fiches et les routes du client", () => {
    const comparatif = lire("app/comparatif/page.tsx");
    const ligne =
      /feature: "(Connecteur GRC natif \(CISO Assistant\)[^"]*)",\s*humanix: win\(\s*"([^"]*)"/.exec(
        comparatif,
      );
    expect(ligne, "ligne du comparatif introuvable").not.toBeNull();
    const [, titre, detail] = ligne ?? [];
    expect(`${titre} ${detail}`).not.toMatch(/campa/i);
    expect(titre).toContain(`${FICHES.length} surfaces`);

    // Les routes de CISO Assistant que le client appelle : une par liste,
    // plus le depot de fichier.
    const client = lire("lib/ciso-assistant/client.ts");
    const routes = new Set(
      [...client.matchAll(/["`](\/api\/[a-z-]+\/(?:[a-z-]+\/)?)/g)].map(
        (m) => m[1],
      ),
    );
    expect(client).toContain("/upload/");
    expect(detail).toContain(`${routes.size + 1} routes de l'API`);
  });
});

describe("le responsable est un acteur", () => {
  const f = aPlat(fiche("owner").bloc);

  it("la fiche dit comment l'acteur est trouve, et ce qui se passe sinon", () => {
    expect(f).toContain("GET /api/actors/");
    expect(f).toMatch(/specific\.id/);
    expect(f).toContain("3.10.0");
    expect(f).toMatch(/aucun responsable n'est envoyé/);
    expect(f).toContain("Non essayé contre une instance réelle");
  });

  it("plus aucune page n'affirme qu'un utilisateur est attendu", () => {
    expect(reference).not.toMatch(/Actor UUID/);
    expect(reference).not.toMatch(/User refs/);
    expect(reference).not.toMatch(/User CISO Assistant (correspondant|si)/);
    expect(reference).not.toContain("resolveOwnerUser");
    expect(reference).toContain("resolveOwner(email)");
  });
});

describe("le seuil du scenario de risque", () => {
  it("les pages disent « plus de 30 % », comme le code (comparaison stricte)", () => {
    expect(presentation).toContain("plus de 30 % de contrôles non conformes");
    expect(presentation).not.toMatch(/au moins 30 %/);
    expect(aPlat(fiche("risk-scenarios").bloc)).toMatch(/plus de 30 %/);
    // Le code : strictement plus de 0,3 (sync.test.ts en tient l'effet).
    expect(lire("lib/ciso-assistant/sync.ts")).toContain(
      "if (ratioNonCompliant > 0.3) {",
    );
  });
});

describe("le lien vers la specification", () => {
  it("mene au fichier du depot public, qui existe", () => {
    expect(PRESENTATION).toContain(`href="${DOC}"`);
    expect(existsSync(join(RACINE, "docs/INTEGRATION_CISO_ASSISTANT.md"))).toBe(
      true,
    );
    // Aucune route ne sert ce fichier a la racine du site.
    expect(PRESENTATION).not.toContain('href="/INTEGRATION_CISO_ASSISTANT.md"');
    expect(
      existsSync(join(RACINE, "public/INTEGRATION_CISO_ASSISTANT.md")),
    ).toBe(false);
  });
});

describe("chaque appel annonce est fait par le client, tel qu'annonce", () => {
  // Les appels annonces : « GET /api/evidences/?folder={folderId} »...
  const annonces = FICHES.flatMap((f) =>
    f.appels
      .filter((a) => /^(GET|POST|PATCH) \/api\//.test(a))
      .map((a) => {
        const [method, adresse] = a.split(" ");
        const [chemin, requete = ""] = adresse.split("?");
        return {
          fiche: f.slug,
          texte: a,
          method,
          chemin,
          motif: new RegExp(
            `^${chemin.replace(/\{[^}]+\}/g, "[^/]+").replace(/\//g, "\\/")}$`,
          ),
          parametres: requete
            .split("&")
            .filter(Boolean)
            .map((p) => p.split("=")[0]),
        };
      }),
  );

  const JETON = randomBytes(32).toString("hex");
  const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
  const fetchSpy = vi.mocked(fetchUndici);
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
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    base.vider();
    mockLookup.mockReset();
    mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    instance = new FausseInstance(JETON);
    fetchSpy.mockReset();
    fetchSpy.mockImplementation(instance.repondre as never);
  });

  /** Deux synchronisations, toutes options actives : creations puis mises a jour. */
  async function deuxSynchronisations(): Promise<void> {
    connexion({
      tokenEnc: encryptCisoToken(JETON),
      ownerEmail: "rssi@entreprise.example",
      syncOwnerAsActor: true,
      createAppliedControls: true,
      createFindings: true,
      createRiskScenarios: true,
      createIncidents: true,
      pushMetrologySamples: true,
      syncGroupsAsTeams: true,
      createWorkforceAsset: true,
      syncThreats: true,
      createDashboard: true,
    });
    base.groupes.push({
      id: "g1",
      slug: "comptabilite",
      name: "Comptabilité",
      description: null,
      _count: { members: 12 },
    });
    instance.ajouter("/api/risk-matrices/", { name: "4x4" });
    for (let passe = 0; passe < 2; passe += 1) {
      const { runId } = await runCisoSync({
        tenantId: "t1",
        framework: "NIS2",
        triggeredBy: "u1",
        actor: { userId: "u1", email: "a@entreprise.example", role: "ADMIN" },
      });
      const run = await finDuRun(runId);
      expect(run.status, run.logs).toBe("success");
      // Entre les deux passes, l'actif perd ses etiquettes : la seconde le
      // rattrape par une mise a jour.
      for (const actif of instance.liste("/api/assets/")) {
        actif.filtering_labels = [];
      }
    }
  }

  it("la page annonce plus de trente appels, et ils sont tous lus", () => {
    expect(annonces.length).toBeGreaterThan(30);
    expect(new Set(annonces.map((a) => a.fiche)).size).toBe(13);
  });

  it("le depot du PDF est annonce sur la route d'envoi, pas sur celle de lecture", () => {
    expect(fiche("pdf-signes").appels).toEqual([
      "POST /api/evidences/{id}/upload/",
    ]);
    expect(REFERENCE).not.toContain("/attachment/");
  });

  it("aucun filtre annonce n'est de ceux que CISO Assistant ignore", () => {
    for (const a of annonces) {
      for (const p of a.parametres) {
        const declares =
          a.chemin === "/api/actors/" ? ["search"] : (FILTRES[a.chemin] ?? []);
        expect(declares, a.texte).toContain(p);
      }
    }
    // Les deux que la page annoncait a tort.
    expect(REFERENCE).not.toMatch(/ref_id=\{/);
    expect(REFERENCE).not.toMatch(/label=\{/);
  });

  it("la page dit que le client retrouve lui-meme les menaces et les etiquettes", () => {
    expect(aPlat(fiche("threats-catalog").bloc)).toMatch(
      /ne filtre pas cette liste par <code>ref_id<\/code> : le connecteur/,
    );
    expect(aPlat(fiche("filtering-labels").bloc)).toMatch(
      /ne filtre pas cette liste par <code>label<\/code> : le connecteur/,
    );
  });

  it("chaque appel annonce a ete recu par l'instance, avec ses parametres", async () => {
    await deuxSynchronisations();

    const manquants = annonces.filter(
      (a) =>
        !instance.appels.some(
          (recu) =>
            recu.method === a.method &&
            a.motif.test(recu.path) &&
            a.parametres.every((p) => recu.query.has(p)),
        ),
    );
    expect(manquants.map((a) => `${a.fiche} : ${a.texte}`)).toEqual([]);
  });
});
