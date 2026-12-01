// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Contrat entre le produit et le connecteur Sekoia (connectors/sekoia, Python).
//
// lib/sekoia-exemples.json est lu des deux cotes : ici, on verifie que
// l'export CEF du produit est bien `export_cef` ; dans
// connectors/sekoia/test_humanix_sekoia_connector.py, que le connecteur en
// fait le corps `envoye`.
//
// La forme du corps est celle que documente l'editeur :
//   {"intake_key": "...", "jsons": ["ligne", "ligne"]}
// (docs.sekoia.com, integration/ingestion_methods/https/format, lu le
// 2026-12-01 ; meme forme dans son SDK). Le connecteur envoyait
// {"intake_key", "jsonevent": [{"event": ligne}]}, que rien ne documente.
//
// La suite Python ne tourne pas dans la CI : ce fichier tient aussi, par
// lecture du script, ce qui compte.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FrameworkMapping } from "@/lib/mapping-grc";
import { buildSentinelCef, type SiemEvidence } from "./siem-formatters";
import exemples from "./sekoia-exemples.json";

const lire = (chemin: string) =>
  readFileSync(join(process.cwd(), chemin), "utf8");

const script = lire("connectors/sekoia/humanix_sekoia_connector.py");
const readme = lire("connectors/sekoia/README.md");
const env = lire("connectors/sekoia/.env.sample");
const page = lire("app/integrations/sekoia/page.tsx").replace(/\s+/g, " ");

describe("l'exemple est bien ce que le produit exporte", () => {
  const cef = buildSentinelCef({
    tenant: exemples.organisation,
    framework: { ref: exemples.referentiel } as unknown as FrameworkMapping,
    evidences: exemples.preuves as unknown as SiemEvidence[],
    generatedAt: new Date(exemples.genere_le),
  });

  it("le vrai formateur rend export_cef", () => {
    expect(cef).toBe(exemples.export_cef);
  });

  it("le corps attendu porte ces lignes, en chaines, sous jsons", () => {
    const lignes = cef.split("\n").filter((l) => l.trim());
    expect(lignes).toHaveLength(exemples.preuves.length);
    expect(exemples.envoye).toEqual({
      intake_key: exemples.cle,
      jsons: lignes,
    });
  });

  it("une ligne est une mesure de controle, sans personne", () => {
    for (const ligne of exemples.envoye.jsons) {
      expect(ligne).toMatch(/^CEF:0\|Humanix\|/);
      expect(ligne).toContain("cs5Label=complianceStatus");
      expect(ligne).not.toMatch(/@|suser=|duser=|email/i);
    }
  });
});

describe("le script envoie le corps documente", () => {
  it("des chaines sous jsons, a <base>/batch", () => {
    expect(script).toContain(
      'body = {"intake_key": intake_key, "jsons": chunk}',
    );
    expect(script).toContain('requests.post(f"{intake_url}/batch", json=body');
    expect(script).not.toContain("jsonevent");
    expect(script).not.toMatch(/\{"event": line\}/);
  });

  it("ne compte comme recu que ce que l'intake accuse", () => {
    expect(script).toMatch(/ids = data\.get\("event_ids"\)/);
    expect(script).toContain("received = min(received, len(chunk))");
    expect(script).toContain("failure += len(chunk) - received");
    // Un code 2xx sans event_ids n'est pas un succes.
    expect(script).toMatch(/if received is None:\s+failure \+= len\(chunk\)/);
    expect(script).not.toMatch(/status_code in \(200, 202\)/);
  });

  it("un refus n'est jamais compte comme recu, une ligne vide n'est pas un evenement", () => {
    expect(script).toContain("received = acknowledged(r)");
    expect(script).toMatch(
      /if not 200 <= r\.status_code < 300:\s+failure \+= len\(chunk\)/,
    );
    expect(script).toContain(
      'lines = [line for line in cef_payload.split("\\n") if line.strip()]',
    );
    // Une base ecrite avec sa barre finale ne donne pas "//batch".
    expect(script).toMatch(
      /"SEKOIA_INTAKE_URL", "https:\/\/intake\.sekoia\.io"\s+\)\.rstrip\("\/"\)/,
    );
  });

  it("n'ecrit pas la reponse de l'intake dans les journaux", () => {
    expect(script).not.toMatch(/log\.\w+\([^)]*r\.text/);
  });
});

describe("ce que disent la page, le README et l'exemple d'environnement", () => {
  it("disent que rien n'a ete essaye contre un intake reel", () => {
    expect(page).toContain("essayé contre aucun intake réel");
    expect(readme).toContain("essayé contre aucun intake réel");
    expect(script).toContain("essayé contre aucun intake réel");
  });

  it("emploient les libelles de l'editeur", () => {
    for (const texte of [page, readme, env, script]) {
      expect(texte).not.toContain("Add Intake");
      expect(texte).not.toContain("ArcSight CEF");
      expect(texte).not.toMatch(/Opérations Center/);
      expect(texte).toContain("Copy intake key");
    }
    expect(env).not.toContain("00000000-0000-0000-0000-000000000000");
  });

  it("donnent l'adresse des autres regions", () => {
    for (const texte of [readme, env, script]) {
      expect(texte).toContain("/api/v1/intake-http");
    }
    expect(page).toContain("SEKOIA_INTAKE_URL");
  });

  it("la page ne promet plus ce que les donnees ne permettent pas", () => {
    for (const promesse of [
      /en live/i,
      /score Humanix est inférieur à 50/,
      /événements de signalement phishing - preuve/,
      /Première intégration/,
      /marketplace Sekoia/,
      /priorité d'alerte automatique/,
      /Dashboard maturité humaine/,
    ]) {
      expect(page).not.toMatch(promesse);
    }
    expect(page).toContain("Aucune donnée par personne ne part vers Sekoia");
    expect(page).toContain("ce n'est pas un flux en direct");
    expect(page).toContain("ni tableau de bord ni règle d'alerte");
  });

  it("la limite annoncee de l'export est celle de la route", () => {
    const route = lire("app/api/v1/evidence-export/route.ts");
    expect(route).toMatch(/const RATE_LIMIT_REQUESTS = 10;/);
    expect(route).toMatch(/const RATE_LIMIT_WINDOW_MS = 60 \* 60 \* 1000;/);
    expect(page).toContain("dix appels par heure");
    expect(readme).toContain("10 appels par heure");
  });

  it("la mesure annoncee (0 a 100) est celle de la ligne CEF", () => {
    expect(page).toContain("mesure de 0 à 100");
    expect(exemples.envoye.jsons[0]).toContain("cn1Label=score cn1=57");
  });
});
