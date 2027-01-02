// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La page publique /integrations/scim ne dit que ce que le code fait.
//
// Elle annoncait SUPERADMIN parmi les roles attribuables (le code le refuse,
// et c'est voulu) et une adresse "unique par tenant" (elle est unique sur
// toute la plateforme). Ces tests lisent la page et la confrontent au code.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  applyScimPatch,
  coerceScimRole,
  scimToPrismaReplace,
} from "@/lib/scim/mapper";
import {
  scimAddressChanges,
  scimAddressRefusal,
  scimTargetRefusal,
  scimWriteRefusal,
} from "@/lib/scim/access";

const page = readFileSync(
  join(process.cwd(), "app/integrations/scim/page.tsx"),
  "utf8",
).replace(/\s+/g, " ");

const compte = {
  id: "u1",
  email: "camille@entreprise.example",
  name: "Camille Martin",
  role: "LEARNER",
  service: null,
  isActive: true,
  createdAt: new Date("2026-01-05T08:00:00Z"),
  updatedAt: new Date("2026-01-05T08:00:00Z"),
};

describe("page /integrations/scim : les roles", () => {
  const TOUS = ["LEARNER", "MANAGER", "RSSI", "ADMIN", "SUPERADMIN"];
  const attribuables = TOUS.filter((r) => coerceScimRole(r) === r);
  const note = /notes="(LEARNER[^"]*)"/.exec(page)?.[1] ?? "";

  it("la ligne des roles est lue", () => {
    expect(note).toContain("LEARNER");
  });

  it("annonce exactement les roles que le code attribue", () => {
    const annonces = TOUS.filter((r) => new RegExp(`\\b${r}\\b`).test(note));
    expect(annonces).toEqual(attribuables);
  });

  it("n'annonce jamais SUPERADMIN parmi les roles attribuables", () => {
    expect(coerceScimRole("SUPERADMIN")).toBe("LEARNER");
    expect(note).not.toContain("SUPERADMIN");
    // La seule mention de ce role sur la page est celle du refus.
    expect(page.match(/SUPERADMIN/g)).toHaveLength(1);
    expect(page).toContain("Un compte SUPERADMIN ne se gère pas par SCIM");
  });
});

describe("page /integrations/scim : l'adresse", () => {
  it("dit l'unicite que le schema impose", () => {
    const schema = readFileSync(
      join(process.cwd(), "prisma/schema.prisma"),
      "utf8",
    );
    const modele = /model User \{[\s\S]*?\n\}/.exec(schema)?.[0] ?? "";
    // Unique sur toute la plateforme, pas par organisation.
    expect(modele).toMatch(/^\s*email\s+String\s+@unique/m);
    expect(page).not.toMatch(/unique par (tenant|organisation)/i);
    expect(page).toContain("unique sur toute la plateforme");
  });

  it("dit que l'adresse est enregistree en minuscules, et c'est vrai", () => {
    expect(page).toContain("enregistré en minuscules");
    expect(
      scimToPrismaReplace({ userName: "Camille@Entreprise.Example" })?.email,
    ).toBe("camille@entreprise.example");
  });
});

describe("page /integrations/scim : ce que PATCH prend en charge", () => {
  const paragraphe =
    /Ce que PATCH prend en charge([\s\S]*?)<\/ul>/.exec(page)?.[1] ?? "";
  const points = [...paragraphe.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(
    (m) => m[1],
  );
  const codesDe = (texte: string) =>
    [...texte.matchAll(/<code>([^<]+)<\/code>/g)].map((m) => m[1]);
  const point = (amorce: string) =>
    points.find((p) => p.trim().startsWith(amorce)) ?? "";

  const operations = codesDe(point("Les opérations")).filter(
    (c) => c !== "path" && c !== "value",
  );
  const pris = codesDe(point("Les attributs"));
  // Dans ce point, ce qui precede "est ignoré" est ignore ; ce qui suit est
  // le conseil (passer par displayName et userName).
  const ignores = codesDe(point("Tout autre chemin").split("est ignoré")[0]);

  const appliquer = (path: string, value: unknown) =>
    applyScimPatch(compte, [{ op: "replace", path, value }]);

  it("les quatre points du paragraphe sont lus", () => {
    expect(points).toHaveLength(4);
    expect(operations).toEqual(["add", "replace", "remove"]);
    expect(pris).toEqual(["active", "userName", "displayName"]);
    expect(ignores).toEqual(["name.givenName", 'emails[type eq "work"].value']);
  });

  it("chaque attribut annonce comme pris en charge change bien le compte", () => {
    for (const path of pris) {
      const update = appliquer(path, path === "active" ? false : "valeur");
      expect(Object.keys(update), `annonce mais ignore : ${path}`).toHaveLength(
        1,
      );
    }
    expect(appliquer("active", false)).toEqual({ isActive: false });
    expect(appliquer("userName", "c.martin@entreprise.example")).toEqual({
      email: "c.martin@entreprise.example",
    });
    expect(appliquer("displayName", "Camille Bernard")).toEqual({
      name: "Camille Bernard",
    });
  });

  it("le role et le service de l'extension sont appliques", () => {
    expect(point("Les attributs")).toMatch(
      /le rôle et le service de l'extension Humanix/,
    );
    const ext = "urn:humanix:scim:schemas:extension:User:1.0";
    expect(
      applyScimPatch(compte, [
        { op: "replace", path: `${ext}:role`, value: "MANAGER" },
        { op: "replace", path: `${ext}:service`, value: "Direction" },
      ]),
    ).toEqual({ role: "MANAGER", service: "Direction" });
  });

  it("chaque chemin dit ignore l'est, sans erreur", () => {
    for (const path of ignores) {
      expect(appliquer(path, "valeur"), `dit ignore : ${path}`).toEqual({});
    }
  });

  it("les operations annoncees sont acceptees, sans casse", () => {
    for (const op of operations) {
      expect(() =>
        applyScimPatch(compte, [
          { op: op.toUpperCase(), path: "active", value: true },
        ]),
      ).not.toThrow();
    }
  });

  it("la forme sans path, annoncee, est lue", () => {
    expect(point("Les opérations")).toMatch(/ou sans \(forme d'Okta/);
    expect(
      applyScimPatch(compte, [{ op: "replace", value: { active: false } }]),
    ).toEqual({ isActive: false });
  });

  it("le refus annonce (erreur 400) est bien un refus", () => {
    expect(point("Une opération mal formée")).toContain("erreur 400");
    expect(() => appliquer("active", "peut-etre")).toThrow();
    expect(() => applyScimPatch(compte, [{ path: "active" }])).toThrow();
  });

  it("la forme en chaine de Microsoft Entra ID est annoncee et lue", () => {
    expect(page).toMatch(/« False » et « True » en chaîne/);
    expect(appliquer("active", "False")).toEqual({ isActive: false });
  });
});

describe("page /integrations/scim : droits et journal", () => {
  const carte = /Droits et journal([\s\S]*?)<\/ul>/.exec(page)?.[1] ?? "";

  it("la carte est lue", () => {
    expect(carte.match(/<li>/g)).toHaveLength(5);
  });

  it("une cle ordinaire recoit 403 sur toute ecriture, comme annonce", () => {
    expect(page).toMatch(
      /une clé ordinaire lit .* erreur 403 sur toute écriture/,
    );
    const lecture = { ok: true, tenantId: "t1", scopes: ["read" as const] };
    expect(scimWriteRefusal(lecture)?.status).toBe("403");
    expect(
      scimWriteRefusal({ ...lecture, scopes: ["read", "scim"] }),
    ).toBeNull();
  });

  it("la case citee est celle du formulaire de la console", () => {
    const formulaire = readFileSync(
      join(process.cwd(), "components/ApiKeysManager.tsx"),
      "utf8",
    ).replace(/&apos;/g, "'");
    expect(page).toContain("« Autoriser l'écriture SCIM »");
    expect(formulaire).toContain("Autoriser l'écriture SCIM.");
    // La case que l'action lit (app/admin/api-keys/actions.ts).
    expect(formulaire).toContain('<input type="checkbox" name="scim"');
    expect(formulaire).not.toMatch(/name="scopes"/);
  });

  it("PUT conserve ce qui n'est pas envoye, comme annonce", () => {
    expect(carte).toMatch(
      /<code>PUT<\/code> remplace ce qui est envoyé\. Le rôle, le service et l'état actif absents du corps sont conservés/,
    );
    expect(
      scimToPrismaReplace({ userName: "camille@entreprise.example" }),
    ).toEqual({ email: "camille@entreprise.example", name: null });
  });

  it("un compte SUPERADMIN est refuse, un compte ADMIN ne l'est pas", () => {
    expect(scimTargetRefusal({ role: "SUPERADMIN" })?.status).toBe("403");
    expect(scimTargetRefusal({ role: "ADMIN" })).toBeNull();
  });

  it("un changement d'adresse fait repartir le compte d'un lien de connexion, comme annonce", () => {
    expect(carte).toMatch(
      /Un changement d'adresse de connexion \(<code>userName<\/code>\) fait repartir le compte d'un lien de connexion/,
    );
    // Ce que la page nomme, le code le retire (lib/moyens-de-connexion.ts).
    const retrait = readFileSync(
      join(process.cwd(), "lib/moyens-de-connexion.ts"),
      "utf8",
    );
    for (const [annonce, retire] of [
      ["son mot de passe", "passwordHash: null"],
      ["ses clés d'accès", "tx.webAuthnCredential.deleteMany"],
      ["son second facteur", "mfaSecret: null"],
    ]) {
      expect(carte).toContain(annonce);
      expect(retrait).toContain(retire);
    }
    // La route applique ce retrait dans l'ecriture qui change l'adresse.
    const route = readFileSync(
      join(process.cwd(), "app/scim/v2/Users/[id]/route.ts"),
      "utf8",
    );
    expect(route).toMatch(
      /db\.\$transaction\(async \(tx\) => \{[\s\S]*?emailVerified: null[\s\S]*?retirerMoyensDeConnexion\(tx, user\.id\)/,
    );
    expect(
      scimAddressChanges(compte, { email: "c.martin@entreprise.example" }),
    ).toBe(true);
  });

  it("la meme adresse avec une autre casse ne change rien, comme annonce", () => {
    expect(carte).toContain(
      "Réécrire la même adresse avec une autre casse ne change rien.",
    );
    expect(
      scimAddressChanges(compte, { email: "Camille@Entreprise.Example" }),
    ).toBe(false);
    // Une ecriture qui ne porte pas d'adresse non plus.
    expect(scimAddressChanges(compte, {})).toBe(false);
  });

  it("un compte qui detient un acces a un autre espace ne change pas d'adresse, comme annonce", () => {
    expect(carte).toMatch(
      /Un compte qui détient un accès à un autre espace ne change pas d'adresse par SCIM : la demande reçoit une erreur 403/,
    );
    expect(scimAddressRefusal(1)?.status).toBe("403");
    expect(scimAddressRefusal(3)?.status).toBe("403");
    expect(scimAddressRefusal(0)).toBeNull();
    // Le message du refus dit ce que la page dit : l'acces doit etre retire.
    expect(carte).toContain("n'a pas retiré cet accès");
    expect(scimAddressRefusal(1)?.detail).toContain("must withdraw first");
  });
});

describe("page /integrations/scim : ce qui a ete essaye", () => {
  it("dit que les routes n'ont ete essayees contre aucun annuaire reel", () => {
    expect(page).toContain("En bêta.");
    expect(page).toContain(
      "elles n'ont été essayées contre aucun annuaire réel",
    );
  });

  it("ne se dit plus compatible avec tous les annuaires", () => {
    expect(page).not.toMatch(/Compatible avec tous/i);
    expect(page).not.toMatch(/zéro création manuelle.*automatiquement/);
  });
});
