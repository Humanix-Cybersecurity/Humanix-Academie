// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique du connecteur HarfangLab. Elle dit ce que fait
// connectors/harfanglab et ce qui reste à la charge de l'organisation.
// lib/boucle-fermee/ponts.test.ts la relit : le sens « preuves vers
// HarfangLab » a été retiré, il ne doit pas y revenir sans le code.

import Link from "next/link";

export const metadata = {
  title: "Connecteur HarfangLab - Humanix Académie",
  description:
    "Les alertes de HarfangLab EDR deviennent une formation Humanix pour les personnes concernées. Connecteur en bêta, avec une table de correspondance à fournir.",
};

const DEPOT =
  "https://github.com/Humanix-Cybersecurity/Humanix-Academie/tree/main/connectors/harfanglab";

export default function HarfangLabIntegrationPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · EDR · Bêta
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          HarfangLab ·{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            de l'alerte à la formation
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Quand HarfangLab EDR lève une alerte sur un poste, Humanix pousse une
          formation à la personne qui l'utilisait. Le connecteur lit les alertes
          ; relier un compte Windows à une adresse reste à votre charge.
        </p>
      </header>

      <section aria-labelledby="loop-title" className="mb-10">
        <h2
          id="loop-title"
          className="text-2xl font-extrabold text-primary-500 mb-4"
        >
          L'idée : une boucle entre détection et formation
        </h2>

        <svg
          viewBox="0 0 700 320"
          className="w-full max-w-3xl mx-auto"
          role="img"
          aria-label="Schéma de l'idée : HarfangLab détecte, le connecteur signale la personne à Humanix, la personne se forme, et l'on espère moins de risques, donc moins d'alertes."
        >
          <defs>
            <linearGradient id="gh-fr" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#0B3D91" />
              <stop offset="100%" stopColor="#00A3A1" />
            </linearGradient>
            <marker
              id="arrowH"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#00A3A1" />
            </marker>
          </defs>

          <circle cx="170" cy="80" r="55" fill="url(#gh-fr)" />
          <text
            x="170"
            y="78"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            HarfangLab
          </text>
          <text
            x="170"
            y="95"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            détecte
          </text>

          <circle cx="530" cy="80" r="55" fill="url(#gh-fr)" />
          <text
            x="530"
            y="78"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            Humanix
          </text>
          <text
            x="530"
            y="95"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            forme
          </text>

          <circle cx="170" cy="240" r="55" fill="url(#gh-fr)" />
          <text
            x="170"
            y="238"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            Risque
          </text>
          <text
            x="170"
            y="255"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            diminue
          </text>

          <circle cx="530" cy="240" r="55" fill="url(#gh-fr)" />
          <text
            x="530"
            y="238"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            La personne
          </text>
          <text
            x="530"
            y="255"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            apprend
          </text>

          <line
            x1="225"
            y1="80"
            x2="475"
            y2="80"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowH)"
          />
          <line
            x1="530"
            y1="135"
            x2="530"
            y2="185"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowH)"
          />
          <line
            x1="475"
            y1="240"
            x2="225"
            y2="240"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowH)"
          />
          <line
            x1="170"
            y1="185"
            x2="170"
            y2="135"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowH)"
          />

          <text
            x="350"
            y="68"
            textAnchor="middle"
            fontSize="11"
            fill="#555"
            fontWeight="700"
          >
            alertes EDR
          </text>
          <text
            x="556"
            y="165"
            textAnchor="middle"
            fontSize="11"
            fill="#555"
            fontWeight="700"
          >
            formation
          </text>
          <text
            x="350"
            y="228"
            textAnchor="middle"
            fontSize="11"
            fill="#555"
            fontWeight="700"
          >
            moins de risques
          </text>
          <text
            x="148"
            y="165"
            textAnchor="middle"
            fontSize="11"
            fill="#555"
            fontWeight="700"
          >
            moins de bruit
          </text>
        </svg>
      </section>

      <section aria-labelledby="setup-title" className="mb-10">
        <h2
          id="setup-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Ce que fait le connecteur
        </h2>
        <article className="card">
          <pre className="text-xs bg-slate-900 dark:bg-black text-slate-100 p-3 rounded-lg overflow-x-auto">
            <code>python humanix_harfanglab_connector.py pull --hours 4</code>
          </pre>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-3">
            Il lit les alertes des quatre dernières heures, garde celles de
            niveau <code>high</code> ou <code>critical</code> qui ne sont pas
            classées faux positif, et signale à Humanix les personnes
            concernées. Une alerte de type <code>ransom</code> donne la
            formation sur les rançongiciels ; les autres, celle sur les
            logiciels malveillants. Une alerte ne dit pas toujours la technique
            en cause : la formation est celle de la famille de menace.
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">
            Seules partent vers Humanix les adresses des personnes : ni nom de
            poste, ni règle, ni ligne de commande. Le{" "}
            <a href={DEPOT} className="font-bold underline">
              code du connecteur
            </a>{" "}
            est sous licence MIT.
          </p>
        </article>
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
        <ul className="space-y-3 text-sm">
          <li>
            <strong>Une table de correspondance.</strong> Une alerte désigne un
            compte de session Windows, par exemple{" "}
            <code>{"EXEMPLE\\jdupont"}</code>, jamais une adresse ; Humanix
            reconnaît ses comptes par leur adresse. Vous fournissez un fichier «
            compte ; adresse ». Un compte absent de la table est compté et
            ignoré.
          </li>
          <li>
            <strong>Un essai sur votre Manager.</strong> L'appel suit le code de
            l'intégration que HarfangLab publie pour Cortex XSOAR, mais ce
            connecteur n'a pas été essayé contre un Manager réel : c'est ce que
            veut dire « bêta » ici. Commencez par <code>--dry-run</code>, qui
            lit les alertes sans appeler Humanix.
          </li>
          <li>
            <strong>Un seul sens.</strong> L'envoi des preuves de conformité
            vers HarfangLab a été retiré : rien de public ne montre que le
            Manager reçoit des événements externes.
          </li>
        </ul>
      </section>

      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">
          Une alerte EDR devient une formation
        </h2>
        <p className="opacity-90 mb-5">
          Pour la personne concernée, sur la famille de menace en cause.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link
            href="/integrations/webhooks"
            className="bg-white text-primary-500 font-bold px-6 py-3 rounded-2xl hover:scale-105 transition shadow-lg"
          >
            Doc webhooks
          </Link>
          <Link
            href="/integrations"
            className="bg-white/10 hover:bg-white/20 text-white font-bold px-6 py-3 rounded-2xl transition border-2 border-white/30"
          >
            Tous les connecteurs
          </Link>
        </div>
      </section>
    </div>
  );
}
