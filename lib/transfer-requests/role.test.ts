// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le rôle d'une demande de rattachement : qui peut le faire appliquer, et
// comment il se nomme pour la personne invitée.

import { describe, expect, it } from "vitest";
import type { Role } from "@prisma/client";
import { libelleRole, peutEncoreAttribuer } from "./role";

const ROLES: Role[] = ["LEARNER", "MANAGER", "RSSI", "ADMIN", "SUPERADMIN"];

describe("peutEncoreAttribuer", () => {
  it("refuse quand l'auteur de la demande n'a plus accès à l'espace", () => {
    for (const role of ROLES) {
      expect(peutEncoreAttribuer(null, role)).toBe(false);
    }
  });

  it("refuse tout rôle à qui n'invite pas : apprenant, manager", () => {
    for (const role of ROLES) {
      expect(peutEncoreAttribuer("LEARNER", role)).toBe(false);
      expect(peutEncoreAttribuer("MANAGER", role)).toBe(false);
    }
  });

  it.each([
    { auteur: "RSSI", accordes: ["LEARNER", "MANAGER", "RSSI"] },
    { auteur: "ADMIN", accordes: ["LEARNER", "MANAGER", "RSSI", "ADMIN"] },
    { auteur: "SUPERADMIN", accordes: ROLES },
  ] as Array<{ auteur: Role; accordes: Role[] }>)(
    "$auteur attribue jusqu'à son propre rang",
    ({ auteur, accordes }) => {
      for (const role of ROLES) {
        expect(peutEncoreAttribuer(auteur, role)).toBe(accordes.includes(role));
      }
    },
  );
});

describe("libelleRole", () => {
  it("reprend les mots du formulaire d'invitation", () => {
    expect(ROLES.map(libelleRole)).toEqual([
      "Apprenant",
      "Manager",
      "RSSI",
      "Admin",
      "Super-Admin",
    ]);
  });
});
