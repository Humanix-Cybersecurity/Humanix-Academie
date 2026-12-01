// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Ce que le depot ECRIT de la connexion a CISO Assistant, hors des pages
// publiques (tenues par app/integrations/ciso-assistant/pages.test.ts) : le
// schema, les sources du connecteur, le script Python autonome, ses fichiers
// d'exemple, la documentation.
//
// La connexion par compte et mot de passe n'existe plus : rien ne doit plus
// la lire, la demander ni la decrire. Ces tests lisent les fichiers sans les
// importer ; les commentaires des sources sont ignores la ou c'est le CODE
// qui compte.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { featureMinPlanLabel } from "@/lib/plans";

const RACINE = process.cwd();
const lire = (...chemin: string[]) =>
  readFileSync(join(RACINE, ...chemin), "utf8");
const aPlat = (texte: string) => texte.replace(/\s+/g, " ");

/** Le code d'une source TypeScript, sans ses commentaires. */
function code(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/(^|\s)\/\/.*$/, ""))
    .join("\n");
}

function sources(dossier: string): string[] {
  const trouvees: string[] = [];
  const marcher = (d: string) => {
    for (const e of readdirSync(join(RACINE, d), { withFileTypes: true })) {
      const chemin = `${d}/${e.name}`;
      if (e.isDirectory()) marcher(chemin);
      else if (/\.tsx?$/.test(e.name) && !/\.test(-util)?\.tsx?$/.test(e.name))
        trouvees.push(chemin);
    }
  };
  marcher(dossier);
  return trouvees;
}

// Tout ce qui, dans le produit, touche a la connexion.
const SOURCES = [
  ...sources("lib/ciso-assistant"),
  ...sources("app/admin/integrations/ciso-assistant"),
  ...sources("app/api/admin/ciso-sync"),
  "scripts/check-ciso-attachments.ts",
];

const DOC =
  "https://github.com/Humanix-Cybersecurity/Humanix-Academie/blob/main/docs/INTEGRATION_CISO_ASSISTANT.md";

describe("le schema", () => {
  const modele =
    /model CisoAssistantConnection \{[\s\S]*?\n\}/.exec(
      lire("prisma/schema.prisma"),
    )?.[0] ?? "";

  it("range le jeton chiffre, dans une colonne qui peut etre vide", () => {
    expect(modele).toMatch(/\n\s+tokenEnc\s+String\?\s+@db\.Text\n/);
  });

  it("garde le compte et le mot de passe, obligatoires et marques comme plus lus", () => {
    // Le schema n'evolue que par ajout : on ne retire pas une colonne, et on
    // ne la rend pas facultative non plus. Une valeur nulle y empecherait le
    // retour a la version precedente, dont le `db push` ne saurait plus
    // rendre la colonne obligatoire.
    expect(modele).toMatch(/\n\s+username\s+String\n/);
    expect(modele).toMatch(/\n\s+passwordEnc\s+String\s+@db\.Text\n/);
    const action = lire("app/admin/integrations/ciso-assistant/actions.ts");
    expect(action).toContain('{ username: "", passwordEnc: "" }');
    expect(action).not.toMatch(/(username|passwordEnc): null/);
    const avant = modele.slice(0, modele.indexOf("  username "));
    expect(avant.split("\n").slice(-10).join("\n")).toMatch(/PLUS LUES/);
    expect(avant.split("\n").slice(-10).join("\n")).toMatch(/OBLIGATOIRES/);
  });

  it("garde l'option des campagnes, marquee comme plus lue", () => {
    const avant = modele.slice(0, modele.indexOf("  syncCampaigns "));
    expect(avant.split("\n").slice(-5).join("\n")).toMatch(/PLUS LUE\b/);
    expect(modele).toMatch(/\n\s+syncCampaigns\s+Boolean\s+@default\(false\)/);
  });

  it("ne retire aucune colonne que la version precedente lit", () => {
    for (const colonne of [
      "baseUrl",
      "folderName",
      "ownerEmail",
      "syncOwnerAsActor",
      "enableLiveMode",
      "verifySSL",
      "lastTestStatus",
    ]) {
      expect(modele, colonne).toMatch(new RegExp(`\\n\\s+${colonne}\\s`));
    }
  });
});

describe("les sources du produit", () => {
  it("le parcours trouve les fichiers du connecteur", () => {
    expect(SOURCES).toEqual(
      expect.arrayContaining([
        "lib/ciso-assistant/client.ts",
        "lib/ciso-assistant/sync.ts",
        "lib/ciso-assistant/live-mode.ts",
        "lib/ciso-assistant/encryption.ts",
        "app/admin/integrations/ciso-assistant/actions.ts",
        "app/admin/integrations/ciso-assistant/page.tsx",
        "app/admin/integrations/ciso-assistant/CisoSyncForm.tsx",
        "app/api/admin/ciso-sync/[runId]/stream/route.ts",
      ]),
    );
  });

  it.each(SOURCES)("%s ne lit ni compte ni mot de passe", (fichier) => {
    const c = code(lire(fichier));
    // Lire, c'est « .passwordEnc » ou « .username » ; ecrire null reste permis.
    expect(c).not.toMatch(/\.passwordEnc\b/);
    expect(c).not.toMatch(/\.username\b/);
    expect(c).not.toMatch(/decryptCisoPassword|encryptCisoPassword/);
    expect(c).not.toMatch(/CISO_(USERNAME|PASSWORD)/);
    expect(c).not.toMatch(/formData\.get\("(username|password)"\)/);
  });

  it.each(SOURCES)(
    "%s n'appelle pas l'ancienne route de connexion",
    (fichier) => {
      expect(lire(fichier)).not.toContain("/api/iam/login/");
      expect(code(lire(fichier))).not.toMatch(/\blogin\(/);
    },
  );

  it("seule l'action d'enregistrement touche aux anciennes colonnes, pour les vider", () => {
    const touchent = SOURCES.filter((f) =>
      /\b(passwordEnc|username)\b/.test(code(lire(f))),
    );
    expect(touchent).toEqual([
      "app/admin/integrations/ciso-assistant/actions.ts",
    ]);
    const action = code(lire(touchent[0]));
    expect(action.match(/\bpasswordEnc\b/g)).toEqual(["passwordEnc"]);
    // Videes par une chaine vide : les colonnes restent obligatoires.
    expect(action).toContain('{ username: "", passwordEnc: "" }');
    expect(action).not.toMatch(/(passwordEnc|username): null/);
  });

  it("le formulaire, composant client, n'emmene pas le client de l'API au navigateur", () => {
    // Un composant client qui importerait client.ts tirerait undici et
    // node:dns dans le paquet du navigateur : la construction echouerait.
    const formulaire = lire(
      "app/admin/integrations/ciso-assistant/CisoSyncForm.tsx",
    );
    expect(formulaire).toMatch(/^"use client";/);
    const importes = [...formulaire.matchAll(/from "([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(importes).toContain("@/lib/ciso-assistant/token");
    expect(
      importes.filter(
        (i) => i.includes("ciso-assistant/") && !i.endsWith("/token"),
      ),
    ).toEqual([]);
    // Et ce module-la n'importe rien du tout.
    const jeton = code(lire("lib/ciso-assistant/token.ts"));
    expect(jeton).not.toMatch(/\bimport\b|\brequire\(/);
    expect(jeton).toMatch(/export function maskToken\(/);
  });

  it("le journal de synchronisation n'est ecrit qu'au travers du masque", () => {
    const sync = code(lire("lib/ciso-assistant/sync.ts"));
    // Une seule ecriture brute, dans la fonction qui masque.
    expect(sync.match(/\$executeRaw`/g)).toHaveLength(1);
    expect(sync).toMatch(/maskToken\(/);
  });
});

describe("le script de controle des pieces jointes", () => {
  const exemple = lire(".env.example");

  it(".env.example documente le jeton, plus le compte ni le mot de passe", () => {
    expect(exemple).toMatch(/^CISO_TOKEN=""$/m);
    expect(exemple).toMatch(/^CISO_BASE_URL=""$/m);
    expect(exemple).not.toMatch(/CISO_USERNAME|CISO_PASSWORD/);
  });

  it(".env.example dit ou la connexion se regle vraiment", () => {
    const bloc = aPlat(
      /# CISO ASSISTANT[\s\S]*?CISO_FOLDER_ID=""/.exec(exemple)?.[0] ?? "",
    ).replace(/ # /g, " ");
    expect(bloc).toContain("/admin/integrations/ciso-assistant");
    expect(bloc).toContain("scripts/check-ciso-attachments.ts");
    expect(bloc).toMatch(/jeton d'accès personnel/);
    // Aucune autre source du produit ne lit ces variables.
    const lecteurs = [
      ...sources("lib"),
      ...sources("app"),
      ...sources("scripts"),
    ].filter((f) => /process\.env\.CISO_/.test(lire(f)));
    expect(lecteurs).toEqual(["scripts/check-ciso-attachments.ts"]);
  });
});

describe("le script Python autonome et ses fichiers", () => {
  const script = lire("connectors/ciso-assistant/humanix_ciso_connector.py");
  const exemple = lire("connectors/ciso-assistant/.env.sample");
  const readme = lire("connectors/ciso-assistant/README.md");

  const obligatoires = [...script.matchAll(/must\("([A-Z_]+)"\)/g)].map(
    (m) => m[1],
  );
  const lues = [
    ...obligatoires,
    ...[...script.matchAll(/os\.environ\.get\(\s*"([A-Z_]+)"/g)].map(
      (m) => m[1],
    ),
  ];

  it("lit un jeton, plus de compte ni de mot de passe", () => {
    expect(obligatoires.sort()).toEqual([
      "CISO_BASE_URL",
      "CISO_TOKEN",
      "HUMANIX_API_KEY",
      "HUMANIX_BASE_URL",
    ]);
    expect(lues).not.toContain("CISO_USERNAME");
    expect(lues).not.toContain("CISO_PASSWORD");
    expect(script).not.toContain("/api/iam/login/");
    expect(script).not.toMatch(/def login\b/);
    expect(script).not.toMatch(/ciso_(username|password)/);
  });

  it("le fichier d'exemple et le README documentent ce que le script lit", () => {
    for (const variable of obligatoires) {
      expect(exemple, variable).toMatch(new RegExp(`^${variable}=`, "m"));
      expect(readme + exemple, variable).toContain(variable);
    }
    expect(exemple).not.toMatch(/CISO_USERNAME|CISO_PASSWORD/);
  });

  it("les anciennes variables ne sont citees que pour dire qu'elles ne sont plus lues", () => {
    for (const texte of [script, readme]) {
      const lignes = texte
        .split("\n")
        .filter((l) => /CISO_USERNAME|CISO_PASSWORD/.test(l));
      expect(lignes.length).toBeLessThanOrEqual(2);
      for (const l of lignes) expect(l).toMatch(/ne sont plus lues/);
    }
  });

  it("cite l'offre qui ouvre l'API, celle du code", () => {
    const offre = featureMinPlanLabel("api");
    expect(offre).toBe("Pro");
    for (const [nom, texte] of [
      ["script", script],
      [".env.sample", exemple],
      ["README", readme],
    ]) {
      expect(texte, nom).not.toMatch(/Essentielle/i);
      expect(texte, nom).toMatch(new RegExp(`offre ${offre}\\b`));
    }
  });

  it("n'ecrit plus un ratio suivi de « /100 »", () => {
    expect(script).not.toContain("/100");
    expect(script).toContain("non mesuré");
    expect(aPlat(readme)).toMatch(/pourcentage entier .* « non mesuré »/);
  });

  it("le README mene au depot et a la specification qui existent", () => {
    expect(readme).toContain(DOC);
    expect(existsSync(join(RACINE, "docs/INTEGRATION_CISO_ASSISTANT.md"))).toBe(
      true,
    );
    expect(readme).not.toContain("`/INTEGRATION_CISO_ASSISTANT.md`");
    expect(readme).toContain(
      "git clone --depth 1 https://github.com/Humanix-Cybersecurity/Humanix-Academie.git",
    );
    expect(readme).toContain("cd Humanix-Academie/connectors/ciso-assistant");
    // Ce depot-la n'existe pas.
    expect(readme).not.toMatch(/github\.com\/[^/\s]+\/humanix-ciso-connector/i);
  });

  it("le README dit ce qui n'a pas ete essaye, et comment lancer les tests", () => {
    expect(aPlat(readme)).toMatch(
      /n'a pas été essayé contre une instance réelle/,
    );
    expect(readme).toContain("test_humanix_ciso_connector.py");
    expect(
      existsSync(
        join(
          RACINE,
          "connectors/ciso-assistant/test_humanix_ciso_connector.py",
        ),
      ),
    ).toBe(true);
  });
});

describe("la documentation", () => {
  const doc = lire("docs/INTEGRATION_CISO_ASSISTANT.md");

  it("decrit la connexion par jeton, et rien d'autre", () => {
    expect(doc).not.toContain("/api/iam/login/");
    expect(doc).not.toMatch(/Knox|password|username|mot de passe/i);
    expect(doc).toMatch(/jeton d'accès personnel/);
    expect(doc).toContain("Authorization: Token <jeton>");
    expect(doc).toContain("2.5.8");
  });

  it("dit ou creer le jeton, qu'il expire, et la restriction par adresse", () => {
    const d = aPlat(doc);
    expect(d).toContain("« Personal Access Tokens »");
    expect(d).toContain("« Generate new token »");
    expect(d).toMatch(/de 1 à 365 jours/);
    expect(d).toMatch(/la synchronisation s'arrête/);
    expect(d).toMatch(/adresses autorisées/);
  });

  it("ne dit plus le connecteur valide de bout en bout : il dit ce qui n'a pas ete essaye", () => {
    expect(doc).not.toMatch(/validé bout-en-bout/);
    expect(aPlat(doc)).toMatch(/essayée contre aucune instance réelle/);
  });

  it.each([
    "docs/upgrade.md",
    "docs/configuration.md",
    "docker-compose.yml",
    "docker-entrypoint.sh",
  ])("%s : changer AUTH_SECRET rend illisible le JETON CISO Assistant", (f) => {
    // Commentaires et lignes « echo "..." » ramenes a leur texte.
    const texte = aPlat(
      lire(f)
        .replace(/^\s*(#|echo ")\s?/gm, " ")
        .replace(/"$/gm, ""),
    );
    expect(texte).not.toMatch(/mots de passe SMTP et CISO/);
    expect(texte).toMatch(/jetons? (d'accès personnel )?CISO Assistant/);
  });
});
