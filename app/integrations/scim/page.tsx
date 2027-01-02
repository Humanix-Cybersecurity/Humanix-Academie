// SPDX-License-Identifier: AGPL-3.0-or-later
// Page publique de doc SCIM v2.
// Cible : DSI / IAM admin qui configure le provisioning automatique.
// A11y RGAA AA + UI/UX différenciante (onglets fournisseurs, code samples,
// tableau de mapping attributs).

import Link from "next/link";

export const metadata = {
  title: "SCIM v2 - Auto-provisioning utilisateurs · Humanix Académie",
  description:
    "Provisioning automatique des utilisateurs depuis Microsoft Entra ID, Okta, Google Workspace, Keycloak via le standard SCIM v2 (RFC 7643/7644).",
};

export default function ScimDocPage() {
  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:py-14 animate-fadeIn">
      <header className="text-center mb-12">
        <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3">
          Intégration · Provisioning
        </p>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 leading-tight mb-4">
          SCIM v2 -{" "}
          <span className="bg-gradient-to-r from-primary-500 to-accent-500 bg-clip-text text-transparent">
            zéro création manuelle
          </span>
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-3xl mx-auto">
          Votre annuaire crée, met à jour et désactive les comptes Humanix à
          mesure que les personnes arrivent, changent de service ou partent.
          Standard ouvert, RFC 7643/7644.
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-3xl mx-auto mt-3">
          En bêta. Les routes sont vérifiées contre les requêtes que documentent
          Microsoft Entra ID et Okta ; elles n'ont été essayées contre aucun
          annuaire réel. Faites un premier essai sur quelques comptes.
        </p>
      </header>

      {/* Endpoint */}
      <section
        aria-labelledby="endpoint-title"
        className="card mb-10 bg-gradient-to-br from-primary-50 to-cyan-50 dark:from-slate-800 dark:to-slate-700"
      >
        <h2
          id="endpoint-title"
          className="text-xl font-extrabold text-primary-500 mb-3"
        >
          Endpoint à configurer
        </h2>
        <pre className="bg-slate-900 dark:bg-black text-slate-100 p-4 rounded-xl text-sm overflow-x-auto">
          <code>https://humanix-academie.fr/scim/v2/</code>
        </pre>
        <p className="text-sm text-gray-600 dark:text-gray-300 mt-3">
          <strong>Authentification</strong> : OAuth Bearer Token. Utilisez une{" "}
          <Link href="/admin/api-keys" className="font-bold underline">
            clé API tenant
          </Link>{" "}
          générée depuis votre console admin Humanix, en cochant{" "}
          <strong>« Autoriser l'écriture SCIM »</strong>. Seul un compte ADMIN
          peut créer une telle clé ; une clé ordinaire lit (<code>GET</code>) et
          reçoit une erreur 403 sur toute écriture.
        </p>
      </section>

      {/* Mode d'emploi par fournisseur */}
      <section aria-labelledby="providers-title" className="mb-10">
        <h2
          id="providers-title"
          className="text-2xl font-extrabold text-primary-500 mb-4"
        >
          Configuration par fournisseur
        </h2>

        <div className="space-y-4">
          <details className="card" open>
            <summary className="cursor-pointer font-bold text-primary-500 text-lg">
              <span aria-hidden="true">🔷 </span>Microsoft Entra ID (ex Azure
              AD)
            </summary>
            <ol className="mt-3 space-y-2 text-sm list-decimal list-inside">
              <li>
                Centre d'administration Entra →{" "}
                <strong>Applications d'entreprise</strong> →{" "}
                <strong>Nouvelle application</strong> →{" "}
                <strong>Application non-galerie</strong> → nommez-la "Humanix
                Académie".
              </li>
              <li>
                Onglet <strong>Provisionnement</strong> →{" "}
                <strong>Mise en route</strong> → Mode ={" "}
                <strong>Automatique</strong>.
              </li>
              <li>
                <strong>
                  Informations d'identification de l'administrateur
                </strong>{" "}
                :
                <ul className="list-disc list-inside ml-5 mt-1">
                  <li>
                    URL du locataire :{" "}
                    <code>https://humanix-academie.fr/scim/v2</code>
                  </li>
                  <li>
                    Jeton secret : <code>hxa_VOTRE_CLE_API</code>
                  </li>
                </ul>
              </li>
              <li>
                <strong>Tester la connexion</strong> → doit retourner «
                Connexion réussie ».
              </li>
              <li>
                Onglet <strong>Mappings</strong> → activez « Provisionner les
                utilisateurs Microsoft Entra ID ».
              </li>
              <li>
                Affectez les utilisateurs à provisionner, puis{" "}
                <strong>activez le provisionnement</strong>.
              </li>
            </ol>
          </details>

          <details className="card">
            <summary className="cursor-pointer font-bold text-primary-500 text-lg">
              <span aria-hidden="true">🟦 </span>Okta
            </summary>
            <ol className="mt-3 space-y-2 text-sm list-decimal list-inside">
              <li>
                Admin Okta → <strong>Applications</strong> →{" "}
                <strong>Browse App Catalog</strong> → recherchez "SCIM 2.0 Test
                App (Header Auth)" comme template, ou créez une app SAML avec
                extension SCIM.
              </li>
              <li>
                Onglet <strong>Provisioning</strong> →{" "}
                <strong>Configure API Integration</strong> → cochez{" "}
                <em>Enable API Integration</em>.
                <ul className="list-disc list-inside ml-5 mt-1">
                  <li>
                    Base URL : <code>https://humanix-academie.fr/scim/v2</code>
                  </li>
                  <li>
                    API Token : <code>hxa_VOTRE_CLE_API</code>
                  </li>
                </ul>
              </li>
              <li>
                <strong>Test API Credentials</strong> → vert.
              </li>
              <li>
                Onglet <strong>To App</strong> → activez Create / Update /
                Deactivate Users.
              </li>
            </ol>
          </details>

          <details className="card">
            <summary className="cursor-pointer font-bold text-primary-500 text-lg">
              <span aria-hidden="true">🟢 </span>Google Workspace
            </summary>
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
              Google Workspace ne propose pas de SCIM out-of-the-box, mais vous
              pouvez utiliser <strong>Google Cloud Identity Premium</strong>{" "}
              (provisioning natif via SAML) ou un connecteur tiers comme{" "}
              <strong>Rippling</strong>, <strong>Lucca</strong> ou{" "}
              <strong>Workato</strong>. Notre SCIM v2 standard est compatible.
              Documentation :{" "}
              <a
                href="https://support.google.com/cloudidentity/answer/6328701"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline"
              >
                Google Cloud Identity SCIM ↗
              </a>
            </p>
          </details>

          <details className="card">
            <summary className="cursor-pointer font-bold text-primary-500 text-lg">
              <span aria-hidden="true">🔓 </span>Keycloak (open-source)
            </summary>
            <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">
              Keycloak ne propose pas de SCIM client natif. Utilisez un
              middleware open-source comme{" "}
              <a
                href="https://github.com/Captain-P-Goldfish/scim-for-keycloak"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold underline"
              >
                scim-for-keycloak ↗
              </a>{" "}
              ou un déclencheur custom sur les events Keycloak.
            </p>
          </details>
        </div>
      </section>

      {/* Mapping attributs */}
      <section aria-labelledby="mapping-title" className="mb-10">
        <h2
          id="mapping-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Mapping des attributs
        </h2>
        <div className="overflow-x-auto card p-0">
          <table className="w-full text-sm">
            <caption className="sr-only">
              Mapping entre les attributs SCIM standards et les champs Humanix
            </caption>
            <thead>
              <tr className="bg-gray-50 dark:bg-slate-800 text-left">
                <th scope="col" className="p-3 font-bold">
                  Attribut SCIM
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
                scim="userName"
                humanix="email"
                notes="Identifiant principal, unique sur toute la plateforme, enregistré en minuscules"
              />
              <Row
                scim="emails[primary=true].value"
                humanix="email"
                notes="À la création et au remplacement (POST, PUT) : si elle diffère de userName, c'est cette valeur qui prime"
              />
              <Row
                scim="displayName"
                humanix="name"
                notes="Sinon name.formatted ou givenName + familyName"
              />
              <Row
                scim="active"
                humanix="isActive"
                notes="false = compte désactivé, historique conservé. Accepte aussi « False » et « True » en chaîne, comme les envoie Microsoft Entra ID"
              />
              <Row
                scim={"urn:humanix:scim:schemas:extension:User:1.0:role"}
                humanix="role"
                notes="LEARNER (défaut) | MANAGER | RSSI | ADMIN. Toute autre valeur donne LEARNER"
              />
              <Row
                scim={"urn:humanix:scim:schemas:extension:User:1.0:service"}
                humanix="service"
                notes="Libre (Compta, Direction, IT…) - mappé sur Group SCIM"
              />
              <Row
                scim="meta.created / meta.lastModified"
                humanix="createdAt / updatedAt"
                notes="Lecture seule"
              />
            </tbody>
          </table>
        </div>
      </section>

      {/* Endpoints disponibles */}
      <section aria-labelledby="endpoints-title" className="mb-10">
        <h2
          id="endpoints-title"
          className="text-2xl font-extrabold text-primary-500 mb-3"
        >
          Endpoints disponibles
        </h2>
        <ul className="space-y-2 text-sm font-mono">
          <li>
            <span className="inline-block w-16 font-bold text-green-600 dark:text-green-400">
              GET
            </span>
            <code>/scim/v2/ServiceProviderConfig</code>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-green-600 dark:text-green-400">
              GET
            </span>
            <code>/scim/v2/ResourceTypes</code>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-green-600 dark:text-green-400">
              GET
            </span>
            <code>/scim/v2/Users</code>
            <span className="text-xs text-gray-500 ml-2">
              (filter, startIndex, count)
            </span>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-blue-600 dark:text-blue-400">
              POST
            </span>
            <code>/scim/v2/Users</code>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-green-600 dark:text-green-400">
              GET
            </span>
            <code>/scim/v2/Users/{"{id}"}</code>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-amber-600 dark:text-amber-400">
              PUT
            </span>
            <code>/scim/v2/Users/{"{id}"}</code>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-amber-600 dark:text-amber-400">
              PATCH
            </span>
            <code>/scim/v2/Users/{"{id}"}</code>
            <span className="text-xs text-gray-500 ml-2">
              (active, userName, displayName, rôle et service)
            </span>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-red-600 dark:text-red-400">
              DELETE
            </span>
            <code>/scim/v2/Users/{"{id}"}</code>
            <span className="text-xs text-gray-500 ml-2">
              (soft-delete par défaut, ?hard=true pour RGPD)
            </span>
          </li>
          <li>
            <span className="inline-block w-16 font-bold text-green-600 dark:text-green-400">
              GET
            </span>
            <code>/scim/v2/Groups</code>
            <span className="text-xs text-gray-500 ml-2">
              (mappés sur User.service)
            </span>
          </li>
        </ul>
        <div className="card mt-5 text-sm text-gray-600 dark:text-gray-300">
          <h3 className="font-bold text-primary-500 mb-2">
            Ce que PATCH prend en charge
          </h3>
          <ul className="list-disc list-inside space-y-1">
            <li>
              Les opérations <code>add</code>, <code>replace</code> et{" "}
              <code>remove</code>, sans tenir compte de la casse, avec un{" "}
              <code>path</code> (forme de Microsoft Entra ID) ou sans (forme
              d'Okta, où <code>value</code> porte les attributs).
            </li>
            <li>
              Les attributs <code>active</code>, <code>userName</code>,{" "}
              <code>displayName</code>, et le rôle et le service de l'extension
              Humanix.
            </li>
            <li>
              Tout autre chemin (<code>name.givenName</code>,{" "}
              <code>emails[type eq "work"].value</code>, extension{" "}
              <em>enterprise</em>) est ignoré sans erreur : faites porter le nom
              par <code>displayName</code> et l'adresse par{" "}
              <code>userName</code>.
            </li>
            <li>
              Une opération mal formée, ou une valeur de <code>active</code> qui
              n'est ni vraie ni fausse, reçoit une erreur 400 : rien n'est alors
              appliqué, et votre annuaire l'affiche.
            </li>
          </ul>
        </div>
        <div className="card mt-5 text-sm text-gray-600 dark:text-gray-300">
          <h3 className="font-bold text-primary-500 mb-2">Droits et journal</h3>
          <ul className="list-disc list-inside space-y-1">
            <li>
              <code>PUT</code> remplace ce qui est envoyé. Le rôle, le service
              et l'état actif absents du corps sont conservés : un annuaire qui
              ne connaît pas l'extension Humanix ne rétrograde personne.
            </li>
            <li>
              Un compte SUPERADMIN ne se gère pas par SCIM : toute écriture sur
              lui reçoit une erreur 403.
            </li>
            <li>
              Un changement d'adresse de connexion (<code>userName</code>) fait
              repartir le compte d'un lien de connexion : son mot de passe, ses
              clés d'accès et son second facteur sont retirés, ses sessions se
              ferment, et la personne se reconnecte par un lien envoyé à la
              nouvelle adresse. Réécrire la même adresse avec une autre casse ne
              change rien.
            </li>
            <li>
              Un compte qui détient un accès à un autre espace ne change pas
              d'adresse par SCIM : la demande reçoit une erreur 403, tant que
              l'administration de la plateforme n'a pas retiré cet accès. Ses
              autres attributs se gèrent comme ceux de tout compte.
            </li>
            <li>
              Création, changement de rôle ou d'adresse de connexion,
              suspension, réactivation et suppression s'écrivent au journal
              d'audit de la console (<code>/admin/audit</code>), avec la clé
              d'API qui les a demandés.
            </li>
          </ul>
        </div>
        <div className="card mt-5 text-sm text-gray-600 dark:text-gray-300">
          <h3 className="font-bold text-primary-500 mb-2">
            Comptes anonymisés
          </h3>
          <ul className="list-disc list-inside space-y-1">
            <li>
              Au terme de la durée de conservation réglée dans la console, un
              compte inactif est anonymisé : sa ligne reste, sans le nom ni
              l'adresse de la personne. Ce compte n'existe plus pour votre
              annuaire.
            </li>
            <li>
              Toute demande qui le vise par son identifiant (<code>GET</code>,{" "}
              <code>PUT</code>, <code>PATCH</code>, <code>DELETE</code>) reçoit
              une erreur 404, comme un identifiant inconnu. Il ne figure ni dans{" "}
              <code>GET /scim/v2/Users</code>, quel que soit le filtre, ni parmi
              les membres de <code>GET /scim/v2/Groups</code>. C'est la réponse
              que prévoit la RFC 7644 (section 3.6) pour une ressource
              supprimée.
            </li>
            <li>
              D'après leurs documentations, un annuaire qui a gardé
              l'identifiant de ce compte signale alors une erreur pour cette
              personne : <code>InvalidAnchor</code> dans les journaux de
              provisionnement de Microsoft Entra ID,{" "}
              <code>No user returned for user</code> dans les tâches d'Okta. Ces
              documentations ne décrivent aucune recréation automatique du
              compte : elles donnent un geste à faire.
            </li>
            <li>
              Si la personne revient, son compte se recrée à neuf par une
              création ordinaire (<code>POST</code>), après le geste que décrit
              la documentation de votre annuaire : redémarrer la tâche de
              provisionnement par l'API Microsoft Graph pour Microsoft Entra ID,
              retirer puis réaffecter la personne pour Okta. Son ancien parcours
              ne lui est pas rendu.
            </li>
          </ul>
        </div>
      </section>

      {/* CTA */}
      <section className="card text-center bg-gradient-to-br from-primary-500 to-accent-500 text-white">
        <h2 className="text-2xl font-extrabold mb-2">Prêt à automatiser ?</h2>
        <p className="opacity-90 mb-5">
          Protocole SCIM 2.0 : RFC 7643 (schéma) et RFC 7644 (protocole). Un
          annuaire qui le parle peut s'y brancher ; seules les requêtes de
          Microsoft Entra ID et d'Okta ont été vérifiées.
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
            Voir tous les connecteurs
          </Link>
        </div>
      </section>
    </div>
  );
}

function Row({
  scim,
  humanix,
  notes,
}: {
  scim: string;
  humanix: string;
  notes: string;
}) {
  return (
    <tr className="border-t border-gray-100 dark:border-slate-700">
      <td className="p-3 font-mono text-xs">{scim}</td>
      <td className="p-3 font-mono text-xs text-accent-500">{humanix}</td>
      <td className="p-3 text-gray-600 dark:text-gray-300 text-xs">{notes}</td>
    </tr>
  );
}
