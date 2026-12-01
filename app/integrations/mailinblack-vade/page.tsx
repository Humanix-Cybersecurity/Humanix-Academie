// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique du pont anti-hameçonnage (Mailinblack, Vade, ou tout autre
// filtre de messagerie). Elle dit ce que fait connectors/mailinblack-vade et
// ce qui reste à la charge de l'organisation. lib/boucle-fermee/ponts.test.ts
// la relit : rien ici ne doit citer un menu ou un événement d'éditeur
// qu'aucune source ne montre.

import Link from "next/link";

export const metadata = {
  title: "Pont anti-hameçonnage Mailinblack / Vade - Humanix Académie",
  description:
    "Quand votre filtre de messagerie bloque un message malveillant, Humanix pousse à ses destinataires la formation correspondante. Pont en bêta, à brancher par un relais.",
};

const DEPOT =
  "https://github.com/Humanix-Cybersecurity/Humanix-Academie/tree/main/connectors/mailinblack-vade";

export default function AntiPhishingIntegrationPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · Filtre de messagerie · Bêta
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          Mailinblack & Vade ·{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            détection × formation
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Quand votre filtre de messagerie bloque un message malveillant,
          Humanix pousse à ses destinataires la formation qui correspond à la
          menace. Le pont fourni reçoit le signalement ; le lui faire parvenir
          reste à votre charge.
        </p>
      </header>

      <section
        aria-labelledby="logic-title"
        className="card mb-12 bg-gradient-to-br from-primary-50 to-cyan-50 dark:from-slate-800 dark:to-slate-700"
      >
        <h2
          id="logic-title"
          className="text-xl font-extrabold text-primary-500 mb-3"
        >
          Ce qui se passe
        </h2>
        <ol className="space-y-3 text-sm list-decimal list-inside">
          <li>
            Votre relais envoie au pont le signalement d'un message bloqué : qui
            l'a reçu, de qui, avec quel objet et quel verdict.
          </li>
          <li>
            Le pont le transmet à Humanix, avec la clé API de votre espace.
          </li>
          <li>
            Humanix choisit la saison d'après le verdict et l'objet, assigne son
            premier épisode aux destinataires qui ont un compte actif, et les
            prévient.
          </li>
        </ol>
      </section>

      <section
        aria-labelledby="charge-title"
        className="card mb-10 border-2 border-amber-300 dark:border-amber-700"
      >
        <h2
          id="charge-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Ce qui reste à votre charge
        </h2>
        <p className="text-sm mb-3">
          Ni Mailinblack ni Vade ne documentent publiquement de webhook sortant
          (centres d'aide, notes de version et guide d'administration lus le 1er
          décembre 2026). Vade for M365 documente une API de journaux à
          interroger ; Mailinblack annonce une API dont la documentation n'est
          pas publique.
        </p>
        <p className="text-sm">
          Il faut donc un <strong>relais</strong> entre votre filtre et le pont
          : une relève de cette API, une règle de SIEM ou de SOAR. Ce relais
          n'est pas fourni, et le pont n'a pas été essayé avec un compte
          Mailinblack ou Vade réel : c'est ce que veut dire « bêta » ici.
        </p>
      </section>

      <section aria-labelledby="setup-title" className="mb-10">
        <h2
          id="setup-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Mise en place
        </h2>
        <ol className="space-y-3 text-sm list-decimal list-inside">
          <li>
            Dans Humanix,{" "}
            <Link href="/admin/api-keys" className="font-bold underline">
              générez une clé API
            </Link>{" "}
            (offre Pro ou supérieure).
          </li>
          <li>
            Déployez{" "}
            <a href={DEPOT} className="font-bold underline">
              le pont
            </a>{" "}
            (Python, licence MIT) derrière un proxy HTTPS, et donnez-lui un
            jeton, <code>BRIDGE_TOKEN</code>, que seul votre relais connaît.
            Sans ce jeton, le pont ne relaie rien.
          </li>
          <li>
            Faites envoyer chaque signalement à{" "}
            <code>/webhook/&lt;source&gt;</code> : destinataires, expéditeur,
            objet, verdict. Le format est décrit dans le README du pont.
          </li>
          <li>
            Essayez d'abord avec <code>DRY_RUN=1</code> : Humanix répond ce
            qu'il ferait, sans rien assigner ni prévenir personne.
          </li>
        </ol>
      </section>

      <section aria-labelledby="why-title" className="mb-10">
        <h2
          id="why-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Ce qui circule
        </h2>
        <ul className="space-y-2 text-sm">
          <li>
            <strong>Vers Humanix</strong> : les adresses des destinataires,
            l'expéditeur, l'objet du message et le verdict. Ni le corps du
            message ni ses pièces jointes : le pont ne les reçoit pas.
          </li>
          <li>
            <strong>Aux destinataires</strong> : l'objet du message est cité,
            pour qu'il soit reconnu. L'expéditeur ne l'est jamais : il a pu être
            usurpé. Le message dit que ceci a circulé dans l'organisation,
            jamais qu'une personne a cliqué.
          </li>
          <li>
            <strong>En retour</strong> : un statut et des compteurs, jamais
            d'adresse.
          </li>
          <li>
            <strong>Sans excès</strong> : une personne ne reçoit pas deux fois
            la même saison en sept jours, ni plus de deux déclenchements sur la
            même période.
          </li>
        </ul>
      </section>

      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">
          Du message bloqué à la formation
        </h2>
        <p className="opacity-90 mb-5">
          La leçon arrive quand le message vient de passer, pas au trimestre
          suivant.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link
            href="/integrations"
            className="bg-white text-primary-500 font-bold px-6 py-3 rounded-2xl hover:scale-105 transition shadow-lg"
          >
            Tous les connecteurs
          </Link>
        </div>
      </section>
    </div>
  );
}
