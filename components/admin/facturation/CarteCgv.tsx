// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Carte « Conditions générales de vente » de /admin/billing.
//
// Elle dit ce que le produit sait du contrat avec CETTE organisation, et,
// pour une organisation abonnee en ligne, propose a son compte ADMIN
// d'accepter la version en vigueur. La regle est dans
// lib/legal/contrat-sous-traitance.ts ; l'action, qui la reapplique cote
// serveur, dans app/admin/billing/cgv-actions.ts. Ici on n'affiche que.
//
// La phrase de la case a cocher est un engagement contractuel : elle vient
// de phraseAcceptationCgv, jamais d'un texte recopie dans ce fichier.

import { accepterCgvEnVigueur } from "@/app/admin/billing/cgv-actions";
import { dateParis } from "@/lib/date-paris";
import {
  abonneeEnLigne,
  cgvEnVigueurAcceptees,
  phraseAcceptationCgv,
  preuveDuContrat,
  type TraceContrat,
} from "@/lib/legal/contrat-sous-traitance";
import { DOCUMENTS_LEGAUX } from "@/lib/legal/versions";

const RETOURS: Record<string, { alerte: boolean; texte: string }> = {
  acceptees: {
    alerte: false,
    texte:
      "CGV acceptées. La version et la date sont enregistrées, et l'acceptation figure au journal d'audit.",
  },
  deja: {
    alerte: false,
    texte: "Cette version des CGV était déjà acceptée : rien n'a été modifié.",
  },
  "a-cocher": {
    alerte: true,
    texte:
      "Rien n'a été enregistré : la case d'acceptation n'était pas cochée.",
  },
  "hors-ligne": {
    alerte: true,
    texte:
      "Rien n'a été enregistré : cette organisation n'a pas souscrit en ligne, son contrat se signe à part.",
  },
};

export default function CarteCgv({
  nomOrganisation,
  role,
  trace,
  retour,
}: {
  nomOrganisation: string;
  role: string | null | undefined;
  trace: TraceContrat & { paymentProvider: string | null };
  /** Valeur de ?cgv= apres l'action. Une valeur inconnue n'affiche rien. */
  retour?: string;
}) {
  const { version, date } = DOCUMENTS_LEGAUX.cgv;
  const preuve = preuveDuContrat(trace);
  const enLigne = abonneeEnLigne(trace);
  const acceptees = cgvEnVigueurAcceptees(trace);
  const message = retour ? RETOURS[retour] : undefined;

  return (
    <section
      id="cgv"
      aria-labelledby="cgv-title"
      className="scroll-mt-8 rounded-2xl border border-gray-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-900"
    >
      <h2
        id="cgv-title"
        className="font-display text-xl font-extrabold text-primary-500 dark:text-accent-300"
      >
        Conditions générales de vente
      </h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
        Les{" "}
        <a href="/cgv" target="_blank" rel="noreferrer" className="underline">
          CGV
        </a>{" "}
        en vigueur sont en version {version} du {date}. Le contrat de
        sous-traitance (article 28 du RGPD) en fait partie.
      </p>

      {message && (
        <p
          role={message.alerte ? "alert" : "status"}
          className={
            message.alerte
              ? "mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-200"
              : "mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900/40 dark:bg-emerald-900/15 dark:text-emerald-200"
          }
        >
          {message.texte}
        </p>
      )}

      <div className="mt-4 space-y-2 text-sm text-gray-700 dark:text-gray-200">
        {preuve?.par === "signature" && (
          <p>
            Contrat de sous-traitance signé le {dateParis(preuve.le)}
            {preuve.reference ? ` (référence : ${preuve.reference})` : ""}. Date
            enregistrée par Humanix.
          </p>
        )}
        {acceptees && trace.cgvAcceptedAt && (
          <p>
            CGV acceptées en ligne le {dateParis(trace.cgvAcceptedAt)}, en
            version {trace.cgvVersion}.
          </p>
        )}

        {enLigne && !acceptees && (
          <>
            <p>
              Aucune acceptation de cette version n&apos;est enregistrée pour{" "}
              {nomOrganisation}.
              {trace.cgvAcceptedAt && trace.cgvVersion
                ? ` Version acceptée auparavant : ${trace.cgvVersion}, le ${dateParis(trace.cgvAcceptedAt)}.`
                : ""}
            </p>
            {!preuve && (
              <p className="text-gray-600 dark:text-gray-300">
                Tant que ce n&apos;est pas fait, l&apos;export de conformité dit
                « non évalué » pour les contrôles qui reposent sur ce contrat.
              </p>
            )}
          </>
        )}

        {!enLigne && !preuve && (
          <>
            <p>
              Cette organisation n&apos;a pas souscrit en ligne : son contrat de
              sous-traitance se signe à part, et Humanix en enregistre la date.
            </p>
            <p>
              Aucune signature n&apos;est enregistrée à ce jour. Pour la faire
              enregistrer :{" "}
              <a
                href="mailto:contact@humanix-cybersecurity.fr"
                className="underline"
              >
                contact@humanix-cybersecurity.fr
              </a>
              .
            </p>
          </>
        )}
      </div>

      {enLigne &&
        !acceptees &&
        (role === "ADMIN" ? (
          <form action={accepterCgvEnVigueur} className="mt-5 space-y-3">
            <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-200">
              <input type="checkbox" name="accepte" required className="mt-1" />
              <span>{phraseAcceptationCgv(nomOrganisation)}</span>
            </label>
            <button type="submit" className="btn-primary text-sm">
              Accepter les CGV
            </button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-gray-600 dark:text-gray-300">
            Seul un compte ADMIN de l&apos;organisation peut accepter les CGV.
          </p>
        ))}
    </section>
  );
}
