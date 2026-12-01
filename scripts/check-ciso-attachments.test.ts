// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le script de controle des pieces jointes se connecte par jeton d'acces
// personnel, comme le reste du connecteur : plus d'appel a l'ancienne route
// de connexion, plus de compte ni de mot de passe par defaut.
//
// `fetch` est remplace par une doublure : rien ne part vers une instance.

import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main } from "./check-ciso-attachments";

// Valeur d'essai tiree au hasard : aucun secret n'est ecrit ici.
const JETON = randomBytes(32).toString("hex");
const VARIABLES = [
  "CISO_BASE_URL",
  "CISO_TOKEN",
  "CISO_FOLDER_ID",
  "CISO_USERNAME",
  "CISO_PASSWORD",
] as const;

const initiales = new Map<string, string | undefined>();
const appels: Array<{ url: string; init: RequestInit | undefined }> = [];
let reponse: () => Response;
let sortie: string[];

beforeEach(() => {
  for (const v of VARIABLES) {
    initiales.set(v, process.env[v]);
    delete process.env[v];
  }
  process.env.CISO_BASE_URL = "https://ciso.entreprise.example/";
  process.env.CISO_TOKEN = JETON;
  process.env.CISO_FOLDER_ID = "dossier-1";
  appels.length = 0;
  reponse = () =>
    new Response(
      JSON.stringify({
        results: [
          { name: "Humanix · A.6.3", attachment: "humanix-A.6.3.pdf" },
          { name: "Humanix · A.5.1", attachment: null },
        ],
      }),
      { status: 200 },
    );
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: RequestInit) => {
      appels.push({ url: String(url), init });
      return reponse();
    }),
  );
  sortie = [];
  for (const voie of ["log", "error"] as const) {
    vi.spyOn(console, voie).mockImplementation((...a: unknown[]) => {
      sortie.push(a.map(String).join(" "));
    });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const v of VARIABLES) {
    const valeur = initiales.get(v);
    if (valeur === undefined) delete process.env[v];
    else process.env[v] = valeur;
  }
});

describe("check-ciso-attachments", () => {
  it("lit les preuves du dossier avec le jeton, en un seul appel", async () => {
    expect(await main()).toBe(0);

    expect(appels).toHaveLength(1);
    expect(appels[0].url).toBe(
      "https://ciso.entreprise.example/api/evidences/?folder=dossier-1",
    );
    expect(appels[0].init?.headers).toEqual({
      Authorization: `Token ${JETON}`,
    });
    expect(appels[0].url).not.toContain("/api/iam/");
    expect(sortie.join("\n")).toContain("1/2 evidences avec PDF attaché");
  });

  it("sans jeton, ne part pas, meme si un compte et un mot de passe sont poses", async () => {
    delete process.env.CISO_TOKEN;
    // Ecriture par indice : scripts/audit-env-coverage.ts prendrait un acces
    // pointe pour une variable que le depot lit encore.
    process.env["CISO_USERNAME"] = "connecteur@entreprise.example";
    process.env["CISO_PASSWORD"] = "ancien-mot-de-passe";

    expect(await main()).toBe(1);

    expect(appels).toEqual([]);
    expect(sortie.join("\n")).toContain("CISO_TOKEN");
    expect(sortie.join("\n")).toMatch(/jeton d'accès personnel/);
  });

  it.each([401, 403])(
    "HTTP %i : dit que le jeton est refuse",
    async (status) => {
      reponse = () =>
        new Response(`{"recu":"Authorization: Token ${JETON}"}`, { status });

      expect(await main()).toBe(1);

      expect(sortie.join("\n")).toContain(
        `Jeton refusé, expiré ou révoqué (HTTP ${status})`,
      );
      // Le corps de la reponse, qui recopie le jeton, n'est pas affiche.
      expect(sortie.join("\n")).not.toContain(JETON);
    },
  );

  it("une reponse inattendue n'est pas prise pour une liste vide", async () => {
    reponse = () => new Response("<html>", { status: 502 });

    expect(await main()).toBe(1);

    expect(sortie.join("\n")).toContain("HTTP 502");
    expect(sortie.join("\n")).not.toContain("evidences avec PDF");
  });
});
