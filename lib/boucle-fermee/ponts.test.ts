// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Les ponts de connectors/ appellent POST /api/integrations/edr-trigger. Ce
// fichier tient ce que seul le produit sait : ce que la route comprend.
//
// Pourquoi : jusqu'en decembre 2026 les deux ponts fournis suggeraient
// `trigger_module: "phishing-vigilance"`, une saison qui n'a jamais existe,
// et le pont HarfangLab envoyait des comptes de session Windows la ou la
// route attend des adresses, avec un motif qui ne nommait aucune menace. La
// route repondait 202 : tout avait l'air de marcher, et rien n'etait assigne.
//
// Les ponts sont du Python, que cette suite n'execute pas. Trois gardes :
//
//   1. ponts-exemples.json est partage. Les tests Python de chaque pont
//      (unittest, dans son dossier) verifient qu'il envoie exactement ces
//      corps ; ici, chaque corps passe par la VRAIE route et le VRAI
//      declencheur, base simulee, et doit aboutir a une formation assignee.
//   2. Les sources Python sont lues (comme app/api/cron/methodes.test.ts lit
//      les routes) : champs envoyes, saisons suggerees.
//   3. Les pages et les README ne citent plus ce qu'aucune source ne montre.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

// ---------------------------------------------------------------------------
// La vraie route, le vrai declencheur, une base simulee
// ---------------------------------------------------------------------------

const base = vi.hoisted(() => ({
  annuaire: [] as string[],
  saisons: [] as string[],
  declencheurs: [] as Record<string, unknown>[],
  notifications: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/api-auth", () => ({
  authenticateApiKey: async () => ({
    ok: true,
    tenantId: "t1",
    apiKeyId: "k1",
  }),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/webhooks/dispatcher", () => ({
  fireWebhook: async () => undefined,
}));
vi.mock("./notification", () => ({
  notifierDeclenchement: async (a: Record<string, unknown>) => {
    base.notifications.push(a);
    return true;
  },
}));
vi.mock("@/lib/db", () => {
  const threatTrigger = {
    findUnique: async () => null,
    create: async (a: { data: Record<string, unknown> }) => {
      base.declencheurs.push(a.data);
      return { id: `trig-${base.declencheurs.length}` };
    },
    update: async () => ({}),
  };
  const threatTriggerRecipient = {
    findMany: async () => [],
    createMany: async () => ({ count: 0 }),
    update: async () => ({}),
  };
  const progress = {
    findMany: async () => [],
    createMany: async () => ({ count: 0 }),
  };
  const tx = { threatTrigger, threatTriggerRecipient, progress };
  return {
    db: {
      ...tx,
      // Comme la base : seuls les comptes dont l'adresse est demandee.
      user: {
        findMany: async (a: { where: { email: { in: string[] } } }) =>
          base.annuaire
            .filter((email) => a.where.email.in.includes(email))
            .map((email) => ({
              id: `u-${email}`,
              email,
              name: null,
              firstName: null,
            })),
      },
      // Comme la base : seules les saisons publiees dont le slug est demande.
      saison: {
        findMany: async (a: { where: { slug: { in: string[] } } }) =>
          base.saisons
            .filter((slug) => a.where.slug.in.includes(slug))
            .map((slug) => ({
              id: `s-${slug}`,
              slug,
              title: `Saison ${slug}`,
              episodes: [
                { id: `e-${slug}`, slug: "01-premier", title: "Premier" },
              ],
            })),
      },
      episode: { findUnique: async () => null },
      event: { create: async () => ({}) },
      $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

import { POST } from "@/app/api/integrations/edr-trigger/route";
import {
  rankSaisonSlugsForLiveThreat,
  THREAT_TO_MODULES,
} from "@/lib/threat-modules";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const RACINE = path.resolve(ICI, "..", "..");
const CONNECTEURS = path.join(RACINE, "connectors");
const lire = (...chemin: string[]) =>
  readFileSync(path.join(RACINE, ...chemin), "utf8");

type Corps = {
  source: string;
  logins: string[];
  reason: string;
  verdict?: string;
  subject?: string;
  from_address?: string;
  external_id?: string;
};
type Exemples = {
  annuaire: string[];
  pont_antiphishing: Array<{ nom: string; famille: string; envoye: Corps }>;
  harfanglab: { envoyes: Array<{ famille: string; envoye: Corps }> };
};
const exemples = JSON.parse(
  readFileSync(path.join(ICI, "ponts-exemples.json"), "utf8"),
) as Exemples;

// Les saisons que le produit sait designer : celles de la cartographie.
const SAISONS = [...new Set(Object.values(THREAT_TO_MODULES).flat())];

type Reponse = {
  status: string;
  saison: { slug: string } | null;
  recipients: Record<string, number>;
};

async function declencher(corps: unknown) {
  const res = await POST(
    new Request("http://test/api/integrations/edr-trigger", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer hxa_x",
      },
      body: JSON.stringify(corps),
    }),
  );
  return { code: res.status, json: (await res.json()) as Reponse };
}

beforeEach(() => {
  base.annuaire = [...exemples.annuaire];
  base.saisons = [...SAISONS];
  base.declencheurs = [];
  base.notifications = [];
});

describe("ce que les ponts envoient, passe a la vraie route", () => {
  const cas = [
    ...exemples.pont_antiphishing.map((e) => ({
      nom: `pont anti-hameconnage : ${e.nom}`,
      famille: e.famille,
      envoye: e.envoye,
    })),
    ...exemples.harfanglab.envoyes.map((e) => ({
      nom: `HarfangLab : ${e.famille}`,
      famille: e.famille,
      envoye: e.envoye,
    })),
  ];

  it("les exemples couvrent les deux ponts et leurs familles de menace", () => {
    expect(exemples.pont_antiphishing.length).toBeGreaterThanOrEqual(4);
    expect(exemples.harfanglab.envoyes.map((e) => e.famille).sort()).toEqual([
      "malware",
      "ransomware",
    ]);
    for (const c of cas)
      expect(Object.keys(THREAT_TO_MODULES)).toContain(c.famille);
  });

  it.each(cas)(
    "$nom : une formation est assignee",
    async ({ famille, envoye }) => {
      const { code, json } = await declencher(envoye);
      expect(code).toBe(202);
      expect(json.status).toBe("assigned");
      // Toutes les adresses envoyees sont des comptes, et tous sont servis.
      expect(json.recipients).toMatchObject({
        requested: envoye.logins.length,
        matched: envoye.logins.length,
        assigned: envoye.logins.length,
        notified: envoye.logins.length,
      });
      // La saison est celle que la cartographie classe en tete pour ce que
      // le pont a dit, et elle appartient a la famille annoncee.
      const requete = [
        envoye.reason,
        envoye.subject,
        envoye.from_address,
        envoye.verdict,
      ]
        .filter(Boolean)
        .join(" ");
      expect(json.saison?.slug).toBe(rankSaisonSlugsForLiveThreat(requete)[0]);
      expect(THREAT_TO_MODULES[famille]).toContain(json.saison?.slug);
    },
  );

  it.each(cas)(
    "$nom : chaque information dans son champ",
    async ({ envoye }) => {
      await declencher(envoye);
      expect(base.declencheurs).toHaveLength(1);
      expect(base.declencheurs[0]).toMatchObject({
        source: envoye.source,
        // Aucune saison suggeree : le choix est celui du produit.
        requestedModule: null,
        subject: envoye.subject ?? null,
        fromAddress: envoye.from_address ?? null,
        verdict: envoye.verdict ?? null,
      });
      // L'objet est cite aux destinataires ; il ne l'etait pas tant que le
      // pont le noyait dans `reason`.
      for (const n of base.notifications)
        expect(n.subject ?? null).toBe(envoye.subject ?? null);
      // Le motif ne recopie ni l'objet ni l'expediteur.
      for (const texte of [envoye.subject, envoye.from_address])
        if (texte) expect(envoye.reason).not.toContain(texte);
    },
  );

  it("un pont n'envoie que des adresses", () => {
    for (const c of cas)
      for (const login of c.envoye.logins)
        expect(login).toMatch(/^[^\s@\\]+@[^\s@]+\.[^\s@]+$/);
  });
});

describe("ce que les ponts envoyaient avant", () => {
  // Temoins : ces corps sont ceux des scripts d'avant. Ils disent pourquoi
  // les exemples ci-dessus existent, et que la base simulee ne laisse pas
  // tout passer.
  it("HarfangLab : des comptes de session, donc aucun destinataire", async () => {
    const { code, json } = await declencher({
      source: "harfanglab",
      logins: ["EXEMPLE\\jdupont", "mmartin"],
      trigger_module: "phishing-vigilance",
      reason: "3 alertes EDR sur 4h",
    });
    expect(code).toBe(202);
    expect(json.status).toBe("no_recipients");
  });

  it("HarfangLab : meme avec des adresses, aucune saison", async () => {
    const { json } = await declencher({
      source: "harfanglab",
      logins: [exemples.annuaire[0]],
      trigger_module: "phishing-vigilance",
      reason: "3 alertes EDR sur 4h",
    });
    expect(json.status).toBe("no_match");
    expect(json.saison).toBeNull();
  });

  it("pont anti-hameconnage : assigne grace au mot « Phishing », objet non cite", async () => {
    const { json } = await declencher({
      source: "mailinblack",
      logins: [exemples.annuaire[0]],
      trigger_module: "phishing-vigilance",
      reason:
        "Phishing detecte par mailinblack : de=x@y.example sujet=Votre compte expire",
    });
    expect(json.status).toBe("assigned");
    expect(json.saison?.slug).not.toBe("phishing-vigilance");
    expect(base.notifications[0].subject).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Lecture des sources Python
// ---------------------------------------------------------------------------

function sourcesPython(dossier: string): string[] {
  if (!existsSync(dossier)) return [];
  return readdirSync(dossier).flatMap((nom) => {
    const chemin = path.join(dossier, nom);
    if (nom === "node_modules" || nom.startsWith(".")) return [];
    if (statSync(chemin).isDirectory()) return sourcesPython(chemin);
    return nom.endsWith(".py") && !nom.startsWith("test_") ? [chemin] : [];
  });
}

// Les ponts : les scripts qui appellent la route de la boucle fermee.
const ponts = sourcesPython(CONNECTEURS)
  .map((fichier) => ({
    fichier: path.relative(RACINE, fichier),
    source: readFileSync(fichier, "utf8"),
  }))
  .filter((p) => p.source.includes("/api/integrations/edr-trigger"));

describe("sources des ponts", () => {
  it("trouve les ponts fournis", () => {
    // Sans eux, tout ce qui suit ne comparerait rien.
    expect(ponts.map((p) => p.fichier).sort()).toEqual([
      "connectors/harfanglab/humanix_harfanglab_connector.py",
      "connectors/mailinblack-vade/humanix_antiphishing_bridge.py",
    ]);
  });

  it("chaque pont a ses tests, et ils lisent les exemples partages", () => {
    for (const p of ponts) {
      const tests = path.join(
        RACINE,
        path.dirname(p.fichier),
        `test_${path.basename(p.fichier)}`,
      );
      expect(existsSync(tests), tests).toBe(true);
      expect(readFileSync(tests, "utf8")).toContain("ponts-exemples.json");
    }
  });

  it.each(ponts.map((p) => [p.fichier, p.source] as const))(
    "%s : toute saison suggeree est une saison de la cartographie",
    (_fichier, source) => {
      const suggerees = [
        ...source.matchAll(/["']trigger_module["']\s*:\s*["']([^"']*)["']/g),
      ].map((m) => m[1]);
      for (const slug of suggerees) {
        expect(SAISONS, `trigger_module "${slug}"`).toContain(slug);
      }
    },
  );

  it.each(ponts.map((p) => [p.fichier, p.source] as const))(
    "%s : n'envoie que des champs que la route accepte",
    (_fichier, source) => {
      const schema = /const Schema = z\.object\(\{([\s\S]*?)\n\}\);/.exec(
        lire("app/api/integrations/edr-trigger/route.ts"),
      );
      expect(schema, "schema de la route introuvable").not.toBeNull();
      const acceptes = [
        ...(schema?.[1] ?? "").matchAll(/^ {2}([a-z_]+):/gm),
      ].map((m) => m[1]);
      expect(acceptes).toContain("logins");
      // Le corps envoye : le dictionnaire `body = { ... }` du script.
      const corps = /\n\s+body = \{([\s\S]*?)\n\s+\}/.exec(source);
      expect(corps, "dictionnaire body introuvable").not.toBeNull();
      const envoyes = [
        ...(corps?.[1] ?? "").matchAll(/^\s+["']([a-z_]+)["']\s*:/gm),
      ].map((m) => m[1]);
      expect(envoyes).toEqual(
        expect.arrayContaining(["source", "logins", "reason"]),
      );
      for (const champ of envoyes) expect(acceptes).toContain(champ);
    },
  );

  it("le pont anti-hameconnage ne relaie rien sans jeton", () => {
    const pont = lire(
      "connectors/mailinblack-vade/humanix_antiphishing_bridge.py",
    );
    expect(pont).toContain("hmac.compare_digest");
    expect(pont).toContain('os.environ.get("HOST", "127.0.0.1")');
    expect(pont).not.toContain('"HOST", "0.0.0.0"');
  });

  it("le connecteur HarfangLab n'a plus qu'un sens, et ne lit pas de champ que rien ne montre", () => {
    const hl = lire("connectors/harfanglab/humanix_harfanglab_connector.py");
    expect(hl).not.toContain("logged_user");
    expect(hl).not.toContain("HARFANGLAB_SYSLOG_URL");
    expect(hl).not.toMatch(/add_parser\(\s*["']push["']/);
    expect(hl).toContain("HARFANGLAB_USER_MAP");
  });
});

// ---------------------------------------------------------------------------
// Ce que les pages et les README annoncent
// ---------------------------------------------------------------------------

describe("annonces", () => {
  const PONT = [
    "app/integrations/mailinblack-vade/page.tsx",
    "connectors/mailinblack-vade/README.md",
    "connectors/mailinblack-vade/.env.sample",
  ];
  const HARFANGLAB = [
    "app/integrations/harfanglab/page.tsx",
    "connectors/harfanglab/README.md",
    "connectors/harfanglab/.env.sample",
  ];

  it.each(PONT)(
    "%s : pas de menu ni d'evenement d'editeur que rien ne montre",
    (fichier) => {
      const texte = lire(fichier);
      // Ni Mailinblack ni Vade ne documentent de webhook sortant.
      for (const invente of [
        "phishing.detected",
        "ThreatDetection",
        "Webhook Configuration",
      ])
        expect(texte, invente).not.toContain(invente);
    },
  );

  it.each(HARFANGLAB)("%s : plus de sens « push »", (fichier) => {
    const texte = lire(fichier);
    expect(texte).not.toMatch(/connector\.py push\b/);
    expect(texte).not.toContain("HARFANGLAB_SYSLOG_URL");
    expect(texte).not.toContain("bidirectionnel");
  });

  it("les deux pages et les deux README disent ce qui reste a la charge de l'organisation", () => {
    for (const fichier of PONT.slice(0, 2))
      expect(lire(fichier), fichier).toMatch(/BRIDGE_TOKEN|jeton/);
    for (const fichier of HARFANGLAB.slice(0, 2))
      expect(lire(fichier), fichier).toMatch(/table de correspondance/);
  });

  it("le hub classe les deux ponts en beta : aucun n'a ete essaye sur un compte reel", () => {
    const hub = lire("app/integrations/page.tsx");
    for (const slug of ["harfanglab", "mailinblack-vade"]) {
      const entree = new RegExp(`slug: "${slug}",[\\s\\S]*?\\n  \\},`).exec(
        hub,
      )?.[0];
      expect(entree, slug).toBeDefined();
      expect(entree).toContain('status: "beta"');
      // « Livre : mai 2026 » ne vaut que pour un connecteur livre.
      expect(entree).not.toContain("releasedAt");
    }
  });
});
