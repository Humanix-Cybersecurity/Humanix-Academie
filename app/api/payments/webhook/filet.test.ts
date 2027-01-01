// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le filet du webhook Mollie : un premier paiement encaisse que rien n'a pu
// appliquer.
//
// POURQUOI CE FICHIER EXISTE
//
//   Le webhook cree l'abonnement recurrent AVANT d'ouvrir l'espace. Quand
//   l'ouverture etait refusee, il rangeait l'evenement en erreur et s'arretait
//   la : le premier paiement encaisse, un abonnement actif chez Mollie, aucun
//   espace, aucun compte, et personne de prevenu. Les echeances suivantes
//   etaient prelevees, puis ignorees faute d'espace.
//
// CE QU'ON TIENT ICI
//
//   1. l'abonnement cree pour ce paiement est arrete ;
//   2. la plateforme est prevenue, avec de quoi agir ;
//   3. le journal des paiements garde la trace des deux ;
//   4. rien de tout cela n'arrive quand le paiement s'applique ;
//   5. un abonnement dont la base dit qu'un espace le porte n'est pas
//      arrete ; si elle ne repond pas, il l'est, et le courrier le dit ;
//   6. le courrier ne dit que ce que le traitement a fait ou verifie : un
//      espace deja rattache au client Mollie, une verification restee sans
//      reponse, un lien de bienvenue qui n'est pas parti.
//
//   Le module d'alerte reste REEL : seul l'envoi du courrier est double. On lit
//   donc le courrier qui partirait, pas un double qui dirait « prevenu ».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockDb,
  mockMollie,
  mockProvision,
  mockFacturer,
  mockReprendre,
  mockSignIn,
  mockCourrier,
} = vi.hoisted(() => ({
  mockDb: {
    billingEvent: { findUnique: vi.fn(), create: vi.fn() },
    tenant: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  },
  mockMollie: {
    getPayment: vi.fn(),
    getSubscription: vi.fn(),
    getMollieCustomer: vi.fn(),
    createSubscriptionForCustomer: vi.fn(),
    cancelSubscription: vi.fn(),
  },
  mockProvision: vi.fn(),
  mockFacturer: vi.fn(),
  mockReprendre: vi.fn(),
  mockSignIn: vi.fn(),
  mockCourrier: { isEmailConfigured: vi.fn(), sendEmail: vi.fn() },
}));

vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/lib/facturation/au-paiement", () => ({
  facturerPaiement: mockFacturer,
}));
vi.mock("@/lib/facturation/en-attente", () => ({
  reprendreCoordonnees: mockReprendre,
}));
vi.mock("@/lib/audit", () => ({
  auditLog: vi.fn(),
  AuditActions: new Proxy({}, { get: (_t, p) => String(p) }),
}));
vi.mock("@/lib/tenant-provisioning", () => ({
  provisionTenantWithAdmin: mockProvision,
}));
vi.mock("@/lib/auth", () => ({ signIn: mockSignIn }));
vi.mock("@/lib/subdomain-tenant", () => ({
  getAppBaseUrl: () => "https://humanix-academie.fr",
}));
vi.mock("@/lib/email", () => mockCourrier);
vi.mock("@/lib/mollie", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/mollie")>()),
  ...mockMollie,
}));

import { POST } from "./route";
import { DELAI_ENVOI_MS } from "@/lib/facturation/paiement-sans-suite";

const ESPACE_EXISTANT = "cmsxtrvl8005nqr01rn8b0t1j";

/** Le premier paiement d'un achat sans compte, depuis /souscrire. */
function achatSansCompte(surcharge: Record<string, unknown> = {}) {
  return {
    id: "tr_sanscompte",
    status: "paid",
    sequenceType: "first",
    customerId: "cst_neuf",
    mandateId: "mdt_1",
    subscriptionId: null,
    amount: { value: "48.00", currency: "EUR" },
    metadata: {
      mode: "anonymous-inscription",
      tenantId: "anonymous-inscription",
      plan: "pro",
      seats: "16",
      billing: "monthly",
      organization: "Entreprise Exemple",
      email: "direction@entreprise.example",
      cgvVersion: "2026-09",
    },
    createdAt: "2027-01-01T10:00:00+00:00",
    paidAt: "2027-01-01T10:01:00+00:00",
    ...surcharge,
  };
}

/** Le premier paiement d'un espace qui change d'offre depuis sa console. */
function changementDOffre() {
  const p = achatSansCompte();
  return {
    ...p,
    id: "tr_espace",
    metadata: {
      plan: "pro",
      seats: "16",
      billing: "monthly",
      tenantId: ESPACE_EXISTANT,
    },
  };
}

function notification(id: string) {
  return new Request("https://humanix-academie.fr/api/payments/webhook", {
    method: "POST",
    body: new URLSearchParams({ id }).toString(),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });
}

/** L'evenement range au journal des paiements par le dernier appel. */
function evenement() {
  const data = mockDb.billingEvent.create.mock.calls.at(-1)?.[0]?.data;
  return data as {
    providerEventId: string;
    status: string;
    errorMessage: string | null;
    tenantId: string | null;
    payload: Record<string, unknown>;
  };
}

/** Le courrier d'alerte qui partirait. */
function alerte() {
  return mockCourrier.sendEmail.mock.calls.at(-1)?.[0] as {
    to: string;
    subject: string;
    text: string;
    html?: string;
  };
}

let journal: ReturnType<typeof vi.spyOn>;

/**
 * Tout ce que le journal du serveur a recu. Une erreur y est lue avec son
 * message : JSON.stringify la rendrait vide, et un test « le journal ne cite
 * pas » passerait sans rien avoir lu.
 */
function traces(): string {
  return JSON.stringify(journal.mock.calls, (_cle, valeur: unknown) =>
    valeur instanceof Error
      ? { message: valeur.message, stack: valeur.stack }
      : valeur,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("FOUNDER_NOTIFICATION_EMAIL", "alertes@plateforme.example");
  journal = vi.spyOn(console, "error").mockImplementation(() => {});

  mockDb.billingEvent.findUnique.mockResolvedValue(null);
  mockDb.billingEvent.create.mockResolvedValue({ id: "be_1" });
  // Achat sans compte : aucun espace ne porte encore ce client Mollie.
  mockDb.tenant.findUnique.mockResolvedValue(null);
  // Aucun espace ne porte l'abonnement cree a l'instant.
  mockDb.tenant.findFirst.mockResolvedValue(null);
  mockDb.tenant.update.mockResolvedValue({});
  mockFacturer.mockResolvedValue({ etat: "emise", numero: "FA-2027-0001" });
  mockReprendre.mockResolvedValue(undefined);
  mockSignIn.mockResolvedValue(undefined);

  mockMollie.getPayment.mockResolvedValue(achatSansCompte());
  mockMollie.getMollieCustomer.mockResolvedValue({
    id: "cst_neuf",
    email: "direction@entreprise.example",
    name: "Entreprise Exemple",
  });
  mockMollie.createSubscriptionForCustomer.mockResolvedValue({
    id: "sub_cree",
  });
  mockMollie.cancelSubscription.mockResolvedValue(undefined);

  mockCourrier.isEmailConfigured.mockReturnValue(true);
  mockCourrier.sendEmail.mockResolvedValue({
    ok: true,
    providerMessageId: "msg_1",
  });

  mockProvision.mockResolvedValue({
    ok: true,
    tenantId: "espace-neuf",
    userId: "compte-neuf",
    created: true,
    communityAccountAttached: false,
  });
});

afterEach(() => {
  journal.mockRestore();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("l'ouverture de l'espace est refusee apres l'encaissement", () => {
  // Chaque motif, et le geste que le courrier propose a la place d'un
  // remboursement. La console ouvre un espace par les memes regles : ce que
  // l'ouverture a refuse, elle le refuse aussi.
  const CONSOLE =
    "ouvrir l'espace à la main depuis la console de la plateforme";
  const MOTIFS: [string, string][] = [
    ["email_already_on_other_tenant", `${CONSOLE}, avec une autre adresse (`],
    ["community_slug_collision", `${CONSOLE}, sous un autre nom (`],
    ["invalid_plan", `${CONSOLE}, sous une autre offre (`],
    ["invalid_email", `${CONSOLE}, avec une autre adresse (`],
    ["db_error", `${CONSOLE}.`],
  ];
  // « invalid_state » n'est pas de cette table : il suppose un espace deja
  // rattache au client Mollie, et se joue plus bas avec cet espace en base.

  describe.each(MOTIFS)("motif %s", (motif, geste) => {
    beforeEach(() => {
      mockProvision.mockResolvedValue({ ok: false, reason: motif });
    });

    it("arrete l'abonnement cree pour ce paiement", async () => {
      await POST(notification("tr_sanscompte"));
      expect(mockMollie.createSubscriptionForCustomer).toHaveBeenCalledTimes(1);
      expect(mockMollie.cancelSubscription.mock.calls).toEqual([
        ["cst_neuf", "sub_cree"],
      ]);
    });

    it("previent la plateforme, motif compris", async () => {
      await POST(notification("tr_sanscompte"));
      expect(mockCourrier.sendEmail).toHaveBeenCalledTimes(1);
      const courrier = alerte();
      expect(courrier.to).toBe("alertes@plateforme.example");
      expect(courrier.subject).toContain("Entreprise Exemple");
      expect(courrier.text).toContain("Paiement Mollie : tr_sanscompte");
      expect(courrier.text).toContain("Client Mollie : cst_neuf");
      expect(courrier.text).toContain("48.00 EUR");
      expect(courrier.text).toContain("Offre : pro, mensuel, 16 siège(s)");
      expect(courrier.text).toContain(`provisioning_failed:${motif}`);
      expect(courrier.text).toContain("sub_cree, arrêté");
      expect(courrier.text).toContain("direction@entreprise.example");
      expect(courrier.text).toContain("événement tr_sanscompte_paid");
      // Un achat sans compte n'est pas pris pour un espace existant.
      expect(courrier.text).not.toContain("Espace :");
      expect(courrier.text).toContain(geste);
      // Sans espace, rien n'a ete facture.
      expect(courrier.text).not.toContain("Facturation :");
      expect(courrier.text).not.toContain("Espace qui existe déjà");
      // L'espace qui porterait l'abonnement a ete cherche, et il n'y en a pas.
      expect(courrier.subject).toContain("non appliqué");
      expect(courrier.text).not.toContain("Attention :");
    });

    it("range l'evenement en erreur, avec la trace du filet", async () => {
      const r = await POST(notification("tr_sanscompte"));
      expect(r.status).toBe(500);
      const e = evenement();
      // Sous la cle que la notification suivante cherchera.
      expect(e.providerEventId).toBe("tr_sanscompte_paid");
      expect(e.status).toBe("error");
      expect(e.errorMessage).toBe(`provisioning_failed:${motif}`);
      expect(e.tenantId).toBeNull();
      expect(e.payload._filet).toEqual({
        abonnement: { id: "sub_cree", arrete: true },
        alerte: "envoyee",
      });
    });
  });

  // Comportement d'avant, garde : le filet n'y change rien.
  it("comme avant, n'envoie ni lien de bienvenue ni facture", async () => {
    mockProvision.mockResolvedValue({
      ok: false,
      reason: "email_already_on_other_tenant",
    });
    await POST(notification("tr_sanscompte"));
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(mockFacturer).not.toHaveBeenCalled();
    expect(mockReprendre).not.toHaveBeenCalled();
  });

  it("une seconde notification du meme paiement ne rejoue rien", async () => {
    mockProvision.mockResolvedValue({ ok: false, reason: "db_error" });
    // Le journal des paiements rend ce que le premier passage y a range, et
    // rien d'autre : sans evenement sous la bonne cle, tout serait rejoue.
    mockDb.billingEvent.findUnique.mockImplementation(
      async ({ where }: { where: { providerEventId: string } }) =>
        mockDb.billingEvent.create.mock.calls.some(
          ([ecrit]) => ecrit.data.providerEventId === where.providerEventId,
        )
          ? { id: "be_1" }
          : null,
    );
    const premier = await POST(notification("tr_sanscompte"));
    expect(premier.status).toBe(500);
    const second = await POST(notification("tr_sanscompte"));
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ duplicate: true });
    expect(mockMollie.createSubscriptionForCustomer).toHaveBeenCalledTimes(1);
    expect(mockMollie.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(mockCourrier.sendEmail).toHaveBeenCalledTimes(1);
    expect(mockDb.billingEvent.create).toHaveBeenCalledTimes(1);
  });

  it("le journal du serveur ne cite ni l'adresse ni l'organisation", async () => {
    mockProvision.mockResolvedValue({
      ok: false,
      reason: "email_already_on_other_tenant",
    });
    await POST(notification("tr_sanscompte"));
    expect(traces()).toContain("tr_sanscompte");
    expect(traces()).not.toContain("direction@entreprise.example");
    expect(traces()).not.toContain("Entreprise Exemple");
  });
});

// Un achat sans compte dont le client Mollie a deja un espace en base : un
// paiement rejoue, ou un espace reste sans compte d'administration (c'est le
// seul cas ou l'ouverture rend « invalid_state »). L'evenement et la facture
// suivent cet espace, et le courrier ne doit pas envoyer en ouvrir un second.
describe("un espace existe deja pour ce client Mollie", () => {
  beforeEach(() => {
    mockDb.tenant.findUnique.mockResolvedValue({ id: "espace-sans-admin" });
    mockProvision.mockResolvedValue({ ok: false, reason: "invalid_state" });
  });

  it("l'espace est cherche par le client Mollie du paiement", async () => {
    await POST(notification("tr_sanscompte"));
    expect(mockDb.tenant.findUnique).toHaveBeenCalledWith({
      where: { paymentCustomerId: "cst_neuf" },
      select: { id: true },
    });
  });

  it("l'abonnement cree a l'instant est arrete : cet espace ne le porte pas", async () => {
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(500);
    expect(mockMollie.cancelSubscription.mock.calls).toEqual([
      ["cst_neuf", "sub_cree"],
    ]);
    const e = evenement();
    expect(e.status).toBe("error");
    expect(e.errorMessage).toBe("provisioning_failed:invalid_state");
    // L'evenement et la facture suivent l'espace du client.
    expect(e.tenantId).toBe("espace-sans-admin");
    expect(mockFacturer).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "espace-sans-admin",
        paiementRef: "tr_sanscompte",
      }),
    );
    expect(e.payload._filet).toEqual({
      abonnement: { id: "sub_cree", arrete: true },
      alerte: "envoyee",
    });
  });

  it("le courrier nomme cet espace et renvoie le verifier, pas en ouvrir un", async () => {
    await POST(notification("tr_sanscompte"));
    const courrier = alerte();
    expect(courrier.text).toContain(
      "Espace qui existe déjà pour ce client Mollie : espace-sans-admin\n",
    );
    expect(courrier.text).toContain(
      "ou vérifier à la main l'espace qui existe déjà pour ce client Mollie.",
    );
    expect(courrier.text).not.toContain("ouvrir l'espace");
    expect(courrier.text).not.toContain("Un espace ouvert à la main");
    // L'espace est facture, au libelle de l'offre qu'il porte en base : un
    // remboursement devra en tenir compte.
    expect(courrier.text).toContain("Facturation : FA-2027-0001\n");
    expect(courrier.text).toContain(
      "Son libellé reprend l'offre que l'espace avait en base à l'émission, pas forcément l'offre payée : la relire. Un remboursement appelle un avoir.",
    );
    // Ce n'est pas un changement d'offre : la ligne « Espace : » reste a lui.
    expect(courrier.text).not.toContain("\nEspace : ");
  });

  // Le motif ne fait rien a l'affaire : des qu'un espace existe pour ce
  // client, en ouvrir un second ne reparerait rien.
  it("quel que soit le motif (ici : Mollie ne rend aucune adresse)", async () => {
    mockMollie.getMollieCustomer.mockResolvedValue(null);
    await POST(notification("tr_sanscompte"));
    expect(mockProvision).not.toHaveBeenCalled();
    expect(evenement().errorMessage).toBe("customer_email_unresolved");
    const courrier = alerte();
    expect(courrier.text).toContain(
      "Espace qui existe déjà pour ce client Mollie : espace-sans-admin\n",
    );
    expect(courrier.text).toContain(
      "ou vérifier à la main l'espace qui existe déjà pour ce client Mollie.",
    );
    expect(courrier.text).not.toContain("ouvrir l'espace");
  });

  // Une facture differee ne se rattrape par aucun ecran : la facturation
  // ecarte un paiement range en erreur. Le courrier le dit.
  it("facture differee : le courrier dit qu'aucun ecran ne la proposera", async () => {
    mockFacturer.mockResolvedValue({
      etat: "differee",
      motif: "identite_facturation_absente",
    });
    await POST(notification("tr_sanscompte"));
    expect(evenement().status).toBe("error");
    expect(evenement().payload._facturation).toBe(
      "differee:identite_facturation_absente",
    );
    const courrier = alerte();
    expect(courrier.text).toContain(
      "Facturation : differee:identite_facturation_absente\n",
    );
    expect(courrier.text).toContain(
      "Aucune facture n'a été rendue pour ce paiement (ligne « Facturation »), et aucun écran ne proposera de l'émettre : la facturation écarte un paiement rangé en erreur.",
    );
    expect(courrier.text).not.toContain("Un remboursement appelle un avoir");
  });
});

describe("les autres facons de ne rien pouvoir appliquer", () => {
  it("l'ouverture leve : l'abonnement est arrete et la plateforme prevenue", async () => {
    mockProvision.mockRejectedValue(new Error("base injoignable"));
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(500);
    expect(mockMollie.cancelSubscription.mock.calls).toEqual([
      ["cst_neuf", "sub_cree"],
    ]);
    expect(evenement().errorMessage).toBe("base injoignable");
    expect(alerte().text).toContain("base injoignable");
  });

  it.each([
    ["aucun client", null],
    ["un client sans adresse", { id: "cst_neuf", email: "", name: "X" }],
  ])("Mollie rend %s : meme filet", async (_titre, client) => {
    mockMollie.getMollieCustomer.mockResolvedValue(client);
    await POST(notification("tr_sanscompte"));
    expect(mockProvision).not.toHaveBeenCalled();
    expect(mockMollie.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(evenement().errorMessage).toBe("customer_email_unresolved");
    expect(alerte().text).toContain("customer_email_unresolved");
  });

  it("changement d'offre : la mise a jour de l'espace leve", async () => {
    mockMollie.getPayment.mockResolvedValue(changementDOffre());
    mockDb.tenant.update.mockRejectedValue(new Error("base injoignable"));
    await POST(notification("tr_espace"));
    expect(mockMollie.cancelSubscription.mock.calls).toEqual([
      ["cst_neuf", "sub_cree"],
    ]);
    const courrier = alerte();
    expect(courrier.subject).toContain(`espace ${ESPACE_EXISTANT}`);
    expect(courrier.text).toContain(`Espace : ${ESPACE_EXISTANT}`);
    expect(courrier.text).not.toContain("Adresse saisie");
    // L'espace existe : le paiement a ete facture alors que l'offre n'a pas
    // change en base. La facture porte donc l'ancienne offre : le courrier
    // demande de la relire, et un remboursement devra en tenir compte.
    expect(courrier.text).toContain("Facturation : FA-2027-0001");
    expect(courrier.text).toContain(
      "Une facture est émise pour ce paiement (ligne « Facturation »). Son libellé reprend l'offre que l'espace avait en base à l'émission, pas forcément l'offre payée : la relire. Un remboursement appelle un avoir.",
    );
    // La console n'a pas de geste pour un espace qui existe deja : le
    // courrier le dit, et n'y envoie pas.
    expect(courrier.text).toContain(
      "ou appliquer l'offre à cet espace, s'il existe toujours.\n",
    );
    expect(courrier.text).toContain(
      "Aucun écran de la console ne change l'offre d'un espace : ce geste se fait en base.",
    );
    expect(courrier.text).not.toContain("console de la plateforme");
    // Un changement d'offre ne passe pas par la recherche du client Mollie.
    expect(mockDb.tenant.findUnique).not.toHaveBeenCalled();
    expect(courrier.text).not.toContain("Espace qui existe déjà");
    expect(evenement().payload._filet).toEqual({
      abonnement: { id: "sub_cree", arrete: true },
      alerte: "envoyee",
    });
  });

  // Un appel qui echoue ne dit pas ce que Mollie a fait de la demande : le
  // courrier ne peut pas affirmer qu'aucun abonnement n'existe.
  it("la creation de l'abonnement echoue : rien a arreter ici, a verifier dans Mollie", async () => {
    mockMollie.createSubscriptionForCustomer.mockRejectedValue(
      new Error("mandat invalide"),
    );
    await POST(notification("tr_sanscompte"));
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(mockProvision).not.toHaveBeenCalled();
    expect(evenement().payload._filet).toEqual({
      abonnement: null,
      alerte: "envoyee",
    });
    const courrier = alerte();
    expect(courrier.text).toContain("Abonnement : sa création a échoué");
    expect(courrier.text).toContain(
      "À vérifier dans Mollie : qu'aucun abonnement n'a été créé pour ce client après ce paiement.",
    );
    expect(courrier.text).not.toContain("n'en a créé aucun");
    expect(courrier.text).toContain("Client Mollie : cst_neuf");
    expect(courrier.text).toContain(
      "subscription_create_failed:mandat invalide",
    );
  });

  // Un espace qui achete reutilise son client Mollie, et rien ne lui interdit
  // d'acheter alors qu'il porte deja un abonnement. Le courrier ne doit pas
  // envoyer arreter cet abonnement-la : il vise ce qui a ete cree apres ce
  // paiement, et dit ce que devient l'abonnement que l'espace portait.
  it("changement d'offre, creation en echec : un abonnement plus ancien n'est pas mis en cause", async () => {
    mockMollie.getPayment.mockResolvedValue(changementDOffre());
    mockMollie.createSubscriptionForCustomer.mockRejectedValue(
      new Error("mandat invalide"),
    );
    const r = await POST(notification("tr_espace"));
    expect(r.status).toBe(500);
    // Rien n'a ete cree, rien n'est arrete, l'espace n'est pas touche.
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(mockDb.tenant.update).not.toHaveBeenCalled();
    expect(evenement().tenantId).toBe(ESPACE_EXISTANT);
    expect(evenement().payload._filet).toEqual({
      abonnement: null,
      alerte: "envoyee",
    });
    const courrier = alerte();
    expect(courrier.text).toContain(`Espace : ${ESPACE_EXISTANT}\n`);
    expect(courrier.text).toContain(
      "À vérifier dans Mollie : qu'aucun abonnement n'a été créé pour ce client après ce paiement.\n",
    );
    expect(courrier.text).toContain(
      "ou appliquer l'offre à cet espace, s'il existe toujours.\n",
    );
    expect(courrier.text).toContain(
      "Si l'espace portait déjà un abonnement, celui-ci continue de prélever le montant de l'ancienne offre.\n",
    );
  });

  // Une offre connue que Mollie ne vend pas : le montant de l'abonnement ne
  // se calcule pas, et l'erreur tombe avant toute creation.
  it("l'offre payee ne se vend pas en ligne : rien n'est cree, la plateforme est prevenue", async () => {
    mockMollie.getPayment.mockResolvedValue(
      achatSansCompte({
        metadata: { ...achatSansCompte().metadata, plan: "enterprise" },
      }),
    );
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(500);
    expect(mockMollie.createSubscriptionForCustomer).not.toHaveBeenCalled();
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(mockProvision).not.toHaveBeenCalled();
    expect(evenement().errorMessage).toContain("non achetable");
    expect(evenement().payload._filet).toEqual({
      abonnement: null,
      alerte: "envoyee",
    });
    expect(alerte().text).toContain(
      "Abonnement : ce traitement n'en a créé aucun.",
    );
  });

  // Ce motif tombe quand l'offre OU le client manque. Ici seul l'offre
  // manque : le courrier donne le client Mollie, et ne dit pas qu'il n'y en
  // a pas.
  it("le paiement ne porte aucune offre valide : la plateforme est prevenue", async () => {
    mockMollie.getPayment.mockResolvedValue(
      achatSansCompte({ metadata: { plan: "platine" } }),
    );
    await POST(notification("tr_sanscompte"));
    expect(mockMollie.createSubscriptionForCustomer).not.toHaveBeenCalled();
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(mockCourrier.sendEmail).toHaveBeenCalledTimes(1);
    expect(evenement().errorMessage).toBe(
      "metadata_invalide_ou_customer_manquant",
    );
    const courrier = alerte();
    expect(courrier.text).toContain("Client Mollie : cst_neuf\n");
    expect(courrier.text).toContain(
      "Motif : metadata_invalide_ou_customer_manquant (le paiement ne porte pas d'offre valide, ou pas de client Mollie)",
    );
    expect(courrier.text).toContain(
      "Abonnement : ce traitement n'en a créé aucun.",
    );
  });
});

// Une erreur peut tomber APRES l'ecriture : la base a ecrit et sa reponse
// s'est perdue, ou une etape annexe a leve. L'espace existe alors, et il
// porte l'abonnement cree a l'instant. L'arreter couperait un espace servi.
describe("un abonnement dont la base dit qu'un espace le porte n'est pas arrete", () => {
  it("achat sans compte : l'ouverture dit avoir echoue, l'espace existe", async () => {
    mockProvision.mockResolvedValue({ ok: false, reason: "db_error" });
    mockDb.tenant.findFirst.mockResolvedValue({ id: "espace-ouvert" });
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(500);
    expect(mockDb.tenant.findFirst).toHaveBeenCalledWith({
      where: { paymentSubscriptionId: "sub_cree" },
      select: { id: true },
    });
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    const e = evenement();
    expect(e.status).toBe("error");
    expect(e.errorMessage).toBe("provisioning_failed:db_error");
    // Le paiement appartient a cet espace : l'evenement et la facture le
    // suivent.
    expect(e.tenantId).toBe("espace-ouvert");
    expect(mockFacturer).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "espace-ouvert" }),
    );
    expect(e.payload._filet).toEqual({
      abonnement: { id: "sub_cree", arrete: false, espace: "espace-ouvert" },
      alerte: "envoyee",
    });
  });

  it("la plateforme est prevenue : a verifier, rien a arreter ni a rembourser", async () => {
    mockProvision.mockResolvedValue({ ok: false, reason: "db_error" });
    mockDb.tenant.findFirst.mockResolvedValue({ id: "espace-ouvert" });
    await POST(notification("tr_sanscompte"));
    const courrier = alerte();
    expect(courrier.subject).toContain("à vérifier");
    expect(courrier.subject).not.toContain("non appliqué");
    expect(courrier.subject).not.toContain("abonnement à arrêter");
    expect(courrier.text).toContain(
      "sub_cree, laissé en place : l'espace espace-ouvert le porte",
    );
    expect(courrier.text).not.toContain("ABONNEMENT NON ARRÊTÉ");
    expect(courrier.text).not.toContain("rembourser depuis Mollie");
  });

  // L'erreur coupe le traitement juste apres l'ouverture : ni la reprise des
  // coordonnees, ni le lien de bienvenue n'ont lieu. Le courrier l'affirme,
  // et ce test tient les deux bouts : ce qui est dit, et ce qui est fait.
  it("achat sans compte : le courrier dit ce que l'ouverture n'a pas fini", async () => {
    mockProvision.mockResolvedValue({ ok: false, reason: "db_error" });
    mockDb.tenant.findFirst.mockResolvedValue({ id: "espace-ouvert" });
    mockFacturer.mockResolvedValue({
      etat: "differee",
      motif: "identite_facturation_absente",
    });
    await POST(notification("tr_sanscompte"));
    expect(mockSignIn).not.toHaveBeenCalled();
    expect(mockReprendre).not.toHaveBeenCalled();
    const courrier = alerte();
    expect(courrier.text).toContain(
      "son lien de bienvenue n'est pas parti (la personne peut en demander un depuis la page de connexion), et les coordonnées de facturation saisies à l'achat n'ont pas été reprises.",
    );
    // Sans coordonnees, la facture est differee ; rangee en erreur, aucun
    // ecran ne la proposera.
    expect(courrier.text).toContain(
      "Facturation : differee:identite_facturation_absente\n",
    );
    expect(courrier.text).toContain(
      "Aucune facture n'a été rendue pour ce paiement (ligne « Facturation »), et aucun écran ne proposera de l'émettre",
    );
    expect(courrier.text).not.toContain("Un remboursement appelle un avoir");
  });

  it("changement d'offre : la mise a jour leve, l'espace porte pourtant l'abonnement", async () => {
    mockMollie.getPayment.mockResolvedValue(changementDOffre());
    mockDb.tenant.update.mockRejectedValue(new Error("reponse perdue"));
    mockDb.tenant.findFirst.mockResolvedValue({ id: ESPACE_EXISTANT });
    await POST(notification("tr_espace"));
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(evenement().tenantId).toBe(ESPACE_EXISTANT);
    expect(evenement().payload._filet).toMatchObject({
      abonnement: { id: "sub_cree", arrete: false, espace: ESPACE_EXISTANT },
    });
    // L'espace existait : ni lien de bienvenue, ni coordonnees a reprendre.
    const courrier = alerte();
    expect(courrier.text).toContain(
      "À vérifier à la main : cet espace et son offre.",
    );
    expect(courrier.text).not.toContain("lien de bienvenue");
    expect(courrier.text).not.toContain("Un remboursement appelle un avoir");
  });

  // La base ne dit pas si un espace porte l'abonnement. Il est arrete quand
  // meme : un abonnement qui preleve sans espace en face est le pire des
  // deux cas. Mais ni le journal ni le courrier n'affirment que rien n'a ete
  // applique.
  describe("la base ne repond pas non plus a cette verification", () => {
    beforeEach(() => {
      mockProvision.mockResolvedValue({ ok: false, reason: "db_error" });
      mockDb.tenant.findFirst.mockRejectedValue(new Error("base injoignable"));
    });

    it("l'abonnement est arrete, et le journal dit que rien n'a pu etre verifie", async () => {
      const r = await POST(notification("tr_sanscompte"));
      expect(r.status).toBe(500);
      expect(mockMollie.cancelSubscription.mock.calls).toEqual([
        ["cst_neuf", "sub_cree"],
      ]);
      expect(evenement().tenantId).toBeNull();
      expect(evenement().payload._filet).toEqual({
        abonnement: { id: "sub_cree", arrete: true, espaceNonVerifie: true },
        alerte: "envoyee",
      });
    });

    it("le courrier demande de verifier avant tout autre geste", async () => {
      await POST(notification("tr_sanscompte"));
      const courrier = alerte();
      expect(courrier.subject).toBe(
        "[Humanix] Paiement encaissé, à vérifier - Entreprise Exemple",
      );
      expect(courrier.text).not.toContain("n'a pas pu l'appliquer");
      expect(courrier.text).toContain(
        "sub_cree, arrêté : il ne prélèvera aucune échéance.\nAttention : la base n'a pas répondu quand l'application a cherché si un espace portait déjà cet abonnement. Avant tout autre geste, chercher en base un espace dont paymentSubscriptionId vaut cet abonnement.",
      );
      expect(courrier.text).toContain(
        "cet espace porte un abonnement arrêté : les échéances suivantes restent à organiser.",
      );
      // Un espace trouve viendrait d'etre ouvert par cet achat : ni lien de
      // bienvenue, ni coordonnees reprises (le webhook a rendu l'erreur avant).
      expect(mockSignIn).not.toHaveBeenCalled();
      expect(mockReprendre).not.toHaveBeenCalled();
      expect(courrier.text).toContain(
        "S'il en existe un, il a été ouvert sans la suite de l'achat : son lien de bienvenue n'est pas parti",
      );
      // Rembourser ou ouvrir un espace ne se decide que si la recherche ne
      // trouve rien.
      expect(courrier.text).toContain(
        "Le premier paiement reste encaissé. Si aucun espace ne porte cet abonnement, reste à décider : le rembourser depuis Mollie, ou ouvrir l'espace à la main depuis la console de la plateforme.\n",
      );
      expect(courrier.text).not.toContain("encaissé. Reste à décider");
    });

    // Mollie refuse aussi l'arret : « l'arreter » n'est le bon geste que si
    // aucun espace ne porte l'abonnement, et personne ne le sait encore.
    it("Mollie refuse l'arret : le courrier ne demande pas de l'arreter d'emblee", async () => {
      mockMollie.cancelSubscription.mockRejectedValue(
        new Error("Mollie indisponible"),
      );
      await POST(notification("tr_sanscompte"));
      expect(evenement().payload._filet).toEqual({
        abonnement: {
          id: "sub_cree",
          arrete: false,
          erreur: "Mollie indisponible",
          espaceNonVerifie: true,
        },
        alerte: "envoyee",
      });
      const courrier = alerte();
      expect(courrier.subject).toBe(
        "[Humanix] Paiement encaissé, à vérifier, abonnement non arrêté - Entreprise Exemple",
      );
      expect(courrier.text).toContain(
        "S'il en existe un, le paiement a été appliqué malgré l'erreur : laisser l'abonnement en place. Sinon, l'arrêter dans Mollie.",
      );
      expect(courrier.text).toContain(
        "S'il est encore actif dans Mollie, il prélèvera la prochaine échéance.\n",
      );
      expect(courrier.text).not.toContain("échéance : l'y arrêter");
    });
  });

  it("la verification ne se fait pas quand le paiement s'applique", async () => {
    await POST(notification("tr_sanscompte"));
    expect(evenement().status).toBe("applied");
    expect(mockDb.tenant.findFirst).not.toHaveBeenCalled();
  });
});

describe("quand le filet lui-meme rencontre une panne", () => {
  beforeEach(() => {
    mockProvision.mockResolvedValue({
      ok: false,
      reason: "email_already_on_other_tenant",
    });
  });

  it("Mollie refuse l'arret : l'objet du courrier le dit, l'evenement aussi", async () => {
    mockMollie.cancelSubscription.mockRejectedValue(
      new Error("Mollie indisponible"),
    );
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(500);
    const courrier = alerte();
    expect(courrier.subject).toContain("non appliqué, abonnement à arrêter");
    expect(courrier.text).toContain("ABONNEMENT NON ARRÊTÉ : sub_cree");
    expect(courrier.text).toContain("Mollie indisponible");
    expect(courrier.text).toContain(
      "S'il est encore actif dans Mollie, il prélèvera la prochaine échéance : l'y arrêter.",
    );
    expect(courrier.text).not.toContain("il ne prélèvera aucune échéance");
    expect(courrier.text).not.toContain("Attention :");
    expect(evenement().payload._filet).toEqual({
      abonnement: {
        id: "sub_cree",
        arrete: false,
        erreur: "Mollie indisponible",
      },
      alerte: "envoyee",
    });
  });

  it.each([
    [
      "le courrier est refuse",
      () =>
        mockCourrier.sendEmail.mockResolvedValue({
          ok: false,
          reason: "scaleway_tem_500",
        }),
      "echec:scaleway_tem_500",
    ],
    [
      "l'envoi leve",
      () => mockCourrier.sendEmail.mockRejectedValue(new Error("reseau")),
      "echec:reseau",
    ],
    [
      "le courrier n'est pas configure",
      () => mockCourrier.isEmailConfigured.mockReturnValue(false),
      "courrier_non_configure",
    ],
  ])(
    "%s : l'abonnement est arrete quand meme, et l'evenement dit que l'alerte n'est pas partie",
    async (_titre, poser, sort) => {
      poser();
      const r = await POST(notification("tr_sanscompte"));
      expect(r.status).toBe(500);
      expect(mockMollie.cancelSubscription).toHaveBeenCalledTimes(1);
      expect(evenement().payload._filet).toEqual({
        abonnement: { id: "sub_cree", arrete: true },
        alerte: sort,
      });
      // Le journal du serveur reste la derniere trace visible.
      expect(traces()).toContain(sort);
    },
  );

  // Le webhook attend l'alerte avant de ranger l'evenement qui empeche de
  // rejouer le paiement : un service d'envoi muet ne doit pas le retenir.
  it("le service d'envoi ne repond pas : le webhook n'attend pas au-dela du delai", async () => {
    vi.useFakeTimers();
    mockCourrier.sendEmail.mockReturnValue(new Promise(() => {}));
    let reponse: Response | undefined;
    void POST(notification("tr_sanscompte")).then((r) => {
      reponse = r;
    });
    await vi.advanceTimersByTimeAsync(DELAI_ENVOI_MS - 1);
    expect(reponse).toBeUndefined();
    expect(mockDb.billingEvent.create).not.toHaveBeenCalled();
    // La reponse est lue sans attendre le traitement : s'il ne rendait
    // jamais la main, ce test le dirait au lieu de rester bloque.
    await vi.advanceTimersByTimeAsync(1);
    expect(reponse?.status).toBe(500);
    expect(mockMollie.cancelSubscription).toHaveBeenCalledTimes(1);
    expect(evenement().payload._filet).toEqual({
      abonnement: { id: "sub_cree", arrete: true },
      alerte: "sans_reponse",
    });
    expect(traces()).toContain("sans_reponse");
  });

  // L'alerte part AVANT l'ecriture de l'evenement : si la base refuse cette
  // ecriture, le repli general du webhook repond 200 et Mollie ne rejoue
  // rien. L'alerte est alors la seule trace.
  it("le journal des paiements refuse l'ecriture : l'alerte est deja partie", async () => {
    mockDb.billingEvent.create.mockRejectedValueOnce(
      new Error("base injoignable"),
    );
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ internal_error: true });
    expect(mockMollie.cancelSubscription.mock.calls).toEqual([
      ["cst_neuf", "sub_cree"],
    ]);
    expect(mockCourrier.sendEmail).toHaveBeenCalledTimes(1);
    // L'ordre est la regle : l'envoi precede la premiere ecriture, celle
    // qui a ete refusee.
    expect(mockCourrier.sendEmail.mock.invocationCallOrder[0]).toBeLessThan(
      mockDb.billingEvent.create.mock.invocationCallOrder[0],
    );
  });

  it("quand tout repond aussi, l'alerte part avant l'ecriture de l'evenement", async () => {
    await POST(notification("tr_sanscompte"));
    expect(mockDb.billingEvent.create).toHaveBeenCalledTimes(1);
    expect(mockCourrier.sendEmail.mock.invocationCallOrder[0]).toBeLessThan(
      mockDb.billingEvent.create.mock.invocationCallOrder[0],
    );
  });
});

describe("le filet ne se declenche pas quand le paiement s'applique", () => {
  function rienDuFilet() {
    expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
    expect(mockCourrier.sendEmail).not.toHaveBeenCalled();
    expect(evenement().payload).not.toHaveProperty("_filet");
  }

  it("achat sans compte : l'espace est ouvert, l'abonnement reste", async () => {
    const r = await POST(notification("tr_sanscompte"));
    expect(r.status).toBe(200);
    expect(evenement().status).toBe("applied");
    expect(evenement().tenantId).toBe("espace-neuf");
    expect(mockProvision).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentCustomerId: "cst_neuf",
        paymentSubscriptionId: "sub_cree",
      }),
    );
    expect(mockSignIn).toHaveBeenCalledTimes(1);
    rienDuFilet();
  });

  it("changement d'offre : l'espace est mis a jour, l'abonnement reste", async () => {
    mockMollie.getPayment.mockResolvedValue(changementDOffre());
    const r = await POST(notification("tr_espace"));
    expect(r.status).toBe(200);
    expect(mockDb.tenant.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: ESPACE_EXISTANT },
        data: expect.objectContaining({ paymentSubscriptionId: "sub_cree" }),
      }),
    );
    rienDuFilet();
  });

  it("premier paiement echoue : rien n'est encaisse, personne n'est derange", async () => {
    mockMollie.getPayment.mockResolvedValue(
      achatSansCompte({ status: "failed" }),
    );
    await POST(notification("tr_sanscompte"));
    expect(mockMollie.createSubscriptionForCustomer).not.toHaveBeenCalled();
    rienDuFilet();
  });
});

// Le courrier dit « un premier paiement est encaisse ». Il ne doit partir ni
// pour une echeance, ni pour un paiement qui n'est pas encaisse : l'espace
// existe, et l'abonnement en cours n'est pas celui d'un achat sans suite.
describe("le filet ne vaut que pour un premier paiement encaisse", () => {
  function echeance(statut: string) {
    return {
      ...changementDOffre(),
      id: "tr_echeance",
      status: statut,
      sequenceType: "recurring",
      subscriptionId: "sub_en_cours",
    };
  }

  it.each([
    ["une echeance encaissee", "paid"],
    ["une echeance en echec", "failed"],
  ])(
    "%s dont la mise a jour echoue : ni alerte, ni abonnement arrete",
    async (_titre, statut) => {
      mockMollie.getPayment.mockResolvedValue(echeance(statut));
      mockDb.tenant.update.mockRejectedValue(new Error("base injoignable"));
      const r = await POST(notification("tr_echeance"));
      expect(r.status).toBe(500);
      const e = evenement();
      expect(e.status).toBe("error");
      expect(e.errorMessage).toBe("base injoignable");
      expect(e.payload).not.toHaveProperty("_filet");
      expect(mockMollie.cancelSubscription).not.toHaveBeenCalled();
      expect(mockCourrier.sendEmail).not.toHaveBeenCalled();
    },
  );
});
