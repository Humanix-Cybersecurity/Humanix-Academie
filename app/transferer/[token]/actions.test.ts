// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le rattachement d'un compte à un autre espace, de l'invitation à
// l'acceptation.
//
// LA RÈGLE
//
//   Le rôle d'un compte se décide dans l'espace qui l'accueille. La personne
//   qui invite le choisit dans le formulaire, sous la hiérarchie habituelle
//   (lib/role-hierarchy.ts) ; la demande le porte ; l'acceptation l'applique.
//   Ce que le compte tenait de l'espace quitté, son rôle et ses groupes, ne
//   suit pas. C'est la même issue que pour un compte créé par invitation.
//
//   Ses moyens de connexion ne suivent pas non plus. La demande est acceptée
//   par qui reçoit le courrier à cette adresse : c'est tout ce que l'espace
//   rejoint sait du compte. Il y entre donc comme un compte invité, par un
//   lien de connexion, et les sessions ouvertes avant se ferment.
//
// POURQUOI REJOUER LES DEUX ACTIONS
//
//   La règle ne se lit que sur l'état final, après deux actions faites par
//   deux comptes : inviteUser, puis acceptTransfer. Les tests les enchaînent
//   donc sur une base en mémoire (lib/transfer-requests/base-factice.ts) et
//   regardent ce que le compte est devenu, et ce qu'il peut faire ensuite.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Role } from "@prisma/client";

vi.mock("@/lib/db", async () => {
  const { base } = await import("@/lib/transfer-requests/base-factice");
  return { db: base.db };
});
vi.mock("@/lib/auth", async () => {
  const { base } = await import("@/lib/transfer-requests/base-factice");
  return { auth: async () => base.session() };
});
// Sans sous-domaine, l'espace actif est l'espace d'origine du compte
// connecté : c'est ce que rend lib/current-tenant.ts dans ce cas.
vi.mock("@/lib/current-tenant", async () => {
  const { base } = await import("@/lib/transfer-requests/base-factice");
  return {
    getCurrentTenantId: async () => {
      const session = base.session();
      if (!session) throw new Error("no_tenant");
      return session.user.tenantId;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

type Courriel = { to: string; ctx: { roleLabel: string } };
const courriels: Courriel[] = [];
vi.mock("@/lib/transfer-requests/email", () => ({
  sendTransferRequestEmail: async (courriel: Courriel) => {
    courriels.push(courriel);
    return { ok: true };
  },
}));

import { changeUserRole, deleteUser, inviteUser } from "@/app/admin/actions";
import { base, type CompteFactice } from "@/lib/transfer-requests/base-factice";
import { acceptTransfer, rejectTransfer } from "./actions";

const ROLES: Role[] = ["LEARNER", "MANAGER", "RSSI", "ADMIN"];

/** Deux espaces : celui qui invite, et celui où le compte visé existe déjà. */
function decor(roleAilleurs: Role, roleInviteur: Role = "ADMIN") {
  const societe = base.espace("Société");
  const ailleurs = base.espace("Ailleurs");
  return {
    societe,
    ailleurs,
    inviteur: base.compte(
      societe.id,
      "camille@entreprise.example",
      roleInviteur,
    ),
    collegue: base.compte(societe.id, "sasha@entreprise.example", "LEARNER"),
    cible: base.compte(
      ailleurs.id,
      "dominique@entreprise.example",
      roleAilleurs,
    ),
  };
}

function inviter(inviteur: CompteFactice, email: string, role: Role) {
  base.connecter(inviteur.id);
  const formulaire = new FormData();
  formulaire.set("email", email);
  formulaire.set("role", role);
  return inviteUser(formulaire);
}

function accepter(compte: CompteFactice, token: string) {
  base.connecter(compte.id);
  return acceptTransfer(token);
}

/** Invite puis rend la demande en attente qui en résulte. */
async function demander(
  d: ReturnType<typeof decor>,
  role: Role,
  inviteur: CompteFactice = d.inviteur,
) {
  await inviter(inviteur, d.cible.email, role);
  const demande = base
    .demandesPour(d.cible.email)
    .find(
      (x) =>
        x.status === "PENDING" && x.requestedByTenantId === inviteur.tenantId,
    );
  if (!demande) throw new Error("aucune demande en attente");
  return demande;
}

beforeEach(() => {
  base.vider();
  courriels.length = 0;
});

describe("le rôle après un rattachement est celui de l'invitation", () => {
  const CAS = ROLES.flatMap((ailleurs) =>
    ROLES.map((choisi) => ({ ailleurs, choisi })),
  );

  it.each(CAS)(
    "compte $ailleurs dans son espace, invité comme $choisi",
    async ({ ailleurs, choisi }) => {
      const d = decor(ailleurs);

      expect(await inviter(d.inviteur, d.cible.email, choisi)).toEqual({
        ok: true,
        mode: "transfer_requested",
      });
      const [demande] = base.demandesPour(d.cible.email);
      expect(demande.role).toBe(choisi);

      expect(await accepter(d.cible, demande.token)).toEqual({
        ok: true,
        action: "accepted",
      });
      expect(base.lireCompte(d.cible.id)).toMatchObject({
        tenantId: d.societe.id,
        role: choisi,
      });
    },
  );

  it("un compte invité comme apprenant n'administre pas l'espace rejoint", async () => {
    const d = decor("ADMIN");
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    base.connecter(d.cible.id);
    await expect(deleteUser(d.collegue.id)).rejects.toThrow("forbidden");
    await expect(changeUserRole(d.collegue.id, "ADMIN")).rejects.toThrow(
      "forbidden",
    );
    expect(base.lireCompte(d.collegue.id).role).toBe("LEARNER");
  });

  it("le compte rejoint l'espace sous le rang de la personne qui l'invite", async () => {
    const d = decor("ADMIN", "RSSI");
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    expect(base.lireCompte(d.cible.id).role).toBe("LEARNER");
  });

  it("la hiérarchie de l'invitation vaut aussi pour un compte qui existe déjà", async () => {
    const d = decor("LEARNER", "RSSI");

    await expect(inviter(d.inviteur, d.cible.email, "ADMIN")).rejects.toThrow(
      "forbidden_role_hierarchy",
    );
    expect(base.demandesPour(d.cible.email)).toHaveLength(0);
  });

  it("les groupes de l'espace quitté ne suivent pas", async () => {
    const d = decor("MANAGER");
    base.groupe(d.ailleurs.id, [d.cible.id]);
    const demande = await demander(d, "LEARNER");

    await accepter(d.cible, demande.token);

    expect(base.groupesDe(d.cible.id)).toEqual([]);
  });

  it("le courriel de demande nomme le rôle choisi", async () => {
    const d = decor("LEARNER");
    await inviter(d.inviteur, d.cible.email, "MANAGER");

    await vi.waitFor(() => expect(courriels).toHaveLength(1));
    expect(courriels[0].to).toBe(d.cible.email);
    expect(courriels[0].ctx.roleLabel).toBe("Manager");
  });
});

describe("le compte rejoint l'espace sans les moyens de connexion qu'il avait", () => {
  const TOUS = [
    "passwordHash",
    "passwordUpdatedAt",
    "mfaSecret",
    "mfaEnabledAt",
    "mfaBackupCodesHash",
    "mfaEnabled",
    "webAuthnCredential",
    "passwordResetToken",
    "account",
    "session",
  ];

  it("la base factice sait munir un compte de tous ses moyens de connexion", () => {
    const d = decor("LEARNER");
    expect(base.moyensDeConnexion(d.cible.id)).toEqual([]);
    base.munir(d.cible.id);
    expect(base.moyensDeConnexion(d.cible.id)).toEqual(TOUS);
  });

  it.each(ROLES)(
    "invité comme %s : mot de passe, second facteur, clés d'accès, jetons et identités liées sont retirés",
    async (role) => {
      const d = decor("LEARNER");
      base.munir(d.cible.id);
      const demande = await demander(d, role);

      expect(await accepter(d.cible, demande.token)).toEqual({
        ok: true,
        action: "accepted",
      });

      expect(base.lireCompte(d.cible.id)).toMatchObject({
        tenantId: d.societe.id,
        role,
      });
      expect(base.moyensDeConnexion(d.cible.id)).toEqual([]);
    },
  );

  it("les moyens de connexion des autres comptes ne bougent pas", async () => {
    const d = decor("LEARNER");
    base.munir(d.cible.id);
    base.munir(d.collegue.id);
    base.munir(d.inviteur.id);
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    expect(base.moyensDeConnexion(d.collegue.id)).toEqual(TOUS);
    expect(base.moyensDeConnexion(d.inviteur.id)).toEqual(TOUS);
  });

  it("l'obligation de second facteur posée par l'administration reste", async () => {
    const d = decor("LEARNER");
    base.munir(d.cible.id);
    base.modifierCompte(d.cible.id, { mfaForced: true });
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    expect(base.lireCompte(d.cible.id).mfaForced).toBe(true);
  });

  it("une session ouverte avant le rattachement ne vaut plus après lui", async () => {
    const d = decor("LEARNER");
    // Un autre navigateur, resté connecté au compte avant l'invitation.
    const ancienne = base.connecter(d.cible.id);
    const demande = await demander(d, "ADMIN");
    await accepter(d.cible, demande.token);

    base.reprendre(ancienne);
    expect(base.session()).toBeNull();
    // Elle n'administre donc pas l'espace rejoint.
    await expect(deleteUser(d.collegue.id)).rejects.toThrow();
    await expect(changeUserRole(d.collegue.id, "ADMIN")).rejects.toThrow();
    expect(base.lireCompte(d.collegue.id)).toMatchObject({
      tenantId: d.societe.id,
      role: "LEARNER",
      isActive: true,
    });
  });

  it("la session qui a servi à accepter se ferme elle aussi", async () => {
    const d = decor("LEARNER");
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    // Sans nouvelle connexion, il n'y a plus de session.
    expect(base.session()).toBeNull();
  });

  it("une nouvelle connexion ouvre l'espace rejoint, avec le rôle de l'invitation", async () => {
    const d = decor("ADMIN");
    const demande = await demander(d, "MANAGER");
    await accepter(d.cible, demande.token);

    base.connecter(d.cible.id);
    expect(base.session()?.user).toMatchObject({
      id: d.cible.id,
      email: d.cible.email,
      tenantId: d.societe.id,
      role: "MANAGER",
    });
  });

  it.each<
    [string, (d: ReturnType<typeof decor>, token: string) => Promise<unknown>]
  >([
    ["acceptée par un autre compte", (d, token) => accepter(d.collegue, token)],
    [
      "acceptée sans session",
      (_d, token) => {
        base.connecter(null);
        return acceptTransfer(token);
      },
    ],
    [
      "refusée",
      (d, token) => {
        base.connecter(d.cible.id);
        return rejectTransfer(token);
      },
    ],
    [
      "annulée entre sa lecture et l'écriture",
      (d, token) => {
        const [demande] = base.demandesPour(d.cible.email);
        base.entreLectureEtEcriture(() =>
          base.modifierDemande(demande.id, { status: "REVOKED" }),
        );
        return accepter(d.cible, token);
      },
    ],
    [
      "lancée par un compte suspendu depuis",
      (d, token) => {
        base.modifierCompte(d.inviteur.id, { isActive: false });
        return accepter(d.cible, token);
      },
    ],
  ])("une demande %s ne retire rien", async (_cas, agir) => {
    const d = decor("LEARNER");
    base.munir(d.cible.id);
    const demande = await demander(d, "LEARNER");

    await agir(d, demande.token);

    expect(base.lireCompte(d.cible.id).tenantId).toBe(d.ailleurs.id);
    expect(base.moyensDeConnexion(d.cible.id)).toEqual(TOUS);
  });

  it.each([
    "webAuthnCredential",
    "passwordResetToken",
    "account",
    "session",
  ] as const)(
    "une panne pendant le retrait (%s) ne laisse rien à moitié : le compte n'a pas bougé",
    async (table) => {
      const d = decor("LEARNER");
      base.munir(d.cible.id);
      base.groupe(d.ailleurs.id, [d.cible.id]);
      const demande = await demander(d, "ADMIN");
      base.provoquerPanne(table);

      await expect(accepter(d.cible, demande.token)).rejects.toThrow(
        "panne provoquée",
      );

      expect(base.lireCompte(d.cible.id)).toMatchObject({
        tenantId: d.ailleurs.id,
        role: "LEARNER",
      });
      expect(base.moyensDeConnexion(d.cible.id)).toEqual(TOUS);
      expect(base.demandesPour(d.cible.email)[0].status).toBe("PENDING");
      expect(base.groupesDe(d.cible.id)).toHaveLength(1);
      expect(
        base.journal.some((e) => e.action === "TRANSFER_REQUEST_ACCEPTED"),
      ).toBe(false);

      // La panne passée, la même demande s'applique.
      base.provoquerPanne(null);
      expect(await accepter(d.cible, demande.token)).toEqual({
        ok: true,
        action: "accepted",
      });
      expect(base.moyensDeConnexion(d.cible.id)).toEqual([]);
    },
  );

  it("le journal de l'espace qui accueille dit que le compte repart d'un lien de connexion", async () => {
    const d = decor("LEARNER");
    const demande = await demander(d, "LEARNER");
    await accepter(d.cible, demande.token);

    const acceptation = base.journal.find(
      (e) => e.action === "TRANSFER_REQUEST_ACCEPTED",
    );
    expect(acceptation?.metadata).toMatchObject({ signIn: "reset" });
  });
});

describe("le journal de l'espace qui accueille", () => {
  it("dit le rôle demandé, puis le rôle appliqué", async () => {
    const d = decor("ADMIN");
    const demande = await demander(d, "MANAGER");
    await accepter(d.cible, demande.token);

    const creation = base.journal.find(
      (e) => e.action === "TRANSFER_REQUEST_CREATED",
    );
    expect(creation).toMatchObject({
      tenantId: d.societe.id,
      actorUserId: d.inviteur.id,
      targetId: demande.id,
    });
    expect(creation?.metadata).toMatchObject({ role: "MANAGER" });

    const acceptation = base.journal.find(
      (e) => e.action === "TRANSFER_REQUEST_ACCEPTED",
    );
    expect(acceptation).toMatchObject({
      tenantId: d.societe.id,
      actorUserId: d.cible.id,
      actorRole: "MANAGER",
      targetId: demande.id,
    });
    expect(acceptation?.message).toContain("MANAGER");
    expect(acceptation?.metadata).toMatchObject({
      role: "MANAGER",
      previousTenantId: d.ailleurs.id,
      newTenantId: d.societe.id,
      requestedByUserId: d.inviteur.id,
    });
  });

  it("ne dit rien du rôle que le compte avait dans l'espace quitté", async () => {
    const d = decor("ADMIN");
    const demande = await demander(d, "MANAGER");
    await accepter(d.cible, demande.token);

    const lignes = base.journal.filter((e) => e.tenantId === d.societe.id);
    expect(lignes.length).toBeGreaterThan(0);
    for (const ligne of lignes) {
      // Seul l'acteur de l'invitation est ADMIN ; le rôle quitté par le
      // compte rattaché n'apparaît dans aucune ligne qui le concerne.
      if (ligne.actorUserId !== d.cible.id) continue;
      expect(JSON.stringify(ligne)).not.toContain("ADMIN");
    }
  });
});

describe("une demande ne vaut que si son auteur peut encore attribuer ce rôle", () => {
  const CAS: Array<{
    nom: string;
    choisi: Role;
    changement: (d: ReturnType<typeof decor>) => void;
  }> = [
    {
      nom: "compte suspendu",
      choisi: "LEARNER",
      changement: (d) =>
        base.modifierCompte(d.inviteur.id, { isActive: false }),
    },
    {
      nom: "compte passé sous le rôle demandé",
      choisi: "ADMIN",
      changement: (d) => base.modifierCompte(d.inviteur.id, { role: "RSSI" }),
    },
    {
      nom: "compte sorti de l'administration",
      choisi: "LEARNER",
      changement: (d) =>
        base.modifierCompte(d.inviteur.id, { role: "MANAGER" }),
    },
    {
      nom: "compte parti dans un autre espace",
      choisi: "LEARNER",
      changement: (d) =>
        base.modifierCompte(d.inviteur.id, { tenantId: d.ailleurs.id }),
    },
  ];

  it.each(CAS)(
    "$nom : la demande est annulée",
    async ({ choisi, changement }) => {
      const d = decor("MANAGER");
      base.groupe(d.ailleurs.id, [d.cible.id]);
      const demande = await demander(d, choisi);
      changement(d);

      expect(await accepter(d.cible, demande.token)).toEqual({
        ok: false,
        reason: "no_longer_valid",
      });

      // Le compte n'a pas bougé : ni son espace, ni son rôle, ni ses groupes.
      expect(base.lireCompte(d.cible.id)).toMatchObject({
        tenantId: d.ailleurs.id,
        role: "MANAGER",
      });
      expect(base.groupesDe(d.cible.id)).toHaveLength(1);
      expect(base.demandesPour(d.cible.email)[0].status).toBe("REVOKED");
      expect(
        base.journal.find((e) => e.action === "TRANSFER_REQUEST_REVOKED"),
      ).toMatchObject({ tenantId: d.societe.id, targetId: demande.id });
      // Une demande annulée ne se rejoue pas.
      expect(await accepter(d.cible, demande.token)).toEqual({
        ok: false,
        reason: "already_processed",
      });
    },
  );

  it("un changement de rôle qui laisse ce droit ne change rien", async () => {
    const d = decor("LEARNER");
    const demande = await demander(d, "MANAGER");
    base.modifierCompte(d.inviteur.id, { role: "RSSI" });

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: true,
      action: "accepted",
    });
    expect(base.lireCompte(d.cible.id).role).toBe("MANAGER");
  });

  it("vaut pour un accès externe à l'espace, tant qu'il existe", async () => {
    // La demande est lancée depuis l'espace d'origine, puis son auteur
    // change d'espace en gardant un accès externe à celui qu'il quitte.
    const d = decor("LEARNER");
    const demande = await demander(d, "MANAGER");
    base.modifierCompte(d.inviteur.id, { tenantId: d.ailleurs.id });
    base.accesExterne(d.inviteur.id, d.societe.id, "ADMIN");

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: true,
      action: "accepted",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.societe.id,
      role: "MANAGER",
    });
  });
});

describe("une demande ne s'applique qu'une fois, et seulement en attente", () => {
  it("réinviter avec un autre rôle remplace la demande précédente", async () => {
    const d = decor("LEARNER");
    const premiere = await demander(d, "ADMIN");
    const seconde = await demander(d, "LEARNER");

    expect(base.demandesPour(d.cible.email).map((x) => x.status)).toEqual([
      "REVOKED",
      "PENDING",
    ]);
    expect(await accepter(d.cible, premiere.token)).toEqual({
      ok: false,
      reason: "already_processed",
    });
    expect(base.lireCompte(d.cible.id).tenantId).toBe(d.ailleurs.id);

    await accepter(d.cible, seconde.token);
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.societe.id,
      role: "LEARNER",
    });
  });

  it("une demande annulée entre sa lecture et l'écriture ne s'applique pas", async () => {
    const d = decor("RSSI");
    base.groupe(d.ailleurs.id, [d.cible.id]);
    const demande = await demander(d, "ADMIN");
    base.entreLectureEtEcriture(() =>
      base.modifierDemande(demande.id, { status: "REVOKED" }),
    );

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: false,
      reason: "already_processed",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.ailleurs.id,
      role: "RSSI",
    });
    expect(base.groupesDe(d.cible.id)).toHaveLength(1);
    expect(
      base.journal.some((e) => e.action === "TRANSFER_REQUEST_ACCEPTED"),
    ).toBe(false);
  });

  it("deux acceptations de la même demande n'en font qu'une", async () => {
    const d = decor("LEARNER");
    const demande = await demander(d, "MANAGER");

    expect((await accepter(d.cible, demande.token)).ok).toBe(true);
    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: false,
      reason: "already_processed",
    });
    expect(
      base.journal.filter((e) => e.action === "TRANSFER_REQUEST_ACCEPTED"),
    ).toHaveLength(1);
  });

  it("accepter une demande annule celles des autres espaces pour la même adresse", async () => {
    const d = decor("LEARNER");
    const tiers = base.espace("Tiers");
    const autreInviteur = base.compte(
      tiers.id,
      "alex@entreprise.example",
      "ADMIN",
    );
    const ici = await demander(d, "MANAGER");
    const laBas = await demander(d, "ADMIN", autreInviteur);

    await accepter(d.cible, ici.token);

    expect(await accepter(d.cible, laBas.token)).toEqual({
      ok: false,
      reason: "already_processed",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.societe.id,
      role: "MANAGER",
    });
  });

  it("une demande expirée ne s'applique pas", async () => {
    const d = decor("ADMIN");
    const demande = await demander(d, "LEARNER");
    base.modifierDemande(demande.id, {
      expiresAt: new Date(Date.now() - 1000),
    });

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: false,
      reason: "expired",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.ailleurs.id,
      role: "ADMIN",
    });
  });
});

describe("qui peut accepter", () => {
  it("seul le compte visé, une fois connecté", async () => {
    const d = decor("LEARNER");
    const demande = await demander(d, "LEARNER");

    expect(await accepter(d.collegue, demande.token)).toEqual({
      ok: false,
      reason: "wrong_account",
    });
    base.connecter(null);
    expect(await acceptTransfer(demande.token)).toEqual({
      ok: false,
      reason: "unauthorized",
    });
    expect(base.lireCompte(d.cible.id).tenantId).toBe(d.ailleurs.id);
  });

  it("un compte qui administre la plateforme ne se rattache pas par invitation", async () => {
    const d = decor("SUPERADMIN");
    const demande = await demander(d, "LEARNER");

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: false,
      reason: "not_transferable",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.ailleurs.id,
      role: "SUPERADMIN",
    });
    expect(base.demandesPour(d.cible.email)[0].status).toBe("PENDING");
  });

  it("refuser laisse le compte tel qu'il était", async () => {
    const d = decor("RSSI");
    const demande = await demander(d, "LEARNER");

    base.connecter(d.cible.id);
    expect(await rejectTransfer(demande.token)).toEqual({
      ok: true,
      action: "rejected",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.ailleurs.id,
      role: "RSSI",
    });
  });
});

describe("une demande créée avant que la demande ne porte un rôle", () => {
  it("vaut LEARNER : c'est la valeur par défaut de la colonne", () => {
    const schema = readFileSync(
      path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        "../../../prisma/schema.prisma",
      ),
      "utf8",
    );
    const modele = schema.slice(
      schema.indexOf("model TenantTransferRequest {"),
      schema.indexOf("enum TransferRequestStatus {"),
    );
    expect(modele).toMatch(/^\s+role\s+Role\s+@default\(LEARNER\)$/m);
  });

  it("s'applique avec ce rôle", async () => {
    const d = decor("ADMIN");
    // Une ligne telle qu'une version précédente l'écrivait : sans rôle.
    const demande = await base.db.tenantTransferRequest.create({
      data: {
        requestedByUserId: d.inviteur.id,
        requestedByTenantId: d.societe.id,
        targetEmail: d.cible.email,
        token: "jeton-ancien",
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });

    expect(await accepter(d.cible, demande.token)).toEqual({
      ok: true,
      action: "accepted",
    });
    expect(base.lireCompte(d.cible.id)).toMatchObject({
      tenantId: d.societe.id,
      role: "LEARNER",
    });
  });
});
