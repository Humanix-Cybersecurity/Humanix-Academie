// SPDX-License-Identifier: AGPL-3.0-or-later
// L'accueil promet un audit « sans email obligatoire ». Ces tests tiennent la
// promesse : le parcours commence sans adresse, le diagnostic se calcule sans
// serveur, et seule l'etape facultative du PDF enregistre quelque chose.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const { pousse, soumettre } = vi.hoisted(() => ({
  pousse: vi.fn(),
  soumettre: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pousse }) }));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: unknown }) => (
    <a href={href}>{children as never}</a>
  ),
}));
vi.mock("./actions", () => ({ submitAuditFlash: soumettre }));

import AuditWizard from "./AuditWizard";
import AuditResultView, {
  LienExpert,
} from "@/components/audit-flash/AuditResultView";
import { AUDIT_QUESTIONS } from "@/lib/audit-flash/questions";
import { buildAuditResult } from "@/lib/audit-flash/scoring";
import { lienDemo } from "@/lib/demo-mode/lien-demo";

const lire = (chemin: string) =>
  readFileSync(join(process.cwd(), chemin), "utf8");

const reponses = (valeur: "yes" | "no") =>
  Object.fromEntries(AUDIT_QUESTIONS.map((q) => [q.id, valeur]));

describe("le parcours commence sans adresse", () => {
  const html = renderToStaticMarkup(<AuditWizard demo={null} />);

  it("ne demande que l'effectif et le secteur", () => {
    const champs = [...html.matchAll(/<(?:input|select)[^>]*\bid="([^"]+)"/g)]
      .map((m) => m[1])
      .sort();
    expect(champs).toEqual(["sector", "size"]);
  });

  it("n'a ni champ email, ni case de consentement", () => {
    expect(html).not.toMatch(/type="email"/);
    expect(html).not.toMatch(/type="checkbox"/);
    expect(html).toContain("Pas de nom, pas d&#x27;adresse email");
  });

  it("n'appelle pas le serveur au rendu", () => {
    expect(soumettre).not.toHaveBeenCalled();
    expect(pousse).not.toHaveBeenCalled();
  });
});

describe("le diagnostic se calcule sans serveur", () => {
  const source = lire("app/audit-flash/AuditWizard.tsx");

  it("le moteur de score n'importe ni base ni en-tetes", () => {
    for (const f of ["scoring.ts", "questions.ts"]) {
      const code = lire(`lib/audit-flash/${f}`);
      expect(code).not.toMatch(/@\/lib\/db|next\/headers|"use server"/);
    }
  });

  it("pour demarrer et pour voir le resultat, ni adresse ni nom", () => {
    const regle = source.slice(
      source.indexOf("const isContextValid"),
      source.indexOf("const isIdentityValid"),
    );
    expect(regle).toContain("identity.size");
    expect(regle).toContain("identity.sector");
    expect(regle).not.toMatch(/email|companyName|contactName/);
  });

  it("« Voir mon résultat » calcule sur place, sans la server action", () => {
    const voir = source.slice(
      source.indexOf("const handleVoirResultat"),
      source.indexOf("const handleSubmit"),
    );
    expect(voir).toContain("buildAuditResult(");
    expect(voir).not.toContain("submitAuditFlash");
    expect(voir).not.toContain("router.");
    expect(voir).not.toContain("email");
  });

  it("la server action n'est appelee que par l'etape du PDF", () => {
    expect(source.match(/submitAuditFlash\(/g)).toHaveLength(1);
    expect(source.match(/onClick=\{handleSubmit\}/g)).toHaveLength(1);
    const bouton = source.indexOf("onClick={handleSubmit}");
    expect(source.indexOf('id="garder-le-diagnostic"')).toBeLessThan(bouton);
    expect(source.slice(bouton, bouton + 400)).toContain(
      "Enregistrer et obtenir le PDF",
    );
  });

  it("le consentement aux conseils est une case a part, decochee", () => {
    expect(source).toMatch(/consentMarketing: false,/);
    expect(source.match(/type="checkbox"/g)).toHaveLength(1);
    expect(source).toMatch(/checked=\{identity\.consentMarketing\}/);
  });
});

describe("le diagnostic a l'ecran", () => {
  const result = buildAuditResult(reponses("no"), "50-249", "sante");
  const html = renderToStaticMarkup(
    <AuditResultView
      result={result}
      niveauTitre="h2"
      enregistre={false}
      demo={lienDemo(false, undefined)}
      contexte="Diagnostic"
      actions={<LienExpert />}
      apresRisques={<p>bloc facultatif</p>}
    />,
  );

  it("montre le score, le verdict et trois priorites", () => {
    expect(html).toContain(`Score : ${result.score} sur 100`);
    expect(html).toContain(result.verdict.label.replace(/'/g, "&#x27;"));
    expect(result.topRisks).toHaveLength(3);
    expect(html.match(/<article/g)).toHaveLength(3);
    expect(html).toContain("Vos 3 risques prioritaires");
  });

  it("dit que rien n'a ete enregistre, et ne propose pas de PDF", () => {
    expect(html).toContain("Rien n&#x27;a été enregistré");
    expect(html).not.toContain("/api/audit-flash/");
    expect(html).not.toContain("Effacement sur demande");
  });

  it("garde le titre de la page a un seul h1", () => {
    expect(html).not.toMatch(/<h1/);
  });

  it("place le bloc facultatif apres les risques, avant l'offre", () => {
    const i = html.indexOf("bloc facultatif");
    expect(i).toBeGreaterThan(html.indexOf("risques prioritaires"));
    expect(i).toBeLessThan(html.indexOf("Notre recommandation"));
  });

  it("un rapport enregistre garde ses mentions", () => {
    const enregistre = renderToStaticMarkup(
      <AuditResultView
        result={buildAuditResult(reponses("yes"), "1-9", "services")}
        contexte="Audit"
        actions={null}
        demo={null}
      />,
    );
    expect(enregistre).toMatch(/<h1/);
    expect(enregistre).toContain("Effacement sur demande");
    expect(enregistre).toContain("Aucun risque majeur");
  });
});

describe("le bouton de demo du diagnostic", () => {
  const result = buildAuditResult(reponses("no"), "50-249", "sante");
  const rendu = (demo: ReturnType<typeof lienDemo>) =>
    renderToStaticMarkup(
      <AuditResultView
        result={result}
        contexte="Audit"
        actions={null}
        demo={demo}
      />,
    );
  const bouton = (html: string) =>
    html.match(/<a [^>]*>Tester la plateforme en démo.*?<\/a>/)?.[0] ?? null;

  it("hors de l'instance de demo, sort vers la demo publique", () => {
    const a = bouton(rendu(lienDemo(false, undefined)))!;
    expect(a).toContain('href="https://demo.humanix-academie.fr"');
    expect(a).toContain('target="_blank"');
    expect(a).toContain('rel="noopener noreferrer"');
    expect(a).toContain("(nouvel onglet)");
    // /demo repond 404 hors de l'instance de demo : plus aucun lien vers lui.
    expect(rendu(lienDemo(false, undefined))).not.toContain('href="/demo"');
  });

  it("sur l'instance de demo, reste sur place", () => {
    const a = bouton(rendu(lienDemo(true)))!;
    expect(a).toContain('href="/demo"');
    expect(a).not.toContain("target=");
  });

  it("sans demo declaree, le bouton disparait et l'offre reste", () => {
    const html = rendu(lienDemo(false, ""));
    expect(bouton(html)).toBeNull();
    expect(html).toContain("Voir l&#x27;offre détaillée");
  });

  it("les deux pages calculent le lien cote serveur", () => {
    for (const p of [
      "app/audit-flash/page.tsx",
      "app/audit-flash/result/[id]/page.tsx",
    ]) {
      expect(lire(p)).toContain("lienDemo(await estInstanceDemo())");
    }
    expect(lire("components/audit-flash/AuditResultView.tsx")).not.toContain(
      'href="/demo"',
    );
  });
});

describe("les pages ne promettent plus un envoi qui n'existe pas", () => {
  it.each([
    "app/audit-flash/page.tsx",
    "app/audit-flash/opengraph-image.tsx",
    "components/MascotPeek.tsx",
  ])("%s", (f) => {
    const code = lire(f);
    expect(code).not.toMatch(/par e?mail/i);
    expect(code).not.toMatch(/PDF immédiat|PDF brandé/);
  });

  it("aucun envoi d'email dans le code de l'audit flash", () => {
    for (const f of [
      "app/audit-flash/actions.ts",
      "app/audit-flash/AuditWizard.tsx",
    ]) {
      expect(lire(f)).not.toMatch(/sendEmail|nodemailer|@\/lib\/email/);
    }
  });
});
