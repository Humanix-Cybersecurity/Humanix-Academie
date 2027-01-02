// SPDX-License-Identifier: AGPL-3.0-or-later
//
// L'alerte d'un premier paiement encaisse que rien n'a pu appliquer.
//
// Elle est le seul moyen, pour la plateforme, de savoir qu'une personne a
// paye sans rien recevoir. Ces tests tiennent trois choses : elle part a la
// bonne adresse, elle dit de quoi agir, et elle ne fait jamais tomber le
// webhook qui l'appelle.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { courrier } = vi.hoisted(() => ({
  courrier: { isEmailConfigured: vi.fn(), sendEmail: vi.fn() },
}));
vi.mock("@/lib/email", () => courrier);

import {
  DELAI_ENVOI_MS,
  adresseDesAlertes,
  alerterPaiementSansSuite,
  composerAlerte,
  type PaiementSansSuite,
} from "./paiement-sans-suite";

function paiement(surcharge: Partial<PaiementSansSuite> = {}) {
  return {
    paiementId: "tr_sanscompte",
    clientMollie: "cst_neuf",
    evenement: "tr_sanscompte_paid",
    montant: { value: "48.00", currency: "EUR" },
    plan: "pro",
    cycle: "monthly",
    sieges: "16",
    organisation: "Entreprise Exemple",
    adresse: "direction@entreprise.example",
    motif: "provisioning_failed:email_already_on_other_tenant",
    abonnement: { id: "sub_cree", arrete: true as const },
    ...surcharge,
  } satisfies PaiementSansSuite;
}

let journal: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  journal = vi.spyOn(console, "error").mockImplementation(() => {});
  courrier.isEmailConfigured.mockReturnValue(true);
  courrier.sendEmail.mockResolvedValue({ ok: true, providerMessageId: "m1" });
});

afterEach(() => {
  journal.mockRestore();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Ce qui reste a faire, d'apres le courrier : la phrase du geste a la main. */
function reste(surcharge: Partial<PaiementSansSuite> = {}): string {
  const ligne = composerAlerte(paiement(surcharge))
    .text.split("\n")
    .find((l) => l.startsWith("Le premier paiement reste encaissé."));
  return ligne ?? "";
}

describe("adresseDesAlertes", () => {
  it("prend l'adresse reglee pour la plateforme", () => {
    vi.stubEnv("FOUNDER_NOTIFICATION_EMAIL", " alertes@plateforme.example ");
    expect(adresseDesAlertes()).toBe("alertes@plateforme.example");
  });

  // .env.example livre la variable vide : un « ?? » la garderait vide, et
  // l'alerte partirait sans destinataire.
  it.each(["", "   "])("tient une variable vide (%o) pour absente", (v) => {
    vi.stubEnv("FOUNDER_NOTIFICATION_EMAIL", v);
    expect(adresseDesAlertes()).toBe("contact@humanix-cybersecurity.fr");
  });
});

describe("composerAlerte", () => {
  it("dit le paiement, le montant, l'offre et ce que la personne a saisi", () => {
    const { subject, text } = composerAlerte(paiement());
    expect(subject).toBe(
      "[Humanix] Paiement encaissé, non appliqué - Entreprise Exemple",
    );
    expect(text).toContain("Paiement Mollie : tr_sanscompte");
    expect(text).toContain("Montant encaissé : 48.00 EUR");
    expect(text).toContain("Offre : pro, mensuel, 16 siège(s)");
    expect(text).toContain("Organisation saisie : Entreprise Exemple");
    expect(text).toContain("Adresse saisie : direction@entreprise.example");
    expect(text).toContain("événement tr_sanscompte_paid");
  });

  // C'est sous le client Mollie que se retrouvent le paiement, l'abonnement
  // et les coordonnees saisies a l'achat.
  it("donne le client Mollie, quand le paiement en porte un", () => {
    expect(composerAlerte(paiement()).text).toContain(
      "Paiement Mollie : tr_sanscompte\nClient Mollie : cst_neuf\n",
    );
    for (const clientMollie of [null, undefined, ""]) {
      expect(composerAlerte(paiement({ clientMollie })).text).not.toContain(
        "Client Mollie",
      );
    }
  });

  // Le courrier part avant l'ecriture de l'evenement : il ne peut pas
  // promettre que le journal des paiements le porte. Et aucun ecran ne montre
  // un evenement en erreur : il nomme la table ou le lire.
  it("dit ou est la trace, sans promettre qu'elle est ecrite", () => {
    expect(composerAlerte(paiement()).text).toContain(
      "Trace : événement tr_sanscompte_paid de la table BillingEvent (le journal des paiements), rangé en erreur. Il est écrit après l'envoi de ce courrier : s'il manque, la base ne répondait pas non plus. Aucun écran ne l'affiche.",
    );
  });

  it("donne le motif tel que le journal le range, et en clair", () => {
    const { text } = composerAlerte(paiement());
    expect(text).toContain(
      "Motif : provisioning_failed:email_already_on_other_tenant (l'adresse a déjà un compte dans un autre espace)",
    );
  });

  // Un motif est un texte d'erreur quelconque : il ne doit pas etre pris pour
  // une propriete heritee des tables de motifs.
  it.each(["base injoignable", "constructor", "toString"])(
    "garde un motif inconnu tel quel, sans l'habiller (%s)",
    (motif) => {
      const { text } = composerAlerte(paiement({ motif }));
      expect(text).toContain(`Motif : ${motif}\n`);
      expect(text).toContain(
        "ou ouvrir l'espace à la main depuis la console de la plateforme.",
      );
    },
  );

  it("reconnait un echec de creation d'abonnement, quel que soit son detail", () => {
    const { text } = composerAlerte(
      paiement({
        motif: "subscription_create_failed:mandat invalide",
        abonnement: null,
      }),
    );
    expect(text).toContain("(la création de l'abonnement a échoué)");
  });

  // Le courrier parle de cet abonnement-la : l'espace ou le client Mollie
  // peut en porter un autre, que ce traitement n'a ni cree ni arrete.
  it("dit que l'abonnement est arrete, et que lui ne prelevera rien", () => {
    const { subject, text } = composerAlerte(paiement());
    expect(text).toContain(
      "Abonnement : sub_cree, arrêté : il ne prélèvera aucune échéance.\n",
    );
    expect(subject).toBe(
      "[Humanix] Paiement encaissé, non appliqué - Entreprise Exemple",
    );
  });

  it("dit en tete qu'un abonnement n'a PAS pu etre arrete", () => {
    const { subject, text } = composerAlerte(
      paiement({
        abonnement: {
          id: "sub_cree",
          arrete: false,
          erreur: "Mollie indisponible",
        },
      }),
    );
    expect(subject).toBe(
      "[Humanix] Paiement encaissé, non appliqué, abonnement à arrêter - Entreprise Exemple",
    );
    expect(text).toContain(
      "ABONNEMENT NON ARRÊTÉ : sub_cree (Mollie indisponible).\nS'il est encore actif dans Mollie, il prélèvera la prochaine échéance : l'y arrêter.\n",
    );
    expect(text).not.toContain("il ne prélèvera aucune échéance");
  });

  it.each([null, undefined])(
    "dit que ce traitement n'a cree aucun abonnement quand il n'y en a pas (%o)",
    (abonnement) => {
      const { subject, text } = composerAlerte(
        paiement({
          abonnement,
          motif: "metadata_invalide_ou_customer_manquant",
        }),
      );
      expect(text).toContain("Abonnement : ce traitement n'en a créé aucun.");
      expect(text).not.toContain("À vérifier dans Mollie");
      expect(subject).not.toContain("à arrêter");
    },
  );

  // Ce motif tombe quand l'offre OU le client manque : le courrier dit « ou »,
  // sous une ligne qui donne ce client.
  it("ne dit pas qu'il n'y a pas de client Mollie quand seule l'offre manque", () => {
    const { text } = composerAlerte(
      paiement({
        abonnement: null,
        motif: "metadata_invalide_ou_customer_manquant",
      }),
    );
    expect(text).toContain("Client Mollie : cst_neuf");
    expect(text).toContain(
      "Motif : metadata_invalide_ou_customer_manquant (le paiement ne porte pas d'offre valide, ou pas de client Mollie)",
    );
  });

  // Un appel qui echoue ne dit pas ce que Mollie a fait de la demande :
  // l'abonnement a pu etre cree sans que sa reponse nous parvienne.
  it("n'affirme pas qu'aucun abonnement n'existe quand sa creation a echoue", () => {
    const { text } = composerAlerte(
      paiement({
        motif: "subscription_create_failed:delai depasse",
        abonnement: null,
      }),
    );
    expect(text).toContain(
      "Abonnement : sa création a échoué, aucun identifiant n'a été reçu. À vérifier dans Mollie : qu'aucun abonnement n'a été créé pour ce client après ce paiement.",
    );
    expect(text).not.toContain("n'en a créé aucun");
  });

  // Le client Mollie d'un espace peut porter un abonnement plus ancien, que
  // ce traitement n'a pas cree : « aucun abonnement n'existe » enverrait
  // l'arreter. La consigne vise ce qui a ete cree apres ce paiement, et le
  // courrier dit ce que devient un abonnement que l'espace portait deja.
  it("changement d'offre : ne met pas en cause un abonnement plus ancien", () => {
    const { text } = composerAlerte(
      paiement({
        organisation: undefined,
        adresse: undefined,
        espaceId: "cmsx123",
        motif: "subscription_create_failed:delai depasse",
        abonnement: null,
      }),
    );
    expect(text).toContain(
      "À vérifier dans Mollie : qu'aucun abonnement n'a été créé pour ce client après ce paiement.\n",
    );
    expect(text).toContain(
      "Il ne crée aucun abonnement Mollie : les échéances suivantes restent à organiser. Si l'espace portait déjà un abonnement, celui-ci continue de prélever le montant de l'ancienne offre.\n",
    );
  });

  it("nomme l'espace quand c'est un changement d'offre", () => {
    const { subject, text } = composerAlerte(
      paiement({
        organisation: undefined,
        adresse: undefined,
        espaceId: "cmsx123",
      }),
    );
    expect(subject).toContain("- espace cmsx123");
    expect(text).toContain("Espace : cmsx123");
    expect(text).not.toContain("Organisation saisie");
    expect(text).not.toContain("Adresse saisie");
  });

  it("dit le cycle annuel, et garde un cycle inconnu tel quel", () => {
    expect(composerAlerte(paiement({ cycle: "annual" })).text).toContain(
      "pro, annuel, 16",
    );
    expect(composerAlerte(paiement({ cycle: "hebdo" })).text).toContain(
      "pro, hebdo, 16",
    );
  });

  // Le nom d'organisation vient d'un formulaire public.
  it("ramene une saisie a une ligne, dans l'objet comme dans le corps", () => {
    const { subject, text } = composerAlerte(
      paiement({
        organisation: `Entreprise\r\nBcc: tiers@ailleurs.example\n${"x".repeat(200)}`,
      }),
    );
    expect(subject).not.toMatch(/[\r\n]/);
    expect(subject.length).toBeLessThan(140);
    const ligne = text
      .split("\n")
      .find((l) => l.startsWith("Organisation saisie"));
    expect(ligne).toContain("Entreprise Bcc: tiers@ailleurs.example");
    expect(text.split("\n")).not.toContain("Bcc: tiers@ailleurs.example");
  });

  // Un caractere de controle peut faire refuser le courrier par le service
  // d'envoi ; une marque de sens d'ecriture peut maquiller ce qui est lu.
  it("retire d'une saisie les caracteres de controle et les marques invisibles", () => {
    const { subject, text } = composerAlerte(
      paiement({
        organisation: "Entre\u0000prise\u0007 \u202Eelpmexe\u2066\u200B SA",
        adresse: "direction\u0085@entreprise.example",
      }),
    );
    const invisibles = /[\p{Cc}\p{Cf}]/u;
    expect(subject).not.toMatch(invisibles);
    for (const ligne of text.split("\n")) expect(ligne).not.toMatch(invisibles);
    expect(text).toContain("Organisation saisie : Entre prise elpmexe SA");
    expect(text).toContain("Adresse saisie : direction @entreprise.example");
  });

  // La borne ne coupe pas un caractere en deux : une moitie de caractere
  // donne un texte que le service d'envoi peut refuser.
  it("borne une saisie entre deux caracteres entiers", () => {
    const { subject } = composerAlerte(
      paiement({ organisation: `${"a".repeat(79)}😀 suite` }),
    );
    expect(subject.endsWith(`${"a".repeat(79)}😀`)).toBe(true);
    expect(() => encodeURIComponent(subject)).not.toThrow();
  });

  it("dit ce qui reste a faire", () => {
    const { text } = composerAlerte(paiement({ motif: "base injoignable" }));
    expect(text).toContain(
      "Le premier paiement reste encaissé. Reste à décider : le rembourser depuis Mollie, ou ouvrir l'espace à la main depuis la console de la plateforme.",
    );
  });

  // La console ouvre un espace par les regles du webhook : ce qu'il a
  // refuse, elle le refuse aussi. Le courrier dit quoi changer.
  it.each([
    [
      "provisioning_failed:email_already_on_other_tenant",
      "console de la plateforme, avec une autre adresse (la console refuse celle-ci pour le même motif).",
    ],
    [
      "provisioning_failed:invalid_email",
      "console de la plateforme, avec une autre adresse (la console refuse celle-ci pour le même motif).",
    ],
    [
      "provisioning_failed:community_slug_collision",
      "console de la plateforme, sous un autre nom (la console refuse celui-ci pour le même motif).",
    ],
    [
      "provisioning_failed:invalid_plan",
      "console de la plateforme, sous une autre offre (la console refuse celle-ci pour le même motif).",
    ],
    ["provisioning_failed:db_error", "console de la plateforme."],
    ["customer_email_unresolved", "console de la plateforme."],
  ])(
    "motif %s : le courrier dit quoi changer pour que la console ne refuse pas a son tour",
    (motif, fin) => {
      expect(reste({ motif }).endsWith(fin)).toBe(true);
    },
  );

  // Un espace existe deja pour ce client Mollie : en ouvrir un second ne
  // reparerait rien, et rien de ce qui suit une ouverture a la main ne vaut.
  it("n'envoie pas ouvrir un espace quand il en existe deja un pour ce client", () => {
    const motif = "provisioning_failed:invalid_state";
    const phrase = reste({ motif });
    expect(phrase).toContain(
      "ou vérifier à la main l'espace qui existe déjà pour ce client Mollie.",
    );
    expect(phrase).not.toContain("ouvrir l'espace");
    expect(composerAlerte(paiement({ motif })).text).not.toContain(
      "Un espace ouvert à la main",
    );
  });

  // La console ouvre un espace sans identifiant de paiement, et elle ne
  // facture que les paiements ranges sans erreur sous un espace : ni
  // l'abonnement, ni la facture, ni les coordonnees ne suivent.
  it("previent de ce qu'un espace ouvert a la main ne reprend pas", () => {
    const { text } = composerAlerte(paiement());
    expect(text).toContain(
      "Un espace ouvert à la main n'est relié ni à un abonnement Mollie, ni à ce paiement : la console ne proposera pas ce paiement à la facturation, et les coordonnées de facturation saisies à l'achat sont à ressaisir.",
    );
    expect(text).not.toContain("ne crée aucun abonnement Mollie");
  });

  it("dit la facture emise, et l'avoir qu'un remboursement appelle", () => {
    const { text } = composerAlerte(paiement({ facturation: "FA-2027-0001" }));
    expect(text).toContain("Facturation : FA-2027-0001\n");
    expect(text).toContain(
      "Une facture est émise pour ce paiement (ligne « Facturation »). Son libellé reprend l'offre que l'espace avait en base à l'émission, pas forcément l'offre payée : la relire. Un remboursement appelle un avoir.",
    );
    expect(text).not.toContain("Aucune facture n'a été rendue");
    for (const facturation of [null, undefined, ""]) {
      const sans = composerAlerte(paiement({ facturation })).text;
      expect(sans).not.toContain("Facturation :");
      expect(sans).not.toContain("Un remboursement appelle un avoir");
      expect(sans).not.toContain("Aucune facture n'a été rendue");
    }
  });

  // Une facture differee ou en erreur ne se rattrape par aucun ecran : la
  // facturation ecarte un paiement range en erreur. Le courrier le dit. Il
  // ecrit « rendue », pas « emise » : une facturation en erreur ne dit pas
  // ce qu'elle a ecrit. Et il ne parle pas d'avoir.
  it.each([
    "differee:identite_facturation_absente",
    "erreur:tenant introuvable",
    "erreur:base injoignable",
  ])("dit qu'aucune facture n'a ete rendue (%s)", (facturation) => {
    const { text } = composerAlerte(paiement({ facturation }));
    expect(text).toContain(`Facturation : ${facturation}\n`);
    expect(text).toContain(
      "Aucune facture n'a été rendue pour ce paiement (ligne « Facturation »), et aucun écran ne proposera de l'émettre : la facturation écarte un paiement rangé en erreur.",
    );
    expect(text).not.toContain("Un remboursement appelle un avoir");
  });

  // La console de la plateforme ouvre un espace, elle ne change pas l'offre
  // d'un espace existant : le courrier ne doit pas y envoyer, et il dit que
  // le geste n'a pas d'ecran.
  it("ne renvoie pas a la console pour un espace qui existe deja", () => {
    const { text } = composerAlerte(
      paiement({
        organisation: undefined,
        adresse: undefined,
        espaceId: "cmsx123",
      }),
    );
    expect(text).toContain(
      "Reste à décider : le rembourser depuis Mollie, ou appliquer l'offre à cet espace, s'il existe toujours.\n",
    );
    expect(text).not.toContain("console de la plateforme");
    // Ni quand l'ouverture d'un espace aurait ete refusee par la console.
    expect(
      reste({
        organisation: undefined,
        adresse: undefined,
        espaceId: "cmsx123",
        motif: "provisioning_failed:invalid_state",
      }),
    ).toContain("ou appliquer l'offre à cet espace, s'il existe toujours.");
    expect(text).toContain(
      "Aucun écran de la console ne change l'offre d'un espace : ce geste se fait en base. Il ne crée aucun abonnement Mollie : les échéances suivantes restent à organiser. Si l'espace portait déjà un abonnement, celui-ci continue de prélever le montant de l'ancienne offre.",
    );
    expect(text).not.toContain("Un espace ouvert à la main");
  });

  // Un espace existe deja pour ce client Mollie (paiement rejoue, espace
  // reste sans compte d'administration) : le courrier le nomme, et n'envoie
  // pas en ouvrir un second, quel que soit le motif.
  describe("quand un espace existe deja pour ce client Mollie", () => {
    it.each([
      "provisioning_failed:invalid_state",
      "customer_email_unresolved",
      "provisioning_failed:email_already_on_other_tenant",
      "base injoignable",
    ])("le nomme et renvoie le verifier (%s)", (motif) => {
      const surcharge = { motif, espaceDuClient: "cmsx789" };
      const { text } = composerAlerte(paiement(surcharge));
      expect(text).toContain(
        "Espace qui existe déjà pour ce client Mollie : cmsx789\n",
      );
      expect(reste(surcharge)).toBe(
        "Le premier paiement reste encaissé. Reste à décider : le rembourser depuis Mollie, ou vérifier à la main l'espace qui existe déjà pour ce client Mollie.",
      );
      expect(text).not.toContain("ouvrir l'espace");
      expect(text).not.toContain("Un espace ouvert à la main");
    });

    it("ne dit rien de tel quand la base n'en rattache aucun", () => {
      for (const espaceDuClient of [null, undefined, ""]) {
        expect(composerAlerte(paiement({ espaceDuClient })).text).not.toContain(
          "Espace qui existe déjà",
        );
      }
    });

    // Un changement d'offre nomme deja son espace, sur sa propre ligne.
    it("ne double pas la ligne de l'espace qui change d'offre", () => {
      const { text } = composerAlerte(
        paiement({
          organisation: undefined,
          adresse: undefined,
          espaceId: "cmsx123",
          espaceDuClient: "cmsx123",
        }),
      );
      expect(text).toContain("Espace : cmsx123\n");
      expect(text).not.toContain("Espace qui existe déjà");
      expect(text).toContain(
        "ou appliquer l'offre à cet espace, s'il existe toujours.",
      );
    });
  });

  // La recherche de l'espace qui porterait l'abonnement a echoue. Le webhook
  // arrete quand meme, mais le courrier ne peut plus affirmer que rien n'a
  // ete applique, ni qu'un abonnement non arrete est a arreter.
  describe("quand la base n'a pas pu dire si un espace porte l'abonnement", () => {
    const CHERCHER =
      "Attention : la base n'a pas répondu quand l'application a cherché si un espace portait déjà cet abonnement. Avant tout autre geste, chercher en base un espace dont paymentSubscriptionId vaut cet abonnement.";
    const arrete = () =>
      composerAlerte(
        paiement({
          abonnement: { id: "sub_cree", arrete: true, espaceNonVerifie: true },
        }),
      );
    const nonArrete = () =>
      composerAlerte(
        paiement({
          abonnement: {
            id: "sub_cree",
            arrete: false,
            erreur: "Mollie indisponible",
            espaceNonVerifie: true,
          },
        }),
      );

    it("n'affirme pas que rien n'a ete applique", () => {
      for (const { subject, text } of [arrete(), nonArrete()]) {
        expect(subject).toContain("Paiement encaissé, à vérifier");
        expect(subject).not.toContain("non appliqué");
        expect(text).toContain(
          "Un premier paiement est encaissé. Son application s'est terminée en erreur, et l'application n'a pas pu vérifier ce qui en a été écrit.",
        );
        expect(text).not.toContain("n'a pas pu l'appliquer");
      }
    });

    it("abonnement arrete : dit quoi chercher, et ce que vaut un espace trouve", () => {
      const { subject, text } = arrete();
      expect(text).toContain(
        `Abonnement : sub_cree, arrêté : il ne prélèvera aucune échéance.\n${CHERCHER} S'il en existe un, le paiement a été appliqué malgré l'erreur, et cet espace porte un abonnement arrêté : les échéances suivantes restent à organiser.\n`,
      );
      expect(subject).not.toContain("abonnement");
    });

    // Sans savoir si un espace le porte, « l'arreter » n'est pas encore le
    // bon geste : ni l'objet ni le corps ne le demandent d'emblee.
    it("abonnement non arrete : ne demande pas de l'arreter avant d'avoir verifie", () => {
      const { subject, text } = nonArrete();
      expect(subject).toBe(
        "[Humanix] Paiement encaissé, à vérifier, abonnement non arrêté - Entreprise Exemple",
      );
      expect(text).toContain(
        `ABONNEMENT NON ARRÊTÉ : sub_cree (Mollie indisponible).\nS'il est encore actif dans Mollie, il prélèvera la prochaine échéance.\n${CHERCHER} S'il en existe un, le paiement a été appliqué malgré l'erreur : laisser l'abonnement en place. Sinon, l'arrêter dans Mollie.\n`,
      );
      expect(text).not.toContain("échéance : l'y arrêter");
    });

    it("ne dit rien de tel quand la verification a repondu", () => {
      const verifies = [
        composerAlerte(paiement()),
        composerAlerte(
          paiement({
            abonnement: { id: "sub_cree", arrete: false, erreur: "refus" },
          }),
        ),
      ];
      for (const { subject, text } of verifies) {
        expect(text).not.toContain("Attention :");
        expect(subject).toContain("non appliqué");
        expect(subject).not.toContain("non arrêté");
        expect(text).toContain("n'a pas pu l'appliquer");
        expect(text).toContain(
          "Le premier paiement reste encaissé. Reste à décider : le rembourser depuis Mollie, ou ",
        );
        expect(text).not.toContain("Si aucun espace ne porte cet abonnement");
        expect(text).not.toContain("S'il en existe un");
      }
    });

    // Si un espace porte l'abonnement, le paiement est applique : il n'y a
    // ni remboursement ni seconde ouverture a decider. Le courrier ne propose
    // ces gestes que pour le cas ou la recherche ne trouve rien.
    it("ne propose un geste que si aucun espace ne porte l'abonnement", () => {
      for (const { text } of [arrete(), nonArrete()]) {
        expect(text).toContain(
          "\nLe premier paiement reste encaissé. Si aucun espace ne porte cet abonnement, reste à décider : le rembourser depuis Mollie, ou ouvrir l'espace à la main depuis la console de la plateforme, avec une autre adresse (la console refuse celle-ci pour le même motif).\n",
        );
        expect(text).not.toContain("encaissé. Reste à décider");
      }
    });

    // Achat sans compte : un espace trouve viendrait d'etre ouvert par cet
    // achat, et l'erreur a coupe le traitement avant le lien de bienvenue et
    // la reprise des coordonnees.
    it("achat sans compte : dit ce qu'un espace trouve n'a pas recu", () => {
      const SUITE =
        "S'il en existe un, il a été ouvert sans la suite de l'achat : son lien de bienvenue n'est pas parti (la personne peut en demander un depuis la page de connexion), et les coordonnées de facturation saisies à l'achat n'ont pas été reprises.";
      expect(arrete().text).toContain(
        `les échéances suivantes restent à organiser.\n${SUITE}\n\nLe premier paiement reste encaissé.`,
      );
      expect(nonArrete().text).toContain(
        `Sinon, l'arrêter dans Mollie.\n${SUITE}\n\nLe premier paiement reste encaissé.`,
      );
    });

    // Un espace qui existait avant l'achat n'a pas ete ouvert par lui : ni
    // lien de bienvenue, ni coordonnees a reprendre.
    it.each([
      [
        "l'espace qui change d'offre",
        { organisation: undefined, adresse: undefined, espaceId: "cmsx123" },
        "appliquer l'offre à cet espace, s'il existe toujours",
      ],
      [
        "l'espace deja rattache a ce client Mollie",
        { espaceDuClient: "cmsx789" },
        "vérifier à la main l'espace qui existe déjà pour ce client Mollie",
      ],
    ] as const)("ne parle pas d'ouverture pour %s", (_nom, avant, geste) => {
      const { text } = composerAlerte(
        paiement({
          ...avant,
          abonnement: { id: "sub_cree", arrete: true, espaceNonVerifie: true },
        }),
      );
      expect(text).toContain("Attention :");
      expect(text).not.toContain("sans la suite de l'achat");
      expect(text).toContain(
        `Le premier paiement reste encaissé. Si aucun espace ne porte cet abonnement, reste à décider : le rembourser depuis Mollie, ou ${geste}.\n`,
      );
    });
  });
});

// L'erreur est tombee apres l'ecriture : un espace porte l'abonnement. Le
// courrier ne doit alors ni annoncer un arret, ni proposer un remboursement.
describe("composerAlerte, quand un espace porte deja l'abonnement", () => {
  const laisse = () =>
    composerAlerte(
      paiement({
        motif: "provisioning_failed:db_error",
        abonnement: { id: "sub_cree", arrete: false, espace: "cmsx456" },
      }),
    );

  it("l'objet dit « a verifier », pas « non applique » ni « a arreter »", () => {
    expect(laisse().subject).toBe(
      "[Humanix] Paiement encaissé, à vérifier - Entreprise Exemple",
    );
  });

  it("dit que l'abonnement est laisse en place, et quel espace le porte", () => {
    const { text } = laisse();
    expect(text).toContain(
      "Abonnement : sub_cree, laissé en place : l'espace cmsx456 le porte.",
    );
    expect(text).not.toContain("ABONNEMENT NON ARRÊTÉ");
    expect(text).not.toContain("il ne prélèvera aucune échéance");
  });

  it("ne dit pas que rien n'a ete applique", () => {
    const { text } = laisse();
    expect(text).not.toContain("n'a pas pu l'appliquer");
    expect(text).toContain("un espace porte déjà l'abonnement");
  });

  // L'ouverture a rendu une erreur, et l'espace existe : le motif en clair
  // dit l'erreur rendue, pas un echec d'ecriture que la premiere ligne du
  // courrier dementirait.
  it("ne dit pas que l'ecriture a echoue", () => {
    const { text } = laisse();
    expect(text).toContain(
      "Motif : provisioning_failed:db_error (la base a rendu une erreur à l'ouverture de l'espace)\n",
    );
    expect(text).not.toContain("a échoué");
  });

  it("demande une verification, pas un remboursement", () => {
    const { text } = laisse();
    expect(text).toContain("Rien n'a été arrêté ni remboursé.");
    expect(text).toContain("À vérifier à la main : cet espace et son offre.");
    expect(text).not.toContain("rembourser depuis Mollie");
    expect(text).not.toContain("ouvert à la main");
    expect(text).not.toContain("ne crée aucun abonnement Mollie");
    expect(text).not.toContain("Attention :");
    expect(text).toContain("événement tr_sanscompte_paid");
  });

  // Achat sans compte : l'erreur a coupe le traitement juste apres
  // l'ouverture. Le lien de bienvenue n'est pas parti et les coordonnees
  // n'ont pas ete reprises : le courrier le dit a l'indicatif.
  it("achat sans compte : dit ce que l'ouverture n'a pas fini", () => {
    const { text } = laisse();
    expect(text).toContain(
      "L'espace a été ouvert sans la suite de l'achat : son lien de bienvenue n'est pas parti (la personne peut en demander un depuis la page de connexion), et les coordonnées de facturation saisies à l'achat n'ont pas été reprises.",
    );
  });

  // Un espace qui changeait d'offre existait deja : ni lien de bienvenue, ni
  // coordonnees a reprendre.
  it("changement d'offre : ne parle ni de lien de bienvenue ni de coordonnees", () => {
    const { text } = composerAlerte(
      paiement({
        organisation: undefined,
        adresse: undefined,
        espaceId: "cmsx456",
        motif: "reponse perdue",
        abonnement: { id: "sub_cree", arrete: false, espace: "cmsx456" },
      }),
    );
    expect(text).toContain("À vérifier à la main : cet espace et son offre.");
    expect(text).not.toContain("lien de bienvenue");
    expect(text).not.toContain("coordonnées de facturation");
  });

  // L'espace porteur est facture : la ligne est dite, pas l'avoir, puisque
  // rien n'est a rembourser.
  it("dit la facturation sans parler d'avoir", () => {
    const { text } = composerAlerte(
      paiement({
        motif: "provisioning_failed:db_error",
        abonnement: { id: "sub_cree", arrete: false, espace: "cmsx456" },
        facturation: "FA-2027-0001",
      }),
    );
    expect(text).toContain("Facturation : FA-2027-0001\n");
    expect(text).not.toContain("Un remboursement appelle un avoir");
    expect(text).not.toContain("Aucune facture n'a été rendue");
  });

  // Sans coordonnees reprises, la facture de l'espace porteur est differee,
  // et l'evenement range en erreur la sort des ecrans de facturation.
  it("dit qu'une facture differee ne sera proposee par aucun ecran", () => {
    const { text } = composerAlerte(
      paiement({
        motif: "provisioning_failed:db_error",
        abonnement: { id: "sub_cree", arrete: false, espace: "cmsx456" },
        facturation: "differee:identite_facturation_absente",
      }),
    );
    expect(text).toContain(
      "Aucune facture n'a été rendue pour ce paiement (ligne « Facturation »), et aucun écran ne proposera de l'émettre : la facturation écarte un paiement rangé en erreur.",
    );
    expect(text).not.toContain("Un remboursement appelle un avoir");
  });
});

describe("alerterPaiementSansSuite", () => {
  it("envoie un courrier en texte seul a l'adresse de la plateforme", async () => {
    vi.stubEnv("FOUNDER_NOTIFICATION_EMAIL", "alertes@plateforme.example");
    expect(await alerterPaiementSansSuite(paiement())).toBe("envoyee");
    expect(courrier.sendEmail).toHaveBeenCalledTimes(1);
    const envoi = courrier.sendEmail.mock.calls[0][0];
    expect(envoi.to).toBe("alertes@plateforme.example");
    expect(envoi.text).toContain("tr_sanscompte");
    expect(envoi).not.toHaveProperty("html");
  });

  it("n'envoie rien quand le courrier n'est pas configure, et le dit", async () => {
    courrier.isEmailConfigured.mockReturnValue(false);
    expect(await alerterPaiementSansSuite(paiement())).toBe(
      "courrier_non_configure",
    );
    expect(courrier.sendEmail).not.toHaveBeenCalled();
  });

  it("rend le refus du service d'envoi", async () => {
    courrier.sendEmail.mockResolvedValue({
      ok: false,
      reason: "scaleway_tem_500",
    });
    expect(await alerterPaiementSansSuite(paiement())).toBe(
      "echec:scaleway_tem_500",
    );
  });

  it("ne leve pas quand l'envoi leve", async () => {
    courrier.sendEmail.mockRejectedValue(new Error("reseau"));
    await expect(alerterPaiementSansSuite(paiement())).resolves.toBe(
      "echec:reseau",
    );
  });

  // Le webhook attend l'alerte avant de ranger l'evenement qui empeche de
  // rejouer le paiement : un service d'envoi muet ne doit pas le retenir.
  it("n'attend pas le service d'envoi au-dela du delai, et dit qu'il n'a pas repondu", async () => {
    vi.useFakeTimers();
    courrier.sendEmail.mockReturnValue(new Promise(() => {}));
    let sort: string | undefined;
    void alerterPaiementSansSuite(paiement()).then((s) => {
      sort = s;
    });
    await vi.advanceTimersByTimeAsync(DELAI_ENVOI_MS - 1);
    expect(sort).toBeUndefined();
    // Le sort est lu sans attendre l'alerte : si elle ne rendait jamais la
    // main, ce test le dirait au lieu de rester bloque.
    await vi.advanceTimersByTimeAsync(1);
    expect(sort).toBe("sans_reponse");
    expect(JSON.stringify(journal.mock.calls)).toContain("sans_reponse");
  });

  // Mollie rejoue une notification restee sans reponse : le delai doit
  // rester court devant le temps qu'un webhook peut prendre.
  it("le delai laisse au service d'envoi reste de quelques secondes", () => {
    expect(DELAI_ENVOI_MS).toBeGreaterThanOrEqual(1_000);
    expect(DELAI_ENVOI_MS).toBeLessThanOrEqual(10_000);
  });

  it("ne laisse aucun minuteur derriere un envoi qui repond", async () => {
    vi.useFakeTimers();
    expect(await alerterPaiementSansSuite(paiement())).toBe("envoyee");
    expect(vi.getTimerCount()).toBe(0);
  });

  // Un envoi qui echoue apres le delai ne doit plus rien faire tomber.
  it("un echec tardif de l'envoi ne leve rien", async () => {
    vi.useFakeTimers();
    let rejeter: (e: Error) => void = () => {};
    courrier.sendEmail.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejeter = reject;
      }),
    );
    let sort: string | undefined;
    void alerterPaiementSansSuite(paiement()).then((s) => {
      sort = s;
    });
    await vi.advanceTimersByTimeAsync(DELAI_ENVOI_MS);
    expect(sort).toBe("sans_reponse");
    const nonGerees: unknown[] = [];
    const noter = (raison: unknown) => nonGerees.push(raison);
    process.on("unhandledRejection", noter);
    try {
      rejeter(new Error("reseau coupe"));
      vi.useRealTimers();
      await new Promise((resolve) => setTimeout(resolve, 20));
    } finally {
      process.off("unhandledRejection", noter);
    }
    expect(nonGerees).toEqual([]);
  });

  it("laisse une trace au journal du serveur, sans ce que la personne a saisi", async () => {
    courrier.sendEmail.mockResolvedValue({ ok: false, reason: "refus" });
    await alerterPaiementSansSuite(paiement());
    expect(journal).toHaveBeenCalledTimes(1);
    // Une erreur y serait lue avec son message : JSON.stringify la rendrait
    // vide, et ce test passerait sans rien avoir lu.
    const trace = JSON.stringify(journal.mock.calls[0], (_cle, v: unknown) =>
      v instanceof Error ? { message: v.message, stack: v.stack } : v,
    );
    expect(trace).toContain("tr_sanscompte");
    expect(trace).toContain(
      "provisioning_failed:email_already_on_other_tenant",
    );
    expect(trace).toContain("sub_cree");
    expect(trace).toContain("echec:refus");
    expect(trace).not.toContain("direction@entreprise.example");
    expect(trace).not.toContain("Entreprise Exemple");
  });
});
