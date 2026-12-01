// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Contrat entre le produit et le pont GLPI (connectors/glpi, Python).
//
// Les exemples de lib/webhooks/glpi-exemples.json sont lus des deux cotes :
// ici, on verifie que le produit signe et nomme ses champs comme eux ; dans
// connectors/glpi/test_humanix_glpi_bridge.py, ce que le pont en fait.
//
// La suite Python ne tourne pas dans la CI. Ce fichier tient donc aussi, par
// lecture du script, les deux corrections qui comptent : l'echelle d'urgence
// de GLPI (5 tres haute, 4 haute, 3 moyenne, 2 basse, 1 tres basse) et
// l'echappement de tout ce qui vient du webhook avant d'entrer dans le
// contenu HTML d'un ticket (le sujet d'un message signale est celui du
// courriel d'un attaquant).

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { signPayload } from "./dispatcher";
import { WEBHOOK_EVENTS } from "./events";
import { resumerCampagne } from "@/lib/phishing/resume-campagne";
import exemples from "./glpi-exemples.json";

const lire = (chemin: string) =>
  readFileSync(join(process.cwd(), chemin), "utf8");

const script = lire("connectors/glpi/humanix_glpi_bridge.py");
const readme = lire("connectors/glpi/README.md");
const page = lire("app/integrations/glpi/page.tsx").replace(/\s+/g, " ");

type Enveloppe = {
  event: string;
  data: Record<string, unknown>;
  [cle: string]: unknown;
};
const enveloppes = exemples.evenements.map((e) => ({
  ...e,
  enveloppe: JSON.parse(e.corps) as Enveloppe,
}));

describe("les exemples sont bien ce que le produit emet", () => {
  it.each(exemples.evenements)(
    "$nom : la signature est celle du produit",
    (e) => {
      expect(signPayload(e.corps, exemples.secret)).toBe(e.signature);
    },
  );

  it("l'enveloppe porte les cles que buildPayload ecrit", () => {
    const source = lire("lib/webhooks/dispatcher.ts");
    const bloc = /return JSON\.stringify\(\{\s*event,([\s\S]*?)\}\);\s*\}/.exec(
      source,
    );
    const cles = [
      "event",
      ...[...(bloc?.[1] ?? "").matchAll(/^\s*([a-zA-Z]+)\s*[:,]/gm)].map(
        (m) => m[1],
      ),
    ];
    expect(cles).toEqual([
      "event",
      "eventLabel",
      "tenantId",
      "tenantName",
      "occurredAt",
      "data",
    ]);
    for (const e of enveloppes) {
      expect(Object.keys(e.enveloppe)).toEqual(cles);
    }
  });

  it("phishing.reported : les champs que la route de signalement envoie", () => {
    const route = lire("app/api/phishing/report/route.ts");
    const bloc =
      /fireWebhook\(user\.tenantId, "phishing\.reported", \{([\s\S]*?)\}\)/.exec(
        route,
      );
    const emis = [...(bloc?.[1] ?? "").matchAll(/^\s*([a-zA-Z]+):/gm)].map(
      (m) => m[1],
    );
    expect(emis).toEqual(["userName", "fromAddress", "subject", "source"]);
    for (const e of enveloppes.filter((x) => x.event === "phishing.reported")) {
      expect(Object.keys(e.enveloppe.data)).toEqual(emis);
    }
    expect(Object.keys(WEBHOOK_EVENTS["phishing.reported"].sample)).toEqual(
      emis,
    );
  });

  it("phishing.campaign_completed : le titre et le resume de la campagne", () => {
    const emis = ["campaignTitle", ...Object.keys(resumerCampagne([]))];
    const e = enveloppes.find((x) => x.event === "phishing.campaign_completed");
    expect(Object.keys(e!.enveloppe.data)).toEqual(emis);
  });

  it("evidence.exported : les champs que le pont lit sont emis par la route", () => {
    const route = lire("app/api/v1/evidence-export/route.ts");
    const bloc =
      /fireWebhook\(tenantId, "evidence\.exported", \{([\s\S]*?)\n  \}\)/.exec(
        route,
      );
    for (const champ of ["framework", "format", "controls_count"]) {
      expect(bloc?.[1]).toMatch(new RegExp(`\\b${champ}:`));
    }
  });
});

describe("l'echelle d'urgence de GLPI", () => {
  it("le script la porte : 4 haute, 3 moyenne, 2 basse", () => {
    expect(script).toMatch(/^URGENCY_HIGH = 4$/m);
    expect(script).toMatch(/^URGENCY_MEDIUM = 3$/m);
    expect(script).toMatch(/^URGENCY_LOW = 2$/m);
    // Aucune urgence ecrite en chiffre ailleurs que dans ces constantes.
    expect(script).not.toMatch(/^\s+[1-5],\s*(#.*)?$/m);
  });

  it("un signalement part en urgence haute, un export en urgence basse", () => {
    const bloc = (event: string) =>
      new RegExp(
        `if event == "${event.replace(".", "\\.")}":[\\s\\S]*?(URGENCY_[A-Z]+),\\n\\s+\\)`,
      ).exec(script)?.[1];
    expect(bloc("phishing.reported")).toBe("URGENCY_HIGH");
    expect(bloc("phishing.campaign_completed")).toBe("URGENCY_MEDIUM");
    expect(bloc("evidence.exported")).toBe("URGENCY_LOW");
  });

  it("les exemples, le README et la page annoncent les memes niveaux", () => {
    const attendu: Record<string, string> = {
      "phishing.reported": "Haute (4)",
      "phishing.campaign_completed": "Moyenne (3)",
      "evidence.exported": "Basse (2)",
    };
    for (const e of exemples.evenements) {
      const libelle = attendu[e.event];
      if (!libelle) continue;
      expect(`${e.niveau} (${e.urgence})`).toBe(libelle);
      expect(exemples.echelle_glpi[String(e.urgence) as "2" | "3" | "4"]).toBe(
        e.niveau,
      );
      expect(readme).toContain(libelle);
      expect(page).toContain(libelle);
    }
    for (const faux of ["Haute (2)", "Basse (4)"]) {
      expect(readme).not.toContain(faux);
      expect(page).not.toContain(faux);
    }
  });
});

describe("rien de ce qui vient du webhook n'entre tel quel dans le HTML", () => {
  it("chaque valeur d'un fragment HTML passe par esc, count ou rate", () => {
    const fragments = script
      .split("\n")
      .filter((ligne) => /^\s*f"<(p|pre)>/.test(ligne));
    expect(fragments.length).toBeGreaterThan(10);
    for (const ligne of fragments) {
      const expressions = [...ligne.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]);
      for (const expression of expressions) {
        expect(
          /^(tenant|esc\(.*\)|count\(.*\)|rate\(.*\)|html\.escape\(.*\))$/.test(
            expression.trim(),
          ),
          `non echappe : ${ligne.trim()}`,
        ).toBe(true);
      }
    }
  });

  it("tenant lui-meme est echappe, et esc appelle html.escape", () => {
    expect(script).toContain('tenant = esc(envelope.get("tenantId"), "?")');
    expect(script).toMatch(
      /def esc\([\s\S]*?return html\.escape\(str\(value\), quote=True\)/,
    );
    expect(script).toMatch(/^import html$/m);
  });

  it("le corps est borne avant d'etre lu, la signature verifiee avant le JSON", () => {
    const borne = script.indexOf("if length < 0 or length > MAX_BODY_BYTES:");
    const lecture = script.indexOf("raw = self.rfile.read(length)");
    const signature = script.indexOf("if not verify_signature(raw, signature");
    const json = script.indexOf("payload = json.loads(raw.decode");
    expect(borne).toBeGreaterThan(0);
    expect(borne).toBeLessThan(lecture);
    expect(lecture).toBeLessThan(signature);
    expect(signature).toBeLessThan(json);
  });
});

describe("le pont ne plante pas sur une entree hostile ou une panne", () => {
  it("un corps signe qui n'est pas un objet recoit 400", () => {
    expect(script).toMatch(
      /if not isinstance\(payload, dict\):\s+self\.send_error\(400, "JSON object expected"\)\s+return/,
    );
  });

  it("une panne de GLPI donne 502, pas une exception", () => {
    expect(script).toContain(
      "except (requests.RequestException, KeyError, TypeError, ValueError) as error:",
    );
    expect(script).toContain(
      'self.send_error(502, "GLPI ticket creation failed")',
    );
  });

  it("une signature non ASCII est refusee sans erreur", () => {
    expect(script).toContain(
      'hmac.compare_digest(expected.encode(), signature.encode("utf-8"))',
    );
  });
});

describe("ce que la page et le README disent du pont GLPI", () => {
  it("disent qu'il n'a ete essaye contre aucune instance reelle", () => {
    expect(page).toContain("essayé contre aucune instance GLPI réelle");
    expect(readme).toContain("essayé contre aucune instance GLPI réelle");
  });

  it("ne parlent plus de file, ni de jeton au niveau global, ni de menu qui n'existe pas", () => {
    for (const texte of [page, readme, script]) {
      expect(texte).not.toMatch(/\bfile Sécurité\b|sur la file|votre file/);
      expect(texte).not.toContain("au niveau global");
      expect(texte).not.toContain("Tokens d'API");
      expect(texte).not.toContain("itilcategories_completename");
    }
  });

  it("donnent les libelles de GLPI en francais", () => {
    for (const texte of [page, readme]) {
      expect(texte).toContain("Configuration → Générale → API");
      expect(texte).toContain("Clefs d'accès distant → Jeton d'API");
      expect(texte).toContain("Activer la connexion avec un jeton externe");
    }
  });

  it("le jeton d'application est facultatif, dans le script comme dans les textes", () => {
    expect(script).not.toContain('must_env("GLPI_APP_TOKEN")');
    expect(lire("connectors/glpi/.env.sample")).toMatch(/^GLPI_APP_TOKEN=$/m);
    expect(readme).toMatch(/Facultatif : un jeton d'application/);
  });

  it("la page mene au dossier du depot, et n'emploie pas un domaine d'autrui", () => {
    expect(page).toContain(
      "https://github.com/Humanix-Cybersecurity/Humanix-Academie/tree/main/connectors/glpi",
    );
    expect(page).not.toContain("git clone humanix-glpi-bridge");
    expect(page).not.toContain("exemple.fr");
  });
});
