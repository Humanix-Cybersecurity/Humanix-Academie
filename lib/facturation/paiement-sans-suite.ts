// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Alerte de la plateforme : un premier paiement est encaissé, et
// l'application n'a pas pu l'appliquer. Ni espace ouvert, ni espace mis à
// jour.
//
// La suite est un geste humain : rembourser depuis Mollie, ou appliquer
// l'achat à la main. Elle ne peut pas attendre que quelqu'un lise le journal
// des paiements. Sans cette alerte, l'événement était rangé en erreur et
// personne n'était prévenu.
//
// NE LÈVE JAMAIS, ET NE RETIENT PAS SON APPELANT. Appelée depuis le webhook
// de paiement : un courrier qui ne part pas ne doit ni faire échouer le
// traitement, ni le faire rejouer. Un service d'envoi qui ne répond pas
// n'est pas attendu au-delà de DELAI_ENVOI_MS.
//
// Le courrier est en texte seul : il cite ce qu'une personne inconnue a saisi
// dans un formulaire public (nom d'organisation, adresse).

import { isEmailConfigured, sendEmail } from "@/lib/email";

/**
 * Ce qu'a donné la demande d'arrêt chez Mollie : arrêté, ou non arrêté parce
 * que Mollie a refusé.
 *
 * `espaceNonVerifie` : la base n'a pas répondu quand le webhook a cherché si
 * un espace portait déjà l'abonnement. Il l'arrête quand même, sans savoir.
 */
export type TentativeArret =
  | { id: string; arrete: true; espaceNonVerifie?: true }
  | { id: string; arrete: false; erreur: string; espaceNonVerifie?: true };

/**
 * Ce que le webhook a fait de l'abonnement créé pour ce paiement : arrêté,
 * non arrêté parce que Mollie a refusé, ou laissé en place parce qu'un
 * espace le porte (l'erreur est tombée après l'écriture).
 */
export type SortAbonnement =
  TentativeArret | { id: string; arrete: false; espace: string };

export type PaiementSansSuite = {
  paiementId: string;
  /** Client Mollie du paiement : c'est sous lui que tout se retrouve. */
  clientMollie?: string | null;
  /** Clé de l'événement dans le journal des paiements (BillingEvent). */
  evenement: string;
  /** Montant encaissé, tel que Mollie le donne. */
  montant: { value: string; currency: string };
  plan: string;
  cycle: string;
  sieges: string;
  /** Achat sans compte : ce que la personne a saisi. */
  organisation?: string;
  adresse?: string;
  /** Changement d'offre d'un espace existant : son identifiant. */
  espaceId?: string;
  /**
   * Achat sans compte : l'espace que la base rattachait déjà à ce client
   * Mollie à l'arrivée de la notification, s'il y en avait un (paiement
   * rejoué, espace resté sans compte d'administration).
   */
  espaceDuClient?: string | null;
  /** Motif, tel que le journal des paiements le range. */
  motif: string;
  /** Absent : ce traitement n'a reçu aucun abonnement de Mollie. */
  abonnement?: SortAbonnement | null;
  /**
   * Ce que la facturation a fait de ce paiement, si elle a été lancée : le
   * numéro de la facture émise, ou « differee:motif », « erreur:motif ».
   */
  facturation?: string | null;
};

/**
 * Ce qu'il est advenu de l'alerte. « sans_reponse » : le service d'envoi
 * n'avait pas répondu au bout du délai, le courrier a pu partir quand même.
 */
export type SortAlerte =
  "envoyee" | "courrier_non_configure" | "sans_reponse" | `echec:${string}`;

/**
 * Délai laissé au service d'envoi. Le webhook attend l'alerte avant de ranger
 * l'événement qui empêche de rejouer le paiement : un envoi qui traîne ne
 * doit pas retenir cette écriture.
 */
export const DELAI_ENVOI_MS = 5_000;

/**
 * Adresse qui reçoit les alertes de la plateforme. Une variable posée mais
 * vide, comme dans .env.example, vaut absente.
 */
export function adresseDesAlertes(): string {
  return (
    process.env.FOUNDER_NOTIFICATION_EMAIL?.trim() ||
    "contact@humanix-cybersecurity.fr"
  );
}

const MOTIFS_EN_CLAIR: Record<string, string> = {
  "provisioning_failed:email_already_on_other_tenant":
    "l'adresse a déjà un compte dans un autre espace",
  "provisioning_failed:community_slug_collision":
    "le nom d'organisation ne donne aucune adresse d'espace libre",
  "provisioning_failed:invalid_email": "l'adresse n'a pas une forme admise",
  "provisioning_failed:invalid_plan": "cette offre n'ouvre pas d'espace payant",
  "provisioning_failed:invalid_state":
    "un espace existe déjà pour ce client Mollie, sans compte d'administration",
  // Une erreur rendue ne dit pas si l'écriture a eu lieu : le courrier ne
  // l'affirme pas (un espace peut porter l'abonnement malgré elle).
  "provisioning_failed:db_error":
    "la base a rendu une erreur à l'ouverture de l'espace",
  customer_email_unresolved: "Mollie n'a rendu aucune adresse pour ce client",
  metadata_invalide_ou_customer_manquant:
    "le paiement ne porte pas d'offre valide, ou pas de client Mollie",
};

const CREATION_ABONNEMENT_ECHOUEE = "subscription_create_failed:";

/**
 * Lit une table par sa clé propre. Un motif est un texte d'erreur quelconque :
 * il ne doit pas tomber sur une propriété héritée (« constructor »).
 */
function lire(table: Record<string, string>, cle: string): string | null {
  return Object.hasOwn(table, cle) ? table[cle] : null;
}

function motifEnClair(motif: string): string | null {
  if (motif.startsWith(CREATION_ABONNEMENT_ECHOUEE)) {
    return "la création de l'abonnement a échoué";
  }
  return lire(MOTIFS_EN_CLAIR, motif);
}

// La console de la plateforme ouvre un espace par les règles du webhook : ce
// qu'il a refusé, elle le refuse aussi. Le courrier dit quoi changer pour que
// le geste aboutisse.
const A_CHANGER_DANS_LA_CONSOLE: Record<string, string> = {
  "provisioning_failed:email_already_on_other_tenant":
    "avec une autre adresse (la console refuse celle-ci pour le même motif)",
  "provisioning_failed:invalid_email":
    "avec une autre adresse (la console refuse celle-ci pour le même motif)",
  "provisioning_failed:community_slug_collision":
    "sous un autre nom (la console refuse celui-ci pour le même motif)",
  "provisioning_failed:invalid_plan":
    "sous une autre offre (la console refuse celle-ci pour le même motif)",
};

/**
 * Le geste qui reste possible à la place d'un remboursement, et ce qu'il
 * laisse à faire. La console sait ouvrir un espace, pas changer l'offre d'un
 * espace existant, et elle ne facture que les paiements que le journal range
 * sans erreur sous un espace : le courrier n'annonce que ce qui existe.
 */
function gesteALaMain(p: PaiementSansSuite): {
  quoi: string;
  suite: string | null;
} {
  if (p.espaceId) {
    // L'espace a pu être supprimé entre l'achat et l'encaissement, et il a
    // pu acheter alors qu'il portait déjà un abonnement, que ce traitement
    // ne touche pas : le courrier ne suppose ni l'un ni l'autre.
    return {
      quoi: "appliquer l'offre à cet espace, s'il existe toujours",
      suite:
        "Aucun écran de la console ne change l'offre d'un espace : ce geste se fait en base. Il ne crée aucun abonnement Mollie : les échéances suivantes restent à organiser. Si l'espace portait déjà un abonnement, celui-ci continue de prélever le montant de l'ancienne offre.",
    };
  }
  // Un espace existe déjà pour ce client Mollie : en ouvrir un second ne
  // réparerait rien, quel que soit le motif.
  if (p.espaceDuClient || p.motif === "provisioning_failed:invalid_state") {
    return {
      quoi: "vérifier à la main l'espace qui existe déjà pour ce client Mollie",
      suite: null,
    };
  }
  const ouvrir = "ouvrir l'espace à la main depuis la console de la plateforme";
  const aChanger = lire(A_CHANGER_DANS_LA_CONSOLE, p.motif);
  return {
    quoi: aChanger ? `${ouvrir}, ${aChanger}` : ouvrir,
    suite:
      "Un espace ouvert à la main n'est relié ni à un abonnement Mollie, ni à ce paiement : la console ne proposera pas ce paiement à la facturation, et les coordonnées de facturation saisies à l'achat sont à ressaisir.",
  };
}

/**
 * Achat sans compte : ce qu'une erreur tombée juste après l'ouverture de
 * l'espace a coupé. Le webhook rend l'erreur avant la reprise des
 * coordonnées et avant le lien de bienvenue.
 */
const SUITE_MANQUEE =
  "son lien de bienvenue n'est pas parti (la personne peut en demander un depuis la page de connexion), et les coordonnées de facturation saisies à l'achat n'ont pas été reprises.";

/**
 * La facturation a été lancée sans rendre de facture : différée faute de
 * coordonnées, ou terminée en erreur (on ne sait alors pas ce qu'elle a
 * écrit). Les écrans de facturation écartent un paiement rangé en erreur
 * (lib/facturation/rattrapage.ts) : celui-là n'y sera jamais proposé.
 */
function sansFactureRendue(facturation: string | null | undefined): boolean {
  return facturation ? /^(differee|erreur):/.test(facturation) : false;
}

/**
 * Ramène une saisie à une seule ligne, bornée. Les blancs, les caractères de
 * contrôle et les caractères invisibles de mise en forme (sens d'écriture
 * compris) deviennent une espace : une saisie ne coupe pas une ligne et n'en
 * maquille pas une. La coupe se fait entre deux caractères entiers.
 */
function uneLigne(texte: string, max: number): string {
  const propre = texte.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim();
  return Array.from(propre).slice(0, max).join("");
}

/** Objet et corps du courrier. Exportée pour être relue par les tests. */
export function composerAlerte(p: PaiementSansSuite): {
  subject: string;
  text: string;
} {
  const qui = p.organisation
    ? uneLigne(p.organisation, 80)
    : p.espaceId
      ? `espace ${uneLigne(p.espaceId, 40)}`
      : "client inconnu";
  // Un espace porte déjà l'abonnement : l'erreur est tombée après
  // l'écriture. Rien n'est à arrêter ni à rembourser, tout est à vérifier.
  const laisse = p.abonnement && "espace" in p.abonnement ? p.abonnement : null;
  // La base n'a pas dit si un espace porte l'abonnement : le courrier ne
  // peut affirmer ni que rien n'a été appliqué, ni qu'il faut l'arrêter.
  const nonVerifie = Boolean(
    p.abonnement &&
    "espaceNonVerifie" in p.abonnement &&
    p.abonnement.espaceNonVerifie,
  );
  const nonArrete = p.abonnement ? !p.abonnement.arrete && !laisse : false;
  const subject = `[Humanix] Paiement encaissé, ${
    laisse || nonVerifie ? "à vérifier" : "non appliqué"
  }${
    nonArrete
      ? nonVerifie
        ? ", abonnement non arrêté"
        : ", abonnement à arrêter"
      : ""
  } - ${qui}`;

  const cycle =
    p.cycle === "annual"
      ? "annuel"
      : p.cycle === "monthly"
        ? "mensuel"
        : uneLigne(p.cycle, 20);
  const clair = motifEnClair(p.motif);

  const lignes = [
    laisse
      ? "Un premier paiement est encaissé. Son application s'est terminée en erreur, alors qu'un espace porte déjà l'abonnement."
      : nonVerifie
        ? "Un premier paiement est encaissé. Son application s'est terminée en erreur, et l'application n'a pas pu vérifier ce qui en a été écrit."
        : "Un premier paiement est encaissé, et l'application n'a pas pu l'appliquer.",
    "",
    `Paiement Mollie : ${p.paiementId}`,
  ];
  if (p.clientMollie) {
    lignes.push(`Client Mollie : ${uneLigne(p.clientMollie, 40)}`);
  }
  lignes.push(
    `Montant encaissé : ${p.montant.value} ${p.montant.currency}`,
    `Offre : ${uneLigne(p.plan, 20) || "inconnue"}, ${cycle}, ${uneLigne(p.sieges, 10) || "?"} siège(s)`,
  );
  if (p.organisation) {
    lignes.push(`Organisation saisie : ${uneLigne(p.organisation, 120)}`);
  }
  if (p.adresse) lignes.push(`Adresse saisie : ${uneLigne(p.adresse, 254)}`);
  if (p.espaceId) lignes.push(`Espace : ${uneLigne(p.espaceId, 40)}`);
  if (p.espaceDuClient && !p.espaceId) {
    lignes.push(
      `Espace qui existe déjà pour ce client Mollie : ${uneLigne(p.espaceDuClient, 40)}`,
    );
  }
  if (p.facturation) {
    lignes.push(`Facturation : ${uneLigne(p.facturation, 120)}`);
  }
  lignes.push(
    `Motif : ${uneLigne(p.motif, 300)}${clair ? ` (${clair})` : ""}`,
    "",
  );

  if (!p.abonnement) {
    // Un appel qui échoue ne dit pas ce que Mollie a fait de la demande :
    // l'abonnement a pu être créé sans que sa réponse nous parvienne. « Après
    // ce paiement » : le client Mollie d'un espace peut porter un abonnement
    // plus ancien, qui n'est pas en cause.
    lignes.push(
      p.motif.startsWith(CREATION_ABONNEMENT_ECHOUEE)
        ? "Abonnement : sa création a échoué, aucun identifiant n'a été reçu. À vérifier dans Mollie : qu'aucun abonnement n'a été créé pour ce client après ce paiement."
        : "Abonnement : ce traitement n'en a créé aucun.",
    );
  } else if (p.abonnement.arrete) {
    // « Il » : cet abonnement-là. L'espace ou le client Mollie peut en
    // porter un autre, que ce traitement n'a pas créé et n'arrête pas.
    lignes.push(
      `Abonnement : ${p.abonnement.id}, arrêté : il ne prélèvera aucune échéance.`,
    );
  } else if ("espace" in p.abonnement) {
    lignes.push(
      `Abonnement : ${p.abonnement.id}, laissé en place : l'espace ${uneLigne(p.abonnement.espace, 40)} le porte.`,
    );
  } else {
    lignes.push(
      `ABONNEMENT NON ARRÊTÉ : ${p.abonnement.id} (${uneLigne(p.abonnement.erreur, 200)}).`,
      // L'appel d'arrêt a échoué : Mollie a pu l'exécuter quand même, d'où
      // « s'il est encore actif ». Sans savoir si un espace le porte,
      // l'arrêter n'est pas encore le bon geste : la ligne « Attention » dit
      // dans quel ordre agir.
      nonVerifie
        ? "S'il est encore actif dans Mollie, il prélèvera la prochaine échéance."
        : "S'il est encore actif dans Mollie, il prélèvera la prochaine échéance : l'y arrêter.",
    );
  }
  if (nonVerifie && p.abonnement) {
    lignes.push(
      `Attention : la base n'a pas répondu quand l'application a cherché si un espace portait déjà cet abonnement. Avant tout autre geste, chercher en base un espace dont paymentSubscriptionId vaut cet abonnement. ${
        p.abonnement.arrete
          ? "S'il en existe un, le paiement a été appliqué malgré l'erreur, et cet espace porte un abonnement arrêté : les échéances suivantes restent à organiser."
          : "S'il en existe un, le paiement a été appliqué malgré l'erreur : laisser l'abonnement en place. Sinon, l'arrêter dans Mollie."
      }`,
    );
    // Achat sans compte, sans espace connu pour ce client Mollie : un espace
    // qui porterait l'abonnement vient d'être ouvert par cet achat.
    if (!p.espaceId && !p.espaceDuClient) {
      lignes.push(
        `S'il en existe un, il a été ouvert sans la suite de l'achat : ${SUITE_MANQUEE}`,
      );
    }
  }

  lignes.push("");
  if (laisse) {
    lignes.push(
      "Rien n'a été arrêté ni remboursé. À vérifier à la main : cet espace et son offre.",
    );
    if (!p.espaceId) {
      lignes.push(
        `L'espace a été ouvert sans la suite de l'achat : ${SUITE_MANQUEE}`,
      );
    }
  } else {
    const geste = gesteALaMain(p);
    // Sans vérification, la décision ne vaut que si aucun espace ne porte
    // l'abonnement : sinon le paiement est appliqué, rien n'est à rembourser.
    lignes.push(
      `Le premier paiement reste encaissé. ${
        nonVerifie
          ? "Si aucun espace ne porte cet abonnement, reste à décider"
          : "Reste à décider"
      } : le rembourser depuis Mollie, ou ${geste.quoi}.`,
    );
    if (geste.suite) lignes.push(geste.suite);
    if (p.facturation && !sansFactureRendue(p.facturation)) {
      // La facture décrit l'offre que l'espace portait en base quand elle a
      // été émise (lib/facturation/au-paiement.ts), pas l'offre payée.
      lignes.push(
        "Une facture est émise pour ce paiement (ligne « Facturation »). Son libellé reprend l'offre que l'espace avait en base à l'émission, pas forcément l'offre payée : la relire. Un remboursement appelle un avoir.",
      );
    }
  }
  if (sansFactureRendue(p.facturation)) {
    lignes.push(
      "Aucune facture n'a été rendue pour ce paiement (ligne « Facturation »), et aucun écran ne proposera de l'émettre : la facturation écarte un paiement rangé en erreur.",
    );
  }
  // Le courrier part avant l'écriture de l'événement : il ne peut pas
  // promettre qu'elle a réussi. Aucun écran ne montre ces événements.
  lignes.push(
    `Trace : événement ${p.evenement} de la table BillingEvent (le journal des paiements), rangé en erreur. Il est écrit après l'envoi de ce courrier : s'il manque, la base ne répondait pas non plus. Aucun écran ne l'affiche.`,
  );

  return { subject, text: lignes.join("\n") };
}

/**
 * Attend l'envoi, pas au-delà du délai. Passé le délai, l'envoi continue sans
 * nous et son sort reste inconnu. `Promise.race` reste abonnée à l'envoi : un
 * rejet tardif ne reste pas sans gestionnaire.
 */
async function dansLeDelai(envoi: Promise<SortAlerte>): Promise<SortAlerte> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const delai = new Promise<SortAlerte>((resolve) => {
    minuteur = setTimeout(() => resolve("sans_reponse"), DELAI_ENVOI_MS);
  });
  try {
    return await Promise.race([envoi, delai]);
  } finally {
    clearTimeout(minuteur);
  }
}

/**
 * Prévient la plateforme. Rend ce qu'il est advenu de l'alerte, pour que le
 * journal des paiements le garde.
 */
export async function alerterPaiementSansSuite(
  p: PaiementSansSuite,
): Promise<SortAlerte> {
  let sort: SortAlerte;
  try {
    if (!isEmailConfigured()) {
      sort = "courrier_non_configure";
    } else {
      sort = await dansLeDelai(
        sendEmail({
          to: adresseDesAlertes(),
          ...composerAlerte(p),
        }).then((r): SortAlerte => (r.ok ? "envoyee" : `echec:${r.reason}`)),
      );
    }
  } catch (e) {
    sort = `echec:${e instanceof Error ? e.message : String(e)}`;
  }
  // Trace serveur dans tous les cas, sans ce que la personne a saisi : les
  // journaux sortent de l'application.
  console.error(
    "[paiement-sans-suite] premier paiement encaisse, non applique",
    {
      paiement: p.paiementId,
      motif: p.motif,
      abonnement: p.abonnement ?? null,
      alerte: sort,
    },
  );
  return sort;
}
