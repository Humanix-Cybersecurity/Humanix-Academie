// SPDX-License-Identifier: AGPL-3.0-or-later
//
// AIDE DE TEST. Une base en mémoire pour le rattachement d'un compte à un
// autre espace : l'invitation (inviteUser dans app/admin/actions.ts), puis
// l'acceptation ou le refus (app/transferer/[token]/actions.ts). Ce fichier
// n'est importé que par des *.test.ts.
//
// POURQUOI UN ÉTAT EN MÉMOIRE PLUTÔT QUE DES vi.fn()
//
//   La règle à garder se lit sur l'état final, après deux actions faites par
//   deux comptes différents : la personne qui invite choisit un rôle, la
//   personne invitée accepte, et le compte doit porter ce rôle-là dans
//   l'espace rejoint. Un double qui renvoie des valeurs figées vérifierait
//   que le code appelle Prisma comme prévu, pas ce que le compte peut faire
//   ensuite.
//
// CE QUE LA BASE IMITE, ET RIEN DE PLUS
//
//   Les opérations Prisma que ces actions emploient, avec les filtres
//   qu'elles passent : égalité, `not`, et la relation `group` d'une
//   appartenance. Les moyens de connexion d'un compte y sont aussi : son mot
//   de passe et son second facteur (des colonnes), ses clés d'accès, ses
//   jetons de réinitialisation, ses identités liées et ses sessions en base
//   (des tables). Trois propriétés du vrai schéma comptent pour la logique
//   et sont reproduites : une demande sans rôle prend LEARNER, comme la
//   valeur par défaut de la colonne ; un `updateMany` lit et écrit en une
//   seule opération, comme un UPDATE ... WHERE ; une écriture groupée qui
//   échoue ne laisse rien. Toute autre forme de requête lève une erreur :
//   mieux vaut un test qui casse qu'un filtre ignoré en silence.

import type { Role } from "@prisma/client";
import { sessionSuitLeCompte } from "@/lib/session-compte";

type Ligne = Record<string, unknown>;
type Relations = Record<string, (ligne: Ligne) => Ligne | undefined>;

export type EspaceFactice = {
  id: string;
  name: string;
  slug: string;
  parentTenantId: string | null;
  parentManaged: boolean;
};

export type CompteFactice = {
  id: string;
  tenantId: string;
  email: string;
  name: string | null;
  role: Role;
  isActive: boolean;
  passwordHash: string | null;
  passwordUpdatedAt: Date | null;
  mfaSecret: string | null;
  mfaEnabled: boolean;
  mfaEnabledAt: Date | null;
  mfaBackupCodesHash: string | null;
  mfaForced: boolean;
};

/** Ce qu'une connexion écrit dans le jeton de session (lib/auth.ts). */
export type JetonFactice = { uid: string; tenantId: string; email: string };

/** Les tables qui tiennent un moyen de connexion par ligne. */
const TABLES_DE_CONNEXION = [
  "webAuthnCredential",
  "passwordResetToken",
  "account",
  "session",
] as const;
type TableDeConnexion = (typeof TABLES_DE_CONNEXION)[number];
type LigneDeConnexion = { table: TableDeConnexion; userId: string };

export type DemandeFactice = {
  id: string;
  requestedByUserId: string;
  requestedByTenantId: string;
  targetEmail: string;
  role: Role;
  token: string;
  status: "PENDING" | "ACCEPTED" | "REJECTED" | "EXPIRED" | "REVOKED";
  sentAt: Date;
  expiresAt: Date;
  acceptedAt: Date | null;
  rejectedAt: Date | null;
  personalMessage: string | null;
};

export type GroupeFactice = { id: string; tenantId: string };
export type AppartenanceFactice = { userId: string; groupId: string };
export type AccesExterneFactice = {
  userId: string;
  tenantId: string;
  role: Role;
};

/** Une ligne du journal, telle que lib/audit.ts l'écrit en base. */
export type EntreeJournal = {
  action: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorRole: string | null;
  targetType: string | null;
  targetId: string | null;
  message: string | null;
  metadata: unknown;
};

const etat = {
  espaces: [] as EspaceFactice[],
  comptes: [] as CompteFactice[],
  demandes: [] as DemandeFactice[],
  groupes: [] as GroupeFactice[],
  appartenances: [] as AppartenanceFactice[],
  accesExternes: [] as AccesExterneFactice[],
  connexions: [] as LigneDeConnexion[],
  journal: [] as EntreeJournal[],
};

let compteur = 0;
let jeton: JetonFactice | null = null;
let avantEcritureGroupee: (() => void) | null = null;
// Une table de connexion dont l'effacement doit échouer, pour un test.
let panne: TableDeConnexion | null = null;

function identifiant(prefixe: string): string {
  compteur += 1;
  return `${prefixe}${compteur}`;
}

function refuser(message: string): never {
  throw new Error(`base factice : ${message}`);
}

/** Le filtre `where`, tel que ces actions l'écrivent. Rien d'autre. */
function correspond(
  ligne: Ligne,
  where: Ligne | undefined,
  relations: Relations = {},
): boolean {
  if (!where) return true;
  for (const [cle, attendu] of Object.entries(where)) {
    if (attendu === undefined) continue;
    if (cle in relations) {
      const cible = relations[cle](ligne);
      if (!cible || !correspond(cible, attendu as Ligne)) return false;
      continue;
    }
    if (!(cle in ligne)) refuser(`champ inconnu dans un filtre : ${cle}`);
    const valeur = ligne[cle];
    if (attendu !== null && typeof attendu === "object") {
      const operateurs = Object.keys(attendu as Ligne);
      if (operateurs.length === 1 && operateurs[0] === "not") {
        if (valeur === (attendu as Ligne).not) return false;
        continue;
      }
      refuser(`filtre non imité sur ${cle} : ${operateurs.join(", ")}`);
    }
    if (valeur !== attendu) return false;
  }
  return true;
}

/** La clause `select` : seuls les champs demandés reviennent. */
function choisir<T extends Ligne>(ligne: T | undefined, select?: Ligne) {
  if (!ligne) return null;
  if (!select) return { ...ligne };
  const sortie: Ligne = {};
  for (const [cle, voulu] of Object.entries(select)) {
    if (!voulu) continue;
    if (!(cle in ligne)) refuser(`champ inconnu dans un select : ${cle}`);
    sortie[cle] = ligne[cle];
  }
  return sortie;
}

const tables = {
  tenant: {
    findUnique: async (a: { where: { id: string }; select?: Ligne }) =>
      choisir(
        etat.espaces.find((e) => e.id === a.where.id),
        a.select,
      ),
  },

  user: {
    findUnique: async (a: {
      where: { id?: string; email?: string };
      select?: Ligne;
    }) => {
      const { id, email } = a.where;
      if (id === undefined && email === undefined) {
        refuser("user.findUnique sans identifiant ni adresse");
      }
      return choisir(
        etat.comptes.find((c) =>
          id !== undefined ? c.id === id : c.email === email,
        ),
        a.select,
      );
    },
    update: async (a: {
      where: { id: string };
      data: Partial<CompteFactice>;
    }) => {
      const compte = etat.comptes.find((c) => c.id === a.where.id);
      if (!compte) refuser(`compte introuvable : ${a.where.id}`);
      for (const cle of Object.keys(a.data)) {
        if (!(cle in compte)) refuser(`colonne non imitée sur user : ${cle}`);
      }
      return Object.assign(compte, a.data);
    },
  },

  tenantMembership: {
    findUnique: async (a: {
      where: { userId_tenantId: { userId: string; tenantId: string } };
      select?: Ligne;
    }) => {
      const { userId, tenantId } = a.where.userId_tenantId;
      return choisir(
        etat.accesExternes.find(
          (m) => m.userId === userId && m.tenantId === tenantId,
        ),
        a.select,
      );
    },
  },

  tenantTransferRequest: {
    findUnique: async (a: {
      where: { id?: string; token?: string };
      select?: Ligne;
    }) => {
      const { id, token } = a.where;
      if (id === undefined && token === undefined) {
        refuser("tenantTransferRequest.findUnique sans identifiant ni jeton");
      }
      return choisir(
        etat.demandes.find((d) =>
          id !== undefined ? d.id === id : d.token === token,
        ),
        a.select,
      );
    },
    create: async (a: {
      data: Partial<DemandeFactice> &
        Pick<
          DemandeFactice,
          | "requestedByUserId"
          | "requestedByTenantId"
          | "targetEmail"
          | "token"
          | "expiresAt"
        >;
    }) => {
      const demande: DemandeFactice = {
        id: identifiant("d"),
        // Valeurs par défaut de la colonne, comme dans prisma/schema.prisma.
        role: "LEARNER",
        status: "PENDING",
        sentAt: new Date(),
        acceptedAt: null,
        rejectedAt: null,
        personalMessage: null,
        ...a.data,
      };
      etat.demandes.push(demande);
      return { ...demande };
    },
    update: async (a: {
      where: { id: string };
      data: Partial<DemandeFactice>;
    }) => {
      const demande = etat.demandes.find((d) => d.id === a.where.id);
      if (!demande) refuser(`demande introuvable : ${a.where.id}`);
      return Object.assign(demande, a.data);
    },
    updateMany: async (a: { where?: Ligne; data: Partial<DemandeFactice> }) => {
      const visees = etat.demandes.filter((d) => correspond(d, a.where));
      for (const demande of visees) Object.assign(demande, a.data);
      return { count: visees.length };
    },
  },

  // Une table par moyen de connexion tenu en lignes : seul l'effacement de
  // tout ce qu'un compte y possède est imité.
  ...(Object.fromEntries(
    TABLES_DE_CONNEXION.map((table) => [
      table,
      {
        deleteMany: async (a: { where?: Ligne }) => {
          if (panne === table) throw new Error(`panne provoquée : ${table}`);
          const avant = etat.connexions.length;
          etat.connexions = etat.connexions.filter(
            (l) =>
              l.table !== table || !correspond({ userId: l.userId }, a.where),
          );
          return { count: avant - etat.connexions.length };
        },
      },
    ]),
  ) as Record<
    TableDeConnexion,
    { deleteMany: (a: { where?: Ligne }) => Promise<{ count: number }> }
  >),

  userGroup: {
    deleteMany: async (a: { where?: Ligne }) => {
      const relations: Relations = {
        group: (ligne) => etat.groupes.find((g) => g.id === ligne.groupId),
      };
      const avant = etat.appartenances.length;
      etat.appartenances = etat.appartenances.filter(
        (m) => !correspond(m, a.where, relations),
      );
      return { count: avant - etat.appartenances.length };
    },
  },

  auditLog: {
    create: async (a: { data: Ligne }) => {
      const d = a.data;
      etat.journal.push({
        action: String(d.action),
        tenantId: (d.tenantId as string | null) ?? null,
        actorUserId: (d.actorUserId as string | null) ?? null,
        actorRole: (d.actorRole as string | null) ?? null,
        targetType: (d.targetType as string | null) ?? null,
        targetId: (d.targetId as string | null) ?? null,
        message: (d.message as string | null) ?? null,
        metadata: d.metadata,
      });
      return {};
    },
  },
};

const db = {
  ...tables,

  /**
   * Écriture groupée : tout ou rien. Si la fonction échoue, l'état revient
   * à ce qu'il était, comme après un ROLLBACK.
   */
  $transaction: async <T>(travail: (tx: typeof tables) => Promise<T>) => {
    const crochet = avantEcritureGroupee;
    avantEcritureGroupee = null;
    crochet?.();
    const copie = structuredClone({
      comptes: etat.comptes,
      demandes: etat.demandes,
      appartenances: etat.appartenances,
      connexions: etat.connexions,
    });
    try {
      return await travail(tables);
    } catch (erreur) {
      etat.comptes = copie.comptes;
      etat.demandes = copie.demandes;
      etat.appartenances = copie.appartenances;
      etat.connexions = copie.connexions;
      throw erreur;
    }
  },
};

export const base = {
  db,

  vider() {
    etat.espaces = [];
    etat.comptes = [];
    etat.demandes = [];
    etat.groupes = [];
    etat.appartenances = [];
    etat.accesExternes = [];
    etat.connexions = [];
    etat.journal = [];
    compteur = 0;
    jeton = null;
    avantEcritureGroupee = null;
    panne = null;
  },

  espace(
    name: string,
    options: Partial<
      Pick<EspaceFactice, "parentTenantId" | "parentManaged">
    > = {},
  ): EspaceFactice {
    const espace: EspaceFactice = {
      id: identifiant("t"),
      name,
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      parentTenantId: null,
      parentManaged: false,
      ...options,
    };
    etat.espaces.push(espace);
    return espace;
  },

  compte(
    tenantId: string,
    email: string,
    role: Role,
    options: Partial<Pick<CompteFactice, "isActive" | "name">> = {},
  ): CompteFactice {
    const compte: CompteFactice = {
      id: identifiant("u"),
      tenantId,
      email,
      name: null,
      role,
      isActive: true,
      passwordHash: null,
      passwordUpdatedAt: null,
      mfaSecret: null,
      mfaEnabled: false,
      mfaEnabledAt: null,
      mfaBackupCodesHash: null,
      mfaForced: false,
      ...options,
    };
    etat.comptes.push(compte);
    return compte;
  },

  /**
   * Donne au compte tout ce par quoi on s'y connecte sans passer par son
   * adresse : mot de passe, second facteur et ses codes de secours, clé
   * d'accès, jeton de réinitialisation en attente, identité liée d'un
   * fournisseur externe, session tenue en base.
   */
  munir(id: string) {
    const compte = etat.comptes.find((c) => c.id === id);
    if (!compte) refuser(`compte introuvable : ${id}`);
    Object.assign(compte, {
      passwordHash: "scrypt$essai",
      passwordUpdatedAt: new Date("2026-01-05T08:00:00Z"),
      mfaSecret: "secret-essai",
      mfaEnabled: true,
      mfaEnabledAt: new Date("2026-01-05T08:00:00Z"),
      mfaBackupCodesHash: "codes-essai",
    });
    for (const table of TABLES_DE_CONNEXION) {
      etat.connexions.push({ table, userId: id });
    }
  },

  /** Fait échouer l'effacement d'une table de connexion (panne de base). */
  provoquerPanne(table: TableDeConnexion | null) {
    panne = table;
  },

  /** Ce qui reste des moyens de connexion du compte, nommé pour un test. */
  moyensDeConnexion(id: string): string[] {
    const compte = etat.comptes.find((c) => c.id === id);
    if (!compte) refuser(`compte introuvable : ${id}`);
    const colonnes = (
      [
        "passwordHash",
        "passwordUpdatedAt",
        "mfaSecret",
        "mfaEnabledAt",
        "mfaBackupCodesHash",
      ] as const
    ).filter((c) => compte[c] !== null);
    return [
      ...colonnes,
      ...(compte.mfaEnabled ? ["mfaEnabled"] : []),
      ...etat.connexions.filter((l) => l.userId === id).map((l) => l.table),
    ];
  },

  /** Un groupe de l'espace, et l'inscription d'un compte à ce groupe. */
  groupe(tenantId: string, membres: string[] = []): GroupeFactice {
    const groupe: GroupeFactice = { id: identifiant("g"), tenantId };
    etat.groupes.push(groupe);
    for (const userId of membres) {
      etat.appartenances.push({ userId, groupId: groupe.id });
    }
    return groupe;
  },

  accesExterne(userId: string, tenantId: string, role: Role) {
    etat.accesExternes.push({ userId, tenantId, role });
  },

  /** Le compte tel qu'il est en base maintenant (une copie). */
  lireCompte(id: string): CompteFactice {
    const compte = etat.comptes.find((c) => c.id === id);
    if (!compte) refuser(`compte introuvable : ${id}`);
    return { ...compte };
  },

  modifierCompte(id: string, data: Partial<CompteFactice>) {
    const compte = etat.comptes.find((c) => c.id === id);
    if (!compte) refuser(`compte introuvable : ${id}`);
    Object.assign(compte, data);
  },

  /** Les demandes adressées à cette adresse, de la plus ancienne à la plus récente. */
  demandesPour(email: string): DemandeFactice[] {
    return etat.demandes
      .filter((d) => d.targetEmail === email)
      .map((d) => ({ ...d }));
  },

  modifierDemande(id: string, data: Partial<DemandeFactice>) {
    const demande = etat.demandes.find((d) => d.id === id);
    if (!demande) refuser(`demande introuvable : ${id}`);
    Object.assign(demande, data);
  },

  groupesDe(userId: string): string[] {
    return etat.appartenances
      .filter((m) => m.userId === userId)
      .map((m) => m.groupId);
  },

  get journal(): EntreeJournal[] {
    return etat.journal.map((e) => ({ ...e }));
  },

  /**
   * Ce qui se passe entre la lecture d'une demande et l'écriture groupée de
   * son acceptation : une autre requête arrive dans l'intervalle. Joué une
   * seule fois, juste avant la prochaine écriture groupée.
   */
  entreLectureEtEcriture(evenement: () => void) {
    avantEcritureGroupee = evenement;
  },

  /**
   * Ouvre une session pour ce compte, comme une connexion : le jeton retient
   * l'adresse et l'espace du compte à cet instant. Rend le jeton, pour le
   * reprendre plus tard comme le ferait un navigateur resté ouvert.
   */
  connecter(id: string | null): JetonFactice | null {
    const compte = etat.comptes.find((c) => c.id === id);
    jeton = compte
      ? { uid: compte.id, tenantId: compte.tenantId, email: compte.email }
      : null;
    return jeton;
  },

  /** Rejoue un jeton ouvert plus tôt par `connecter`. */
  reprendre(ancien: JetonFactice | null) {
    jeton = ancien;
  },

  /**
   * La session que porte le jeton en cours, relue comme le fait le rappel
   * `jwt` de lib/auth.ts : le rôle et le nom viennent de la base à chaque
   * appel ; un compte suspendu n'a plus de session ; un compte qui a changé
   * d'adresse ou d'espace depuis la connexion non plus (c'est la règle de
   * lib/session-compte.ts, appelée ici telle quelle).
   */
  session() {
    if (!jeton) return null;
    const porte = jeton;
    const compte = etat.comptes.find((c) => c.id === porte.uid);
    if (!compte || !compte.isActive) return null;
    if (!sessionSuitLeCompte(porte, compte)) return null;
    return {
      user: {
        id: compte.id,
        email: porte.email,
        tenantId: compte.tenantId,
        role: compte.role,
        name: compte.name,
      },
    };
  },
};
