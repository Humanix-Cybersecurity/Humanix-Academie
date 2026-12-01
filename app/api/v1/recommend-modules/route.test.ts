// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Test de CONTRAT de la route : authentification, parametres, forme de la
// reponse, et ce qu'elle dit quand rien ne correspond. Le classement lui-meme
// est teste dans lib/threat-modules.test.ts.

import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.fn();
vi.mock("@/lib/api-auth", () => ({
  authenticateApiKey: (...a: unknown[]) => auth(...a),
}));

const saisonFindMany = vi.fn();
vi.mock("@/lib/db", () => ({
  db: { saison: { findMany: (...a: unknown[]) => saisonFindMany(...a) } },
}));

import { GET } from "./route";

function requete(query: string) {
  return new Request(`http://test/api/v1/recommend-modules${query}`, {
    headers: { authorization: "Bearer hxa_x" },
  });
}

const saison = (slug: string, title: string) => ({
  id: `id-${slug}`,
  slug,
  title,
  description: `Saison ${title}`,
  coverEmoji: "*",
  _count: { episodes: 6 },
});

beforeEach(() => {
  auth.mockReset();
  saisonFindMany.mockReset();
  auth.mockResolvedValue({ ok: true, tenantId: "t1", apiKeyId: "k1" });
  saisonFindMany.mockResolvedValue([]);
});

describe("GET /api/v1/recommend-modules", () => {
  it("rend l'erreur de l'authentification, sans rien lire", async () => {
    auth.mockResolvedValue({ ok: false, error: "missing_token", status: 401 });
    const res = await GET(requete("?threat=phishing"));
    expect(res.status).toBe(401);
    expect(saisonFindMany).not.toHaveBeenCalled();
  });

  it("400 sans le parametre threat", async () => {
    const res = await GET(requete(""));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "missing_parameter" });
  });

  it("une menace ecrite en francais rend les saisons de sa cle, dans l'ordre", async () => {
    saisonFindMany.mockResolvedValue([
      saison("cyber-dirigeants", "Cyber pour dirigeants"),
      saison("fraude-president", "Fraude au président & FOVI"),
    ]);
    const res = await GET(requete("?threat=fraude%20au%20pr%C3%A9sident"));
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      query: string;
      recommendations: { slug: string; relevance_score: number }[];
      meta: { query_tokens: string[] };
    };
    expect(j.query).toBe("fraude au président");
    expect(j.recommendations.map((r) => r.slug)).toEqual([
      "fraude-president",
      "cyber-dirigeants",
    ]);
    expect(j.meta.query_tokens).toEqual(["fraude", "president"]);
    // La base n'est interrogee que sur les saisons publiees, globales ou
    // propres au tenant de la cle.
    expect(saisonFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          slug: { in: ["fraude-president", "cyber-dirigeants"] },
          isPublished: true,
          OR: [{ tenantId: null }, { tenantId: "t1" }],
        }),
      }),
    );
  });

  it("n'invente pas une saison que le tenant ne voit pas", async () => {
    saisonFindMany.mockResolvedValue([
      saison("cyber-dirigeants", "Cyber pour dirigeants"),
    ]);
    const res = await GET(requete("?threat=whaling"));
    const j = (await res.json()) as { recommendations: { slug: string }[] };
    expect(j.recommendations.map((r) => r.slug)).toEqual(["cyber-dirigeants"]);
  });

  it("borne limit entre 1 et 20", async () => {
    await GET(requete("?threat=phishing&limit=2"));
    expect(saisonFindMany.mock.calls[0][0].where.slug.in).toEqual([
      "phishing",
      "email-pro",
    ]);
    saisonFindMany.mockClear();
    await GET(requete("?threat=phishing&limit=999"));
    expect(saisonFindMany.mock.calls[0][0].where.slug.in).toHaveLength(5);
  });

  it("quand rien ne correspond, la note donne les mots-cles au lieu d'un renvoi", async () => {
    const res = await GET(requete("?threat=Merci%20de%20votre%20r%C3%A9ponse"));
    expect(res.status).toBe(200);
    const j = (await res.json()) as {
      recommendations: unknown[];
      meta: { note: string };
    };
    expect(j.recommendations).toEqual([]);
    expect(saisonFindMany).not.toHaveBeenCalled();
    // L'ancienne note renvoyait vers /integrations/ciso-assistant, qui ne
    // liste aucun mot reconnu.
    expect(j.meta.note).not.toContain("/integrations/");
    for (const mot of ["phishing", "ransomware", "whaling", "password"]) {
      expect(j.meta.note).toContain(mot);
    }
    expect(j.meta.note).toContain("mot de passe");
  });
});
