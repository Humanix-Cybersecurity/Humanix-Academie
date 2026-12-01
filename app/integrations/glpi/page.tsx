// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique GLPI. A11y RGAA AA + UI/UX différenciante.

import Link from "next/link";

export const metadata = {
  title: "Connecteur GLPI - Humanix Académie",
  description:
    "Un message suspect signalé dans Humanix ouvre un ticket GLPI d'urgence haute. Pont open source (MIT) à déployer chez vous.",
};

export default function GlpiIntegrationPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · ITSM souverain 🇫🇷
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          GLPI ·{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            tickets cyber automatiques
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Quand une personne signale un message suspect depuis Humanix (Outlook
          ou interne), un ticket GLPI est créé, en urgence haute, dans l'entité
          et la catégorie que vous indiquez. Vos règles GLPI l'aiguillent
          ensuite vers la bonne équipe.
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-3xl mx-auto mt-3">
          Pont écrit d'après la documentation de l'API de GLPI et son code
          source. Il n'a été essayé contre aucune instance GLPI réelle : faites
          un premier essai sur une instance de test.
        </p>
      </header>

      {/* Schema flow */}
      <section
        aria-labelledby="flow-title"
        className="card mb-12 bg-gradient-to-br from-primary-50 to-cyan-50 dark:from-slate-800 dark:to-slate-700"
      >
        <h2
          id="flow-title"
          className="text-xl font-extrabold text-primary-500 text-center mb-4"
        >
          Le flux complet
        </h2>

        <svg
          viewBox="0 0 800 200"
          className="w-full max-w-4xl mx-auto"
          role="img"
          aria-label="Flux : une personne signale un message suspect dans Humanix, le webhook signé HMAC est envoyé au pont Python, qui appelle l'API de GLPI et crée un ticket d'urgence haute."
        >
          <defs>
            <linearGradient id="g-orange" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#F97316" />
              <stop offset="100%" stopColor="#FACC15" />
            </linearGradient>
            <marker
              id="arrowFR"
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
          <rect x="10" y="70" width="160" height="60" rx="14" fill="#0B3D91" />
          <text
            x="90"
            y="98"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            User
          </text>
          <text
            x="90"
            y="118"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            signale phishing
          </text>

          <rect x="220" y="70" width="160" height="60" rx="14" fill="#00A3A1" />
          <text
            x="300"
            y="98"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            Humanix
          </text>
          <text
            x="300"
            y="118"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            webhook HMAC
          </text>

          <rect x="430" y="70" width="160" height="60" rx="14" fill="#7C3AED" />
          <text
            x="510"
            y="98"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            Bridge Python
          </text>
          <text
            x="510"
            y="118"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            vérifie + transforme
          </text>

          <rect
            x="640"
            y="70"
            width="150"
            height="60"
            rx="14"
            fill="url(#g-orange)"
          />
          <text
            x="715"
            y="98"
            textAnchor="middle"
            fontSize="13"
            fontWeight="800"
            fill="white"
          >
            GLPI
          </text>
          <text
            x="715"
            y="118"
            textAnchor="middle"
            fontSize="11"
            fill="white"
            opacity="0.85"
          >
            ticket, urgence haute
          </text>

          <line
            x1="175"
            y1="100"
            x2="215"
            y2="100"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowFR)"
          />
          <line
            x1="385"
            y1="100"
            x2="425"
            y2="100"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowFR)"
          />
          <line
            x1="595"
            y1="100"
            x2="635"
            y2="100"
            stroke="#00A3A1"
            strokeWidth="2.5"
            markerEnd="url(#arrowFR)"
          />

          <text x="400" y="180" textAnchor="middle" fontSize="11" fill="#555">
            Bridge Python (MIT) à déployer chez vous · vérifie HMAC-SHA256 ·
            stateless · sans persistance
          </text>
        </svg>
      </section>

      {/* Mapping events */}
      <section aria-labelledby="mapping-title" className="mb-10">
        <h2
          id="mapping-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Events Humanix → tickets GLPI
        </h2>
        <div className="overflow-x-auto card p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Mapping des events webhook Humanix vers les tickets GLPI
            </caption>
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-800 text-left">
                <th scope="col" className="p-3 font-bold">
                  Event
                </th>
                <th scope="col" className="p-3 font-bold">
                  Titre du ticket
                </th>
                <th scope="col" className="p-3 font-bold">
                  Urgence GLPI
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-gray-100 dark:border-slate-700">
                <td className="p-3 font-mono text-xs">phishing.reported</td>
                <td className="p-3 text-xs">
                  Phishing signalé par &lt;user&gt;
                </td>
                <td className="p-3 text-xs">
                  <span className="text-red-600 font-bold">Haute (4)</span>
                </td>
              </tr>
              <tr className="border-t border-gray-100 dark:border-slate-700">
                <td className="p-3 font-mono text-xs">
                  phishing.campaign_completed
                </td>
                <td className="p-3 text-xs">Campagne phishing terminée</td>
                <td className="p-3 text-xs">
                  <span className="text-amber-600 font-bold">Moyenne (3)</span>
                </td>
              </tr>
              <tr className="border-t border-gray-100 dark:border-slate-700">
                <td className="p-3 font-mono text-xs">evidence.exported</td>
                <td className="p-3 text-xs">Bundle GRC exporté</td>
                <td className="p-3 text-xs">
                  <span className="text-gray-600 font-bold">Basse (2)</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
          Échelle d'urgence de GLPI : 5 très haute, 4 haute, 3 moyenne, 2 basse,
          1 très basse. Le sujet et l'expéditeur du message signalé sont ceux du
          courriel d'un attaquant : le pont les échappe avant de les écrire dans
          le ticket.
        </p>
      </section>

      {/* Setup */}
      <section aria-labelledby="setup-title" className="mb-10">
        <h2
          id="setup-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Mise en place
        </h2>
        <ol className="space-y-3 text-sm list-decimal list-inside">
          <li>
            GLPI → <strong>Configuration → Générale → API</strong> : cocher «
            Activer l'API Rest » et « Activer la connexion avec un jeton externe
            ». À partir de GLPI 11, c'est l'« API legacy », à activer à part.
          </li>
          <li>
            Créer un compte technique GLPI, puis{" "}
            <strong>
              Mes préférences → Clefs d'accès distant → Jeton d'API
            </strong>{" "}
            pour générer son jeton.
          </li>
          <li>
            Facultatif : si votre client de l'API porte un{" "}
            <strong>jeton d'application</strong>, le reporter dans{" "}
            <code>GLPI_APP_TOKEN</code>.
          </li>
          <li>
            Récupérer le dossier{" "}
            <a
              href="https://github.com/Humanix-Cybersecurity/Humanix-Academie/tree/main/connectors/glpi"
              className="font-bold underline"
            >
              connectors/glpi
            </a>{" "}
            du dépôt, renseigner <code>.env</code>, lancer{" "}
            <code>python humanix_glpi_bridge.py</code>.
          </li>
          <li>
            Déployer derrière un reverse proxy HTTPS (HAProxy, Nginx, Caddy).
          </li>
          <li>
            Humanix →{" "}
            <Link href="/admin/integrations" className="font-bold underline">
              /admin/integrations
            </Link>{" "}
            → Nouveau webhook Generic → URL{" "}
            <code>https://humanix-bridge.entreprise.example/webhook</code> +
            secret partagé + abonnement events.
          </li>
        </ol>
      </section>

      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">
          Open source des deux côtés
        </h2>
        <p className="opacity-90 mb-5">
          GLPI est un outil de gestion de services open source, édité en France.
          Le pont est un petit service Python sous licence MIT, que vous
          déployez chez vous : aucun intermédiaire entre Humanix et votre GLPI.
        </p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link
            href="/integrations/webhooks"
            className="bg-white text-primary-500 font-bold px-6 py-3 rounded-2xl hover:scale-105 transition shadow-lg"
          >
            Doc webhooks signés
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
