// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Contrat entre le connecteur Lucca (connectors/lucca, Python) et les routes
// SCIM du produit.
//
// lib/scim/lucca-exemples.json est lu des deux cotes : les tests Python
// verifient que le connecteur envoie exactement `envoye` ; ici, chaque
// `envoye` est passe aux VRAIES routes SCIM (base simulee) et doit produire
// `effet`. La promesse du connecteur, « au depart, le compte est desactive »,
// est ainsi tenue des deux cotes.
//
// La suite Python ne tourne pas dans la CI : ce fichier tient aussi, par
// lecture du script, ce qui compte.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import exemples from "./lucca-exemples.json";

vi.mock("@/lib/api-auth", async (original) => ({
  ...(await original<typeof import("@/lib/api-auth")>()),
  authenticateApiKey: async () => ({
    ok: true,
    tenantId: "t1",
    apiKeyId: "k1",
    scopes: ["read", "scim"],
  }),
}));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimit: () => ({ ok: true }) }));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://essai.example",
}));
vi.mock("@/lib/onboarding/auto-assign", () => ({
  fireAndForgetAutoAssign: async () => undefined,
}));
vi.mock("@/lib/audit", () => ({
  auditLog: async () => true,
  AuditActions: new Proxy({}, { get: (_cible, nom) => nom }),
}));

type Compte = {
  id: string;
  tenantId: string;
  email: string;
  name: string | null;
  role: string;
  service: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
};
const comptes = new Map<string, Compte>();

vi.mock("@/lib/db", () => {
  const dans = (w: { tenantId: string; email?: string }) =>
    [...comptes.values()].filter(
      (c) =>
        c.tenantId === w.tenantId &&
        (w.email === undefined || c.email === w.email),
    );
  return {
    db: {
      user: {
        count: async (a: { where: { tenantId: string; email?: string } }) =>
          dans(a.where).length,
        findMany: async (a: { where: { tenantId: string; email?: string } }) =>
          dans(a.where),
        findUnique: async (a: { where: { email: string } }) =>
          [...comptes.values()].find((c) => c.email === a.where.email) ?? null,
        findFirst: async (a: { where: { id: string; tenantId: string } }) => {
          const c = comptes.get(a.where.id);
          return c && c.tenantId === a.where.tenantId ? { ...c } : null;
        },
        create: async (a: { data: Partial<Compte> }) => {
          const c = {
            createdAt: new Date("2026-12-01T05:00:00Z"),
            updatedAt: new Date("2026-12-01T05:00:00Z"),
            ...a.data,
            id: `cree${comptes.size + 1}`,
          } as Compte;
          comptes.set(c.id, c);
          return c;
        },
        update: async (a: { where: { id: string }; data: Partial<Compte> }) => {
          const c = comptes.get(a.where.id)!;
          Object.assign(c, a.data);
          return { ...c };
        },
      },
      event: { create: () => Promise.resolve({}) },
    },
  };
});

import { GET, POST } from "@/app/scim/v2/Users/route";
import { PATCH } from "@/app/scim/v2/Users/[id]/route";

const EXT = "urn:humanix:scim:schemas:extension:User:1.0";
const entetes = {
  authorization: "Bearer hxa_x",
  "content-type": "application/scim+json",
};

type Ressource = {
  id: string;
  userName: string;
  displayName: string;
  active: boolean;
  [EXT]: { role: string; service: string | null };
};

/** Un compte de la base tel que le decrit une ressource de l'exemple. */
function poser(r: Ressource) {
  comptes.set(r.id, {
    id: r.id,
    tenantId: "t1",
    email: r.userName,
    name: r.displayName,
    role: r[EXT].role,
    service: r[EXT].service,
    isActive: r.active,
    createdAt: new Date("2026-01-05T08:00:00Z"),
    updatedAt: new Date("2026-01-05T08:00:00Z"),
  });
}

beforeEach(() => {
  comptes.clear();
  // Un compte que Lucca ne connait pas : il ne doit jamais bouger.
  comptes.set("admin", {
    id: "admin",
    tenantId: "t1",
    email: "direction@entreprise.example",
    name: "Direction",
    role: "ADMIN",
    service: null,
    isActive: true,
    createdAt: new Date("2026-01-05T08:00:00Z"),
    updatedAt: new Date("2026-01-05T08:00:00Z"),
  });
});

describe.each(exemples.cas)("$nom", (cas) => {
  const ressources = cas.comptes_humanix as unknown as Ressource[];
  const effet = cas.effet as Record<string, unknown>;

  it("la recherche du connecteur rend la ressource que l'exemple decrit", async () => {
    ressources.forEach(poser);
    const adresse = String(cas.lucca.mail).toLowerCase();
    const res = await GET(
      new Request(
        `http://test/scim/v2/Users?filter=${encodeURIComponent(`userName eq "${adresse}"`)}`,
        { headers: entetes },
      ),
    );
    expect(res.status).toBe(200);
    const j = (await res.json()) as { Resources: Ressource[] };
    expect(j.Resources).toHaveLength(ressources.length);
    if (ressources.length) expect(j.Resources[0]).toMatchObject(ressources[0]);
  });

  it("les vraies routes acceptent ce que le connecteur envoie, avec l'effet attendu", async () => {
    ressources.forEach(poser);
    const cible = ressources[0]?.id;
    for (const envoi of cas.envoye) {
      const res =
        envoi.methode === "POST"
          ? await POST(
              new Request("http://test/scim/v2/Users", {
                method: "POST",
                headers: entetes,
                body: JSON.stringify(envoi.corps),
              }),
            )
          : await PATCH(
              new Request(`http://test/scim/v2/Users/${cible}`, {
                method: "PATCH",
                headers: entetes,
                body: JSON.stringify(envoi.corps),
              }),
              { params: Promise.resolve({ id: cible! }) },
            );
      expect(res.status).toBe(envoi.methode === "POST" ? 201 : 200);
    }

    if (typeof effet.compte === "string") {
      const { compte: _id, ...attendu } = effet;
      expect(comptes.get(effet.compte)).toMatchObject(attendu);
    }
    if (typeof effet.cree === "string") {
      const cree = [...comptes.values()].find((c) => c.email === effet.cree);
      expect(cree).toMatchObject({
        tenantId: "t1",
        role: effet.role,
        service: effet.service,
        isActive: effet.isActive,
      });
    }
    // Le compte que Lucca ne connait pas n'a pas bouge.
    expect(comptes.get("admin")).toMatchObject({
      role: "ADMIN",
      isActive: true,
    });
  });
});

describe("les exemples couvrent la promesse du connecteur", () => {
  it("un depart desactive, une arrivee cree, un retour reactive", () => {
    const effets = exemples.cas.map((c) => c.effet as Record<string, unknown>);
    expect(effets.some((e) => e.compte && e.isActive === false)).toBe(true);
    expect(effets.some((e) => e.cree)).toBe(true);
    expect(exemples.cas.some((c) => c.envoye.length === 0)).toBe(true);
  });
});

const lire = (chemin: string) =>
  readFileSync(join(process.cwd(), chemin), "utf8");
const script = lire("connectors/lucca/humanix_lucca_connector.py");
const readme = lire("connectors/lucca/README.md");
const page = lire("app/integrations/lucca/page.tsx").replace(/\s+/g, " ");

describe("le script lit Lucca comme sa documentation le decrit", () => {
  it("demande les personnes parties, page par page, sans filtre isActive", () => {
    expect(script).toContain('"formerEmployees": "true",');
    expect(script).toContain('"paging": f"{offset},{LUCCA_PAGE}",');
    expect(script).toMatch(/^LUCCA_PAGE = 1000$/m);
    expect(script).not.toContain("isActive");
  });

  it("lit un depart dans dtContractEnd, le dernier jour restant travaille", () => {
    expect(script).toMatch(
      /if end is not None and end < today:\s+return "parti"/,
    );
    expect(script).toMatch(
      /if start is not None and start > today:\s+return "a_venir"/,
    );
  });

  it("ne cree jamais un compte sur une lecture en echec ni sans adresse", () => {
    expect(script).toMatch(
      /if r\.status_code != 200:\s+log\.warning\([^)]*\)\s+return "erreur", None/,
    );
    expect(script).toMatch(/if found == "erreur":\s+return "echecs"/);
    expect(script).toMatch(/if email is None:[\s\S]{0,120}return "ignores"/);
    expect(script).not.toContain("@example.com");
  });

  it("n'envoie jamais le role a la mise a jour, ni DELETE", () => {
    const debut = script.indexOf("def changes(");
    const fin = script.indexOf("def sync_user(");
    expect(script.slice(debut, fin)).not.toMatch(/:role|"role"/);
    expect(script).not.toMatch(/requests\.delete|"delete"/);
  });

  it("attend sur une reponse 429 au lieu de la lire comme une absence", () => {
    expect(script).toMatch(
      /if response\.status_code != 429 or attempt == MAX_ATTEMPTS - 1:\s+break/,
    );
    expect(script).toContain('response.headers.get("Retry-After", "5")');
  });

  it("n'ecrit pas d'adresse au journal", () => {
    const journaux = [...script.matchAll(/log\.\w+\(([^\n]*)/g)].map(
      (m) => m[1],
    );
    expect(journaux.length).toBeGreaterThan(8);
    for (const ligne of journaux) expect(ligne).not.toMatch(/email|mail/);
  });
});

// La suite Python n'est pas lancee par la CI : ces lectures du script y
// tiennent chaque regle que les tests Python prouvent par l'execution.
describe("les regles du script, tenues aussi par la suite du produit", () => {
  it("lit toutes les pages", () => {
    expect(script).toMatch(
      /if len\(items\) < LUCCA_PAGE:\s+break\s+offset \+= LUCCA_PAGE/,
    );
  });

  it("compare l'adresse en minuscules", () => {
    expect(script).toContain("mail = mail.strip().lower()");
  });

  it("ne cree pas de compte a une personne deja partie", () => {
    expect(script).toMatch(/if state == "parti":\s+return "ignores"/);
  });

  it("au depart envoie active: false, une seule fois", () => {
    expect(script).toMatch(
      /if state == "parti":\s+if account\.get\("active"\) is False:\s+return \[\]\s+return \[\{"op": "replace", "path": "active", "value": False\}\]/,
    );
  });

  it("au retour reactive, et suit le nom et le service sans effacer un service", () => {
    expect(script).toMatch(
      /if account\.get\("active"\) is False:\s+ops\.append\(\{"op": "replace", "path": "active", "value": True\}\)/,
    );
    expect(script).toMatch(
      /if account\.get\("displayName"\) != name:\s+ops\.append\(\{"op": "replace", "path": "displayName", "value": name\}\)/,
    );
    expect(script).toContain(
      'if service is not None and extension.get("service") != service:',
    );
  });

  it("envoie la cle Operations, sans accent", () => {
    expect(script).toContain(
      'json={"schemas": [PATCH_OP], "Operations": ops},',
    );
    expect(script).not.toMatch(/Op\u00e9rations/);
  });

  it("en mode d'essai, rend la main avant toute ecriture", () => {
    const creation = script.indexOf(
      'log.info("[ESSAI] personne %s : compte a creer", ref)',
    );
    const post = script.indexOf('call("post"');
    const modification = script.indexOf(
      'log.info("[ESSAI] personne %s : %s", ref, counter)',
    );
    const patch = script.indexOf('"patch",');
    expect(creation).toBeGreaterThan(0);
    expect(creation).toBeLessThan(post);
    expect(modification).toBeGreaterThan(post);
    expect(modification).toBeLessThan(patch);
    expect(script.slice(creation, post)).toContain('return "crees"');
    expect(script.slice(modification, patch)).toContain("return counter");
  });

  it("une ecriture refusee ou une date illisible est un echec, pas un succes", () => {
    expect(script).toMatch(
      /modification refusee, code %s", ref, r\.status_code\)\s+return "echecs"/,
    );
    expect(script).toMatch(
      /creation refusee, code %s", ref, r\.status_code\)\s+return "echecs"/,
    );
    expect(script).toMatch(
      /except ValueError:\s+log\.warning\([^)]*\)\s+return "echecs"/,
    );
  });
});

describe("ce que disent la page et le README du connecteur Lucca", () => {
  it("disent qu'il n'a ete essaye contre aucun compte reel", () => {
    expect(page).toContain("essayé contre aucun compte Lucca réel");
    expect(readme).toContain("essayé contre aucun compte Lucca réel");
  });

  it("ne promettent plus ce que rien ne fait", () => {
    for (const texte of [page, readme]) {
      expect(texte).not.toMatch(/isActive/);
      expect(texte).not.toMatch(/Magic link|lien magique|lien d'accès/i);
      expect(texte).not.toMatch(/onboarding (cyber )?poussé/i);
      expect(texte).not.toMatch(/Mappé automatiquement sur Group SCIM/);
      expect(texte).not.toMatch(/cron horaire|1×\/h|Toutes les heures/);
      expect(texte).not.toContain("Essentielle");
    }
    expect(page).toContain("Aucun courriel n'est envoyé");
    expect(page).toContain("n'est jamais lu ni modifié");
  });

  it("disent comment un depart est lu", () => {
    expect(page).toContain("dtContractEnd");
    expect(page).toContain("formerEmployees=true");
    expect(readme).toContain("formerEmployees=true");
    expect(readme).toContain("le dernier jour est travaillé");
  });

  it("la cle demandee est celle qui ecrit par SCIM", () => {
    expect(page).toContain("« Autoriser l'écriture SCIM »");
    expect(readme).toContain("avec l'écriture SCIM, créée par un compte ADMIN");
  });
});
