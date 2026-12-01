// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique Sekoia.io. A11y RGAA AA + UI/UX différenciante.

import Link from "next/link";
import CopyableSnippet from "@/components/CopyableSnippet";

export const metadata = {
  title: "Connecteur Sekoia.io - Humanix Académie",
  description:
    "Poussez les preuves de conformité Humanix vers Sekoia.io (SIEM/XDR souverain 🇫🇷) au format CEF. Connecteur Python MIT.",
};

const CRON = `0 6 * * * cd /opt/humanix-sekoia && set -a && . ./.env && set +a \\
  && python humanix_sekoia_connector.py --framework NIS2 \\
  >> /var/log/humanix-sekoia.log 2>&1`;

export default function SekoiaIntegrationPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · SIEM/XDR souverain 🇫🇷
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          Sekoia.io ·{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            stack 100 % souveraine
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Une fois par jour, le connecteur envoie à votre intake Sekoia l'état
          de chaque contrôle du référentiel choisi : son statut et sa mesure
          pour tout votre espace. De quoi suivre la sensibilisation dans l'outil
          où vous suivez déjà le reste.
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-3xl mx-auto mt-3">
          Connecteur écrit d'après la documentation publique de l'API
          d'ingestion de Sekoia. Il n'a été essayé contre aucun intake réel :
          faites un premier envoi sur un intake de test.
        </p>
      </header>

      <section
        aria-labelledby="setup-title"
        className="card mb-10 bg-gradient-to-br from-primary-50 to-cyan-50 dark:from-slate-800 dark:to-slate-700"
      >
        <h2
          id="setup-title"
          className="text-xl font-extrabold text-primary-500 mb-3"
        >
          Mise en place
        </h2>
        <ol className="space-y-3 text-sm list-decimal list-inside">
          <li>
            Sekoia → <strong>Configure → Intakes → + Intake</strong>, format{" "}
            <strong>CEF</strong>. Sur la carte de l'intake, « ... » puis{" "}
            <strong>Copy intake key</strong> (ce n'est pas l'UUID de l'intake).
            Hors de la région FRA1, renseignez aussi l'adresse de votre région
            dans <code>SEKOIA_INTAKE_URL</code>.
          </li>
          <li>
            Humanix →{" "}
            <Link href="/admin/api-keys" className="font-bold underline">
              générer une clé API
            </Link>{" "}
            (Pro+).
          </li>
          <li>Cron quotidien :</li>
        </ol>
        <div className="mt-4">
          <CopyableSnippet code={CRON} label="cron Sekoia" />
        </div>
      </section>

      <section aria-labelledby="usecases-title" className="mb-10">
        <h2
          id="usecases-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Ce que vous recevez, et ce que vous en faites
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <article className="card">
            <h3 className="font-bold text-primary-500 mb-2">
              Un instantané par jour
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Une ligne CEF par contrôle : référentiel, statut (conforme,
              partiel, non conforme) et mesure de 0 à 100. L'export est limité à
              dix appels par heure : ce n'est pas un flux en direct.
            </p>
          </article>
          <article className="card">
            <h3 className="font-bold text-primary-500 mb-2">
              Des mesures agrégées, pas des personnes
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Aucune donnée par personne ne part vers Sekoia, et aucun événement
              de signalement : une corrélation avec les alertes d'un compte
              précis n'est pas possible avec ces données.
            </p>
          </article>
          <article className="card">
            <h3 className="font-bold text-primary-500 mb-2">
              Un historique pour l'audit
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Les instantanés quotidiens s'accumulent dans votre intake : vous
              pouvez montrer l'évolution d'un contrôle NIS2 ou ANSSI dans le
              temps.
            </p>
          </article>
          <article className="card">
            <h3 className="font-bold text-primary-500 mb-2">
              Vos règles, à écrire
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Le connecteur ne livre ni tableau de bord ni règle d'alerte. Ce
              que le format CEF générique de Sekoia garde de nos champs n'a pas
              été vérifié : regardez un premier événement avant d'écrire une
              règle.
            </p>
          </article>
        </div>
      </section>

      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">
          SIEM souverain × sensibilisation souveraine 🇫🇷
        </h2>
        <p className="opacity-90 mb-5">
          Le connecteur est un script Python sous licence MIT, que vous lancez
          chez vous : les mesures vont de Humanix à votre intake, sans
          intermédiaire.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link
            href="/admin/api-keys"
            className="bg-white text-primary-500 font-bold px-6 py-3 rounded-2xl hover:scale-105 transition shadow-lg"
          >
            Générer ma clé API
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
