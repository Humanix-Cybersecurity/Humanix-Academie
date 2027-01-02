// SPDX-License-Identifier: AGPL-3.0-or-later
//
// La grille de conformite juge l'authentification forte (ANSSI M16, SOC 2
// CC6.1) et renvoie ici pour verifier le chiffre. Cette page doit donc compter
// les memes comptes : avant, elle comptait les seuls codes TOTP, sans les cles
// d'acces et comptes suspendus compris.

import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";

const base = vi.hoisted(() => {
  const compte = (id: string, forte: boolean, champs: object = {}) => ({
    id,
    forte,
    name: id,
    email: `${id}@entreprise.example`,
    role: "LEARNER",
    service: null,
    isActive: true,
    coins: 0,
    progress: [],
    groups: [],
    mfaEnabled: false,
    mfaForced: false,
    lockedUntil: null,
    passwordHash: null as string | null,
    ...champs,
  });
  return {
    requetes: [] as unknown[],
    comptes: [
      compte("mot-de-passe-et-code", true, {
        mfaEnabled: true,
        passwordHash: "x",
      }),
      compte("cle", true),
      compte("code-sans-mot-de-passe", false, { mfaEnabled: true }),
      compte("force", false, { mfaForced: true }),
      compte("rien", false),
      compte("suspendu", true, { isActive: false }),
    ],
  };
});

vi.mock("@/app/admin/actions", () => ({}));
// Composant serveur asynchrone, que le rendu synchrone ne sait pas attendre.
vi.mock("@/components/admin/ActiveImpersonationsList", () => ({
  default: () => null,
}));
// La garde de la console a ses propres tests (lib/acces-console.test.ts).
vi.mock("@/lib/acces-console", () => ({
  exigerAdministration: async () => ({}),
}));
vi.mock("@/lib/auth", () => ({
  auth: async () => ({ user: { id: "u1", role: "ADMIN" } }),
}));
vi.mock("@/lib/current-tenant", () => ({
  getCurrentTenantId: async () => "t1",
}));
vi.mock("@/lib/db", () => ({
  db: {
    user: {
      findMany: async ({ where }: { where: object }) => {
        if (!("OR" in where)) return base.comptes;
        base.requetes.push(where);
        return base.comptes.filter((c) => c.forte);
      },
    },
    group: { findMany: async () => [] },
    episode: { count: async () => 0 },
  },
}));

import { AUTHENTIFICATION_FORTE } from "@/lib/conformite/authentification-forte";
import AdminUsersPage from "./page";

it("compte l'authentification forte comme la grille de conformité", async () => {
  const html = renderToStaticMarkup(await AdminUsersPage());
  expect(base.requetes).toEqual([
    { tenantId: "t1", ...AUTHENTIFICATION_FORTE },
  ]);
  expect(html.match(/Authentification forte<\/p><p[^>]*>(\d+)</)?.[1]).toBe(
    "2",
  );
  // Un badge vert par compte fort, y compris celui qui est suspendu.
  const badges = [
    ...html.matchAll(/<span[^>]*w-fit bg-(\w+)-[^>]*>([^<]*)</g),
  ].map((m) => `${m[1]} ${m[2]}`);
  expect(badges).toEqual([
    "emerald 🛡️ 2FA",
    "emerald 🔑 clé d&#x27;accès",
    "amber 🛡️ 2FA",
    "amber ⏳ 2FA forcée",
    "gray 🛡️ off",
    "emerald 🔑 clé d&#x27;accès",
  ]);
  // Seule la pastille ambre du code sans mot de passe s'explique : elle dit
  // pourquoi ce compte n'est pas vert.
  const aides = [...html.matchAll(/<span title="([^"]*)"[^>]*w-fit/g)].map(
    (m) => m[1],
  );
  expect(aides).toHaveLength(1);
  expect(aides[0]).toContain("pas deux facteurs différents");
});
