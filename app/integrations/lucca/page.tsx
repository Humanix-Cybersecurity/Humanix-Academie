// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique Lucca. A11y RGAA AA + UI/UX différenciante.

import Link from "next/link";
import CopyableSnippet from "@/components/CopyableSnippet";

export const metadata = {
  title: "Connecteur Lucca - Humanix Académie",
  description:
    "Arrivée dans Lucca : le compte Humanix est créé. Départ : il est désactivé. Connecteur Python open source (MIT), à lancer chez vous.",
};

const CRON_SNIPPET = `# Une fois par jour : un départ se lit à la date de fin du contrat
0 5 * * * cd /opt/humanix-lucca && set -a && . ./.env && set +a \\
  && python humanix_lucca_connector.py >> /var/log/humanix-lucca.log 2>&1`;

export default function LuccaIntegrationPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · HR souverain 🇫🇷
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          Lucca ·{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            zéro création manuelle
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Les arrivées et les départs enregistrés dans Lucca tiennent à jour les
          comptes Humanix : compte créé le premier jour du contrat, désactivé le
          lendemain du dernier, nom et service alignés sur Lucca.
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-3xl mx-auto mt-3">
          Connecteur écrit d'après la documentation publique de l'API de Lucca.
          Il n'a été essayé contre aucun compte Lucca réel : commencez par le
          mode d'essai, qui n'écrit rien.
        </p>
      </header>

      {/* Ce qui se passe */}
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
        <ol className="space-y-3 text-sm">
          <li>
            <strong>1. Lucca</strong> - une personne est enregistrée, avec les
            dates de son contrat.
          </li>
          <li>
            <strong>2. Connecteur</strong> - lancé une fois par jour, il lit
            toutes les personnes de Lucca, parties comprises (
            <code>/api/v3/users</code> avec <code>formerEmployees=true</code>
            ).
          </li>
          <li>
            <strong>3. Arrivée</strong> - à partir du premier jour du contrat,{" "}
            <code>POST /scim/v2/Users</code> crée le compte avec{" "}
            <code>role=LEARNER</code> et le service lu dans Lucca. Humanix lui
            affecte les parcours obligatoires de votre espace. Aucun courriel
            n'est envoyé : la personne se connecte comme les autres.
          </li>
          <li>
            <strong>4. Vie du contrat</strong> - le nom et le service suivent
            Lucca. Rien n'est écrit quand rien n'a changé, et le rôle n'est
            jamais modifié.
          </li>
          <li>
            <strong>5. Départ</strong> - Lucca n'a pas de champ « actif » : le
            connecteur lit la date de fin du contrat (<code>dtContractEnd</code>
            ). Le lendemain du dernier jour, il désactive le compte ;
            l'historique de formation est conservé.
          </li>
          <li>
            <strong>Ce qu'il ne touche pas</strong> - un compte Humanix que
            Lucca ne connaît pas (créé à la main, compte d'administration) n'est
            jamais lu ni modifié.
          </li>
        </ol>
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
            Lucca → <strong>Paramètres → Clé API</strong> → générer une clé qui
            lit les utilisateurs.
          </li>
          <li>
            Humanix →{" "}
            <Link href="/admin/api-keys" className="font-bold underline">
              générer une clé API
            </Link>{" "}
            avec la case « Autoriser l'écriture SCIM », depuis un compte ADMIN
            (plan Pro ou supérieur).
          </li>
          <li>
            Cloner{" "}
            <a
              href="https://github.com/Humanix-Cybersecurity/Humanix-Academie/tree/main/connectors/lucca"
              className="font-bold underline"
            >
              le connecteur Python
            </a>{" "}
            (MIT). Renseigner <code>LUCCA_BASE_URL</code>,{" "}
            <code>LUCCA_API_KEY</code>, <code>HUMANIX_API_KEY</code>.
          </li>
          <li>
            Tester : <code>python humanix_lucca_connector.py --dry-run</code>
          </li>
          <li>Planifier une exécution par jour :</li>
        </ol>
        <div className="mt-4">
          <CopyableSnippet code={CRON_SNIPPET} label="cron Lucca" />
        </div>
      </section>

      {/* Mapping */}
      <section aria-labelledby="mapping-title" className="mb-10">
        <h2
          id="mapping-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Mapping des champs
        </h2>
        <div className="overflow-x-auto card p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Mapping des attributs Lucca vers les champs Humanix
            </caption>
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-800 text-left">
                <th scope="col" className="p-3 font-bold">
                  Champ Lucca
                </th>
                <th scope="col" className="p-3 font-bold">
                  Champ Humanix
                </th>
                <th scope="col" className="p-3 font-bold">
                  Notes
                </th>
              </tr>
            </thead>
            <tbody>
              <Row
                lucca="mail"
                humanix="userName + email primaire"
                notes="Identifiant unique côté Humanix"
              />
              <Row
                lucca="firstName + lastName"
                humanix="displayName + name"
                notes="Mis à jour à chaque exécution"
              />
              <Row
                lucca="department.name"
                humanix="service (extension Humanix)"
                notes="Les groupes SCIM de Humanix se déduisent du service"
              />
              <Row
                lucca="dtContractStart, dtContractEnd"
                humanix="active"
                notes="Désactivé le lendemain du dernier jour ; historique conservé"
              />
              <Row
                lucca="(à la création)"
                humanix="role = LEARNER"
                notes="Le rôle se change dans Humanix ; le connecteur n'y touche plus ensuite"
              />
            </tbody>
          </table>
        </div>
      </section>

      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">
          Votre SIRH tient vos comptes à jour 🇫🇷
        </h2>
        <p className="opacity-90 mb-5">
          Un script Python sous licence MIT, que vous lancez chez vous : les
          données vont de votre Lucca à votre espace Humanix, sans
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

function Row({
  lucca,
  humanix,
  notes,
}: {
  lucca: string;
  humanix: string;
  notes: string;
}) {
  return (
    <tr className="border-t border-gray-100 dark:border-slate-700">
      <td className="p-3 font-mono text-xs">{lucca}</td>
      <td className="p-3 text-xs text-accent-500">{humanix}</td>
      <td className="p-3 text-xs text-gray-600 dark:text-gray-300">{notes}</td>
    </tr>
  );
}
