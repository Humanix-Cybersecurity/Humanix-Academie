// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Specification OpenAPI 3.0 publique de l'API Humanix Academie.
//
// Source de verite de la DOCUMENTATION : ce fichier. Il est servi tel quel
// par /api/v1/openapi.json (Postman, Insomnia, openapi-typescript,
// openapi-generator) et la page /integrations/api en reprend les exemples.
//
// La source de verite du COMPORTEMENT reste le code des routes. Ce fichier
// decrit ce qu'elles font, il ne le decide pas.
//
// REGLES, VERIFIEES PAR lib/openapi/spec.test.ts :
//   - toute route de app/api/v1 est decrite ici, et rien d'autre ;
//   - les parametres de requete decrits sont ceux que la route lit ;
//   - les enumerations sont celles du code ;
//   - la reponse reelle de chaque route, appelee avec une base simulee, est
//     validee contre son schema, et une propriete que le schema ne decrit pas
//     est une erreur.
//   Ajouter un champ, un parametre ou une route sans le documenter ici fait
//   donc echouer la suite. C'est voulu.
//
// POURQUOI CES REGLES. Jusqu'en decembre 2026 ce fichier annoncait pour
// /users une reponse { users, total } avec riskScore et lastSeenAt, pour
// /progress des parametres since et limit, pour /evidence-export un
// referentiel « GDPR » : rien de cela n'existait dans les routes, et trois
// routes servies n'etaient pas decrites. Son en-tete citait un test de
// coherence (scripts/lint-routes.ts) qui ne controle que des liens.
//
// CE QUE CE FICHIER NE PROMET PAS. Le score de risque individuel
// (User.riskScore) n'est rendu par aucune route de l'API : ses destinataires
// sont ceux de docs/AIPD-SCORING-COLLABORATEURS.md, et l'API n'en fait pas
// partie.

import { SUPPORTED_FRAMEWORKS } from "@/lib/mapping-grc";
import { getConfiguredAppBaseUrl } from "@/lib/subdomain-tenant";

// Adresse du service : celle de l'instance. Quand rien n'est regle, les
// adresses restent relatives : OpenAPI les lit alors par rapport a l'adresse
// ou le document est servi, donc celle de l'instance.
//
// Pas de domaine par defaut ici. La route qui sert ce document est rendue
// une premiere fois a la construction : dans une image construite sans
// adresse, le domaine du service heberge s'y ecrirait, et les clients d'une
// autre instance lui enverraient leurs requetes, cle d'API comprise.
const APP_URL = getConfiguredAppBaseUrl() ?? "";

const ref = (nom: string) => ({ $ref: `#/components/schemas/${nom}` });
const json = (schema: object) => ({ "application/json": { schema } });
const erreur = (description: string) => ({
  description,
  content: json(ref("Error")),
});

// Rendues par lib/api-auth.ts avant tout traitement, sur chaque route sous cle.
const ERREURS_CLE = {
  "401": erreur(
    "Clé absente, mal formée, inconnue, révoquée ou expirée : `missing_token`, `invalid_token_format`, `invalid_token`, `token_expired`.",
  ),
  "402": erreur(
    "L'offre de l'organisation ne comprend pas l'API : `plan_upgrade_required`.",
  ),
};

const chaine = { type: "string" } as const;
const chaineOuNull = { type: "string", nullable: true } as const;
const entier = { type: "integer" } as const;
const nombre = { type: "number" } as const;
const booleen = { type: "boolean" } as const;
const date = { type: "string", format: "date-time" } as const;
const dateOuNull = {
  type: "string",
  format: "date-time",
  nullable: true,
} as const;

/** Objet dont toutes les proprietes citees sont rendues a chaque fois. */
const objet = (
  properties: Record<string, object>,
  optionnelles: string[] = [],
) => {
  const required = Object.keys(properties).filter(
    (p) => !optionnelles.includes(p),
  );
  // OpenAPI 3.0 n'admet pas un `required` vide.
  return {
    type: "object",
    ...(required.length > 0 ? { required } : {}),
    properties,
  };
};
const liste = (items: object) => ({ type: "array", items });

export const OPENAPI_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "Humanix Académie - API publique",
    description: `API REST publique, en lecture, pour intégrer Humanix Académie à votre SI.

Authentification : en-tête \`Authorization: Bearer hxa_xxx\` (créer une clé dans \`/admin/api-keys\`). La clé désigne l'organisation : aucune route ne rend les données d'une autre.

Offre : Pro au minimum. Une organisation dont l'offre ne comprend pas l'API reçoit \`402\`.

Les réponses en liste ne sont pas paginées : \`/users\` rend au plus \`limit\` comptes (500 au maximum) et \`/progress\` au plus 500 lignes.

Pour le **provisionnement des comptes**, utilisez plutôt **SCIM 2.0** (\`/scim/v2/Users\`), compatible avec Microsoft Entra ID, Okta et Keycloak.

Pour les **alertes en temps réel**, utilisez les **webhooks** (\`/admin/integrations\`).`,
    version: "1.0.0",
    contact: {
      name: "Humanix Cybersecurity",
      url: "https://humanix-cybersecurity.fr",
      email: "support@humanix-cybersecurity.fr",
    },
    license: {
      name: "AGPL-3.0-or-later",
      url: "https://www.gnu.org/licenses/agpl-3.0.html",
    },
  },
  servers: [
    {
      url: `${APP_URL}/api/v1`,
      description: "Votre instance Humanix Académie",
    },
  ],
  components: {
    securitySchemes: {
      ApiKey: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "hxa_*",
        description:
          "Clé d'API au format `hxa_*`, créée dans `/admin/api-keys`. Seule son empreinte SHA-256 est conservée : la clé en clair n'est affichée qu'à la création.",
      },
    },
    schemas: {
      Error: {
        type: "object",
        description:
          "Corps de toute réponse d'erreur. `error` est un code stable ; les autres champs dépendent de l'erreur (`message`, `supported`, `retryAfter`, `details`…).",
        required: ["error"],
        properties: {
          error: { type: "string", example: "missing_token" },
          message: chaine,
        },
        additionalProperties: true,
      },
      ListMeta: objet({ count: entier, tenantId: chaine }),
      User: objet({
        id: chaine,
        email: { type: "string", format: "email" },
        name: chaineOuNull,
        role: {
          type: "string",
          enum: ["LEARNER", "MANAGER", "RSSI", "ADMIN", "SUPERADMIN"],
        },
        service: chaineOuNull,
        isActive: booleen,
        level: entier,
        coins: entier,
        createdAt: date,
      }),
      ProgressItem: objet({
        id: chaine,
        user: objet({
          id: chaine,
          email: { type: "string", format: "email" },
          name: chaineOuNull,
          service: chaineOuNull,
        }),
        saison: objet({ id: chaine, slug: chaine, title: chaine }),
        episode: objet({ id: chaine, slug: chaine, title: chaine }),
        status: {
          type: "string",
          enum: ["COMPLETED", "IN_PROGRESS", "NOT_STARTED"],
        },
        score: {
          type: "integer",
          description: "Points gagnés (XP). Peut dépasser 100.",
        },
        bestScore: entier,
        quizScorePct: {
          type: "integer",
          description: "Part de bonnes réponses au quiz, de 0 à 100.",
        },
        bestQuizScorePct: entier,
        attempts: entier,
        startedAt: dateOuNull,
        completedAt: dateOuNull,
      }),
      Saison: objet({
        id: chaine,
        slug: { type: "string", example: "phishing" },
        title: chaine,
        description: chaine,
        coverEmoji: chaine,
        order: entier,
        isActive: {
          type: "boolean",
          description: "La saison est activée pour l'organisation.",
        },
        isMandatory: booleen,
        groupes: {
          type: "array",
          items: chaine,
          description:
            "Slugs des groupes auxquels la saison est prescrite. Vide : toute l'organisation.",
        },
        episodes: liste(
          objet({
            id: chaine,
            slug: chaine,
            title: chaine,
            order: entier,
            durationMinutes: entier,
            xpReward: entier,
          }),
        ),
      }),
      ConformityScore: objet({
        conformityScore: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description:
            "40 % de `activationRate`, plus 60 % de `completedEpisodes` rapporté à `totalEpisodes` (en pourcentage).",
        },
        activationRate: {
          type: "integer",
          minimum: 0,
          maximum: 100,
          description:
            "`activatedSeats` rapporté à `totalSeats`, en pourcentage.",
        },
        totalSeats: {
          type: "integer",
          description: "Comptes d'apprenant actifs.",
        },
        activatedSeats: {
          type: "integer",
          description:
            "Sièges dont le compte a terminé au moins un épisode. Les autres comptes de l'organisation (administration, RSSI, encadrement, comptes désactivés) ne sont pas comptés.",
        },
        completedEpisodes: {
          type: "integer",
          description:
            "Épisodes terminés par les sièges, parmi ceux des saisons publiées que l'organisation voit.",
        },
        totalEpisodes: {
          type: "integer",
          description: "Épisodes de ces saisons multipliés par `totalSeats`.",
        },
        verdict: {
          type: "string",
          enum: ["EXCELLENT", "CORRECT", "À AMÉLIORER"],
          description: "`EXCELLENT` à partir de 80, `CORRECT` à partir de 50.",
        },
        computedAt: date,
      }),
      EvidenceArtifact: objet(
        {
          type: {
            type: "string",
            enum: ["metric", "document", "report", "policy", "event_log"],
          },
          name: chaine,
          value: { type: "number", description: "Pour une métrique." },
          unit: { type: "string", enum: ["%"] },
          url: chaine,
          filter: { type: "object", additionalProperties: true },
        },
        ["value", "unit", "url", "filter"],
      ),
      Evidence: objet(
        {
          control_ref: { type: "string", example: "A.6.3" },
          control_name: chaine,
          category: chaine,
          status: {
            type: "string",
            enum: ["compliant", "partial", "non_compliant", "not_assessed"],
          },
          score: {
            type: "number",
            description: "Valeur de la métrique du contrôle, de 0 à 1.",
          },
          scope_note: {
            type: "string",
            description:
              "Ce que le contrôle couvre, et d'où vient son statut quand il repose sur une pièce que l'organisation détient (contrat de sous-traitance, registre des traitements), sur une saison ou sur l'authentification forte des comptes.",
          },
          artifacts: liste(ref("EvidenceArtifact")),
        },
        ["category", "score", "scope_note"],
      ),
      EvidenceBundle: objet(
        {
          version: { type: "string", enum: ["1.0"] },
          format: { type: "string", enum: ["ciso-assistant-v1"] },
          tenant: objet({ id: chaine, name: chaine }),
          framework: objet({
            ref: chaine,
            title: chaine,
            publisher: chaine,
            url: chaine,
          }),
          generated_at: date,
          summary: objet({
            total_controls: entier,
            assessed_controls: entier,
            compliant: entier,
            partial: entier,
            non_compliant: entier,
          }),
          evidences: liste(ref("Evidence")),
          out_of_scope: liste(objet({ ref: chaine, reason: chaine })),
          meta: objet(
            {
              tenant_id: chaine,
              api_key_id: chaine,
              humanix_version: chaine,
              docs: chaine,
            },
            ["api_key_id"],
          ),
        },
        [],
      ),
      EvidenceRaw: objet({
        tenant: objet({ id: chaine, name: chaine, slug: chaine }),
        framework: { type: "string", example: "NIS2" },
        metrics: objet({
          tenantScore: nombre,
          completionRate: nombre,
          phishingReportRate: nombre,
          totalUsers: entier,
          activeUsers: entier,
          totalEpisodes: entier,
          completedEpisodes: entier,
          certificatesCount: entier,
          marketplaceModulesActive: entier,
          modulesBySlug: { type: "object", additionalProperties: entier },
          modulesByCategory: { type: "object", additionalProperties: entier },
          prescribedSeasons: {
            type: "object",
            description:
              "Par slug, les saisons qu'un contrôle juge à part, sur les personnes à qui elles sont prescrites ou sur toute l'organisation. Une saison absente du catalogue de l'organisation n'y figure pas.",
            additionalProperties: objet({
              title: chaine,
              active: { type: "boolean" },
              targeted: {
                type: "boolean",
                description:
                  "Vrai si la saison est prescrite à des groupes, faux si elle l'est à toute l'organisation.",
              },
              people: {
                type: "integer",
                description: "Personnes à qui la saison est prescrite.",
              },
              episodes: entier,
              completedEpisodes: {
                type: "integer",
                description: "Modules terminés par ces personnes.",
              },
              completionRate: {
                type: "number",
                nullable: true,
                description:
                  "Pour ces personnes, de 0 à 1. Null quand il n'y a rien à mesurer : saison désactivée ou sans module publié, ou personne à former.",
              },
              everyone: {
                type: "integer",
                description:
                  "Personnes à former de toute l'organisation, que la saison leur soit prescrite ou non.",
              },
              modules: {
                type: "object",
                description:
                  "Par slug de module publié, combien de personnes l'ont terminé.",
                additionalProperties: objet({
                  prescribed: entier,
                  everyone: entier,
                }),
              },
            }),
          },
          strongAuth: objet({
            activeAccounts: {
              type: "integer",
              description:
                "Comptes actifs de l'organisation, administration comprise.",
            },
            strongAccounts: {
              type: "integer",
              description:
                "Parmi eux, ceux qui ont une authentification forte : un mot de passe et un code TOTP, ou une clé d'accès qui vérifie la personne.",
            },
            rate: {
              type: "number",
              nullable: true,
              description: "De 0 à 1. Null sans compte actif.",
            },
          }),
        }),
        evidences: liste(ref("Evidence")),
      }),
      TeamModulePerformance: objet({
        module: objet({
          slug: chaine,
          title: chaine,
          totalEpisodes: entier,
          url: chaine,
        }),
        group: {
          ...objet({ slug: chaine, name: chaine, memberCount: entier }),
          nullable: true,
          description: "Le groupe mesuré, ou `null` sans le paramètre `team`.",
        },
        completion: objet({
          rate: { type: "number", description: "De 0 à 1." },
          completedUsers: entier,
          totalUsers: entier,
        }),
        quiz: objet({
          averagePct: { type: "number", nullable: true },
          medianPct: { type: "number", nullable: true },
          failingUsersCount: entier,
          failingThresholdPct: entier,
        }),
        top_failing: {
          type: "array",
          description:
            "Au plus cinq personnes en échec, pseudonymisées : une empreinte de l'identifiant, le service, la moyenne. Ni nom ni adresse.",
          items: objet({
            pseudo: chaine,
            service: chaineOuNull,
            quizAvgPct: nombre,
          }),
        },
        meta: objet({
          tenant_id: chaine,
          generated_at: date,
          privacy_note: chaine,
        }),
      }),
      ModuleRecommendations: objet({
        query: chaine,
        recommendations: liste(
          objet({
            slug: chaine,
            title: chaine,
            description: chaine,
            emoji: chaine,
            episodes_count: entier,
            relevance_score: entier,
            url: chaine,
          }),
        ),
        meta: objet(
          {
            tenant_id: chaine,
            generated_at: date,
            query_tokens: liste(chaine),
            note: {
              type: "string",
              description: "Présente quand aucune saison ne correspond.",
            },
          },
          ["query_tokens", "note"],
        ),
      }),
      DpoExport: objet({
        schema_version: { type: "string", enum: ["1.0"] },
        generated_at: date,
        tenant: objet({
          id: chaine,
          name: chaine,
          plan: chaine,
          data_retention_days: { type: "integer", nullable: true },
        }),
        rgpd_counters_90d: {
          type: "object",
          description:
            "Nombre d'événements par action sur 90 jours : `DATA_ACCESSED`, `DATA_EXPORTED`, `DATA_ERASURE_REQUESTED`, `DATA_ERASURE_COMPLETED`, `CONSENT_GIVEN`, `CONSENT_WITHDRAWN`.",
          additionalProperties: entier,
        },
        erasure_queue: liste(
          objet({
            request_id: chaine,
            user_email: chaineOuNull,
            requested_at: date,
            completed_at: dateOuNull,
            days_pending: { type: "integer", nullable: true },
            overdue: {
              type: "boolean",
              description: "Plus de 30 jours sans traitement.",
            },
          }),
        ),
        recent_activity_30d: liste(
          objet({
            id: chaine,
            action: chaine,
            actor_email: chaineOuNull,
            target_label: chaineOuNull,
            occurred_at: date,
            severity: chaine,
          }),
        ),
        rgpd_awareness: objet({
          season_slug: { type: "string", enum: ["dpo-quotidien"] },
          module_completion_rate: { type: "number", description: "De 0 à 1." },
          users_with_certificate: entier,
        }),
        links: objet({
          trust_center: chaine,
          confidentiality_policy: chaine,
          dpa_template: chaine,
          admin_dpo_dashboard: chaine,
        }),
      }),
      TriggerResult: objet({
        trigger_id: chaineOuNull,
        replay: booleen,
        status: {
          type: "string",
          enum: [
            "assigned",
            "already_done",
            "all_throttled",
            "no_match",
            "no_recipients",
            "dry_run",
          ],
        },
        saison: {
          ...objet({ slug: chaine, title: chaine }),
          nullable: true,
        },
        episode: {
          ...objet({ id: chaine, slug: chaine, title: chaine }),
          nullable: true,
        },
        recipients: objet({
          requested: entier,
          matched: entier,
          assigned: entier,
          in_progress: entier,
          already_done: entier,
          throttled: entier,
          notified: entier,
        }),
      }),
    },
  },
  security: [{ ApiKey: [] }],
  paths: {
    "/users": {
      get: {
        summary: "Comptes de l'organisation",
        description:
          "Tous les comptes de l'organisation, actifs ou non (`isActive` le dit), sans ordre garanti. Pour le provisionnement, préférer SCIM (`/scim/v2/Users`).",
        tags: ["Users"],
        parameters: [
          {
            name: "limit",
            in: "query",
            description:
              "Nombre de comptes rendus. Hors bornes : ramené dedans.",
            schema: { type: "integer", default: 100, minimum: 1, maximum: 500 },
          },
        ],
        responses: {
          "200": {
            description: "OK",
            content: json(
              objet({ data: liste(ref("User")), meta: ref("ListMeta") }),
            ),
          },
          ...ERREURS_CLE,
        },
      },
    },
    "/progress": {
      get: {
        summary: "Progressions",
        description:
          "Une ligne par personne et par épisode, 500 au plus, triées par date de fin décroissante : les progressions sans date de fin (en cours, non commencées) viennent d'abord. Au-delà de 500 lignes, filtrer par `status` ou par `userId`. Sert les exports vers un SIRH, un SIEM ou un outil de BI.",
        tags: ["Progress"],
        parameters: [
          {
            name: "userId",
            in: "query",
            description: "Ne rendre que les progressions de ce compte.",
            schema: chaine,
          },
          {
            name: "status",
            in: "query",
            description:
              "Ne rendre que cet état. Une valeur inconnue est ignorée.",
            schema: {
              type: "string",
              enum: ["COMPLETED", "IN_PROGRESS", "NOT_STARTED"],
            },
          },
        ],
        responses: {
          "200": {
            description: "OK",
            content: json(
              objet({
                data: liste(ref("ProgressItem")),
                meta: ref("ListMeta"),
              }),
            ),
          },
          ...ERREURS_CLE,
        },
      },
    },
    "/saisons": {
      get: {
        summary: "Catalogue des saisons",
        description:
          "Saisons publiées que l'organisation voit (catalogue commun et saisons qui lui sont propres), avec leurs épisodes publiés et leur réglage : activée, obligatoire, groupes prescrits.",
        tags: ["Content"],
        responses: {
          "200": {
            description: "OK",
            content: json(
              objet({ data: liste(ref("Saison")), meta: ref("ListMeta") }),
            ),
          },
          ...ERREURS_CLE,
        },
      },
    },
    "/conformity-score": {
      get: {
        summary: "Score de conformité global",
        description:
          "Score global de l'organisation, de 0 à 100, calculé sur ses comptes d'apprenant actifs. Il ne dépend d'aucun référentiel : l'état d'un référentiel, contrôle par contrôle, est rendu par `/evidence-export`.",
        tags: ["Compliance"],
        responses: {
          "200": {
            description: "OK",
            content: json(
              objet({
                data: ref("ConformityScore"),
                meta: objet({ tenantId: chaine }),
              }),
            ),
          },
          ...ERREURS_CLE,
        },
      },
    },
    "/evidence-export": {
      get: {
        summary: "Export des preuves de conformité",
        description: `État de chaque contrôle d'un référentiel que Humanix sait prouver, avec ses preuves, dans le format demandé :
- \`ciso-assistant-v1\` (défaut) : JSON, résumé et contrôles ;
- \`raw\` : JSON, avec les métriques brutes de l'organisation ;
- \`oscal-v1\` : OSCAL Assessment Results, modèle 1.1.2 du NIST. Un contrôle évalué y a un constat, \`satisfied\` ou \`not-satisfied\` ; un contrôle non évalué n'en a pas et figure dans \`exclude-controls\` ;
- \`splunk-cim-v1\` : NDJSON au modèle Splunk CIM, un événement par contrôle ;
- \`sentinel-cef-v1\` : lignes CEF (Sentinel, QRadar, Sekoia), une par contrôle.

Statut d'un contrôle : un indicateur, s'il y en a un, le décide par rapport au seuil du contrôle. Un contrôle qui ne repose que sur des documents est \`compliant\` quand Humanix produit lui-même la pièce (journal d'audit, pack NIS2, procédure d'incident) ou quand il en existe une trace. Pour le contrat de sous-traitance : des conditions générales acceptées en ligne en version 1.1 ou suivante, ou un contrat signé à part dont Humanix a enregistré la date. Pour le registre des traitements : l'étape « registre » du parcours RGPD de l'organisation (\`fait\` donne \`compliant\`, \`en_cours\` donne \`partial\`). Pour la formation de la loi Sapin II (\`art-17-II-6\`), l'indicateur est la complétion de la saison Anti-corruption par les personnes à qui elle est prescrite, sans effet du reste du catalogue. Sans indicateur, sans seuil ou sans trace, le contrôle est \`not_assessed\`. \`scope_note\` dit d'où vient le statut.

Limité à 10 appels par heure et par organisation. Chaque appel est journalisé (\`evidence.exported\`) et notifié aux webhooks abonnés.`,
        tags: ["Compliance", "SIEM"],
        parameters: [
          {
            name: "framework",
            in: "query",
            required: true,
            schema: { type: "string", enum: SUPPORTED_FRAMEWORKS },
          },
          {
            name: "format",
            in: "query",
            schema: {
              type: "string",
              enum: [
                "ciso-assistant-v1",
                "oscal-v1",
                "splunk-cim-v1",
                "sentinel-cef-v1",
                "raw",
              ],
              default: "ciso-assistant-v1",
            },
          },
          {
            name: "controls",
            in: "query",
            description:
              "Références de contrôles séparées par des virgules : seuls ces contrôles sont rendus.",
            schema: { type: "string", example: "A.6.3,A.5.24" },
          },
        ],
        responses: {
          "200": {
            description: "OK. Le type de contenu dépend de `format`.",
            content: {
              "application/json": {
                schema: {
                  oneOf: [ref("EvidenceBundle"), ref("EvidenceRaw")],
                },
              },
              "application/oscal+json": {
                schema: {
                  type: "object",
                  description:
                    "Document OSCAL Assessment Results, valide au schéma JSON du modèle 1.1.2. Il n'existe pas de plan d'évaluation au format OSCAL : `import-ap` désigne la ressource de `back-matter` qui décrit la méthode.",
                  additionalProperties: true,
                },
              },
              "application/x-ndjson": {
                schema: {
                  type: "string",
                  description: "Un objet JSON par ligne.",
                },
              },
              "text/plain": {
                schema: {
                  type: "string",
                  description: "Une ligne CEF par contrôle.",
                },
              },
            },
          },
          "400": erreur(
            "Paramètre absent ou refusé : `missing_parameter`, `unsupported_framework`, `unsupported_format`.",
          ),
          ...ERREURS_CLE,
          "404": erreur("`tenant_not_found`."),
          "429": erreur("Plus de 10 appels dans l'heure : `rate_limited`."),
        },
      },
    },
    "/team-module-performance": {
      get: {
        summary: "Résultats d'une équipe sur une saison",
        description:
          "Taux de complétion et résultats de quiz des comptes d'apprenant actifs sur une saison, pour toute l'organisation ou pour un groupe. Les personnes en échec sont pseudonymisées. Limité à 30 appels par heure et par organisation.",
        tags: ["Progress"],
        parameters: [
          {
            name: "module",
            in: "query",
            required: true,
            description: "Slug de la saison.",
            schema: { type: "string", example: "mots-de-passe" },
          },
          {
            name: "team",
            in: "query",
            description: "Slug d'un groupe de l'organisation.",
            schema: { type: "string", example: "compta" },
          },
        ],
        responses: {
          "200": {
            description: "OK",
            content: json(ref("TeamModulePerformance")),
          },
          "400": erreur("`module` absent : `missing_parameter`."),
          ...ERREURS_CLE,
          "404": erreur(
            "Saison ou groupe inconnu : `module_not_found`, `team_not_found`.",
          ),
          "429": erreur("Plus de 30 appels dans l'heure : `rate_limited`."),
        },
      },
    },
    "/recommend-modules": {
      get: {
        summary: "Saisons recommandées face à une menace",
        description:
          "Classe les saisons du catalogue les plus pertinentes pour une menace décrite en quelques mots. La route y cherche des mots-clés (`phishing`, `ransomware`, `whaling`, `password`…) ; quand aucun ne correspond, la liste est vide et `meta.note` le dit.",
        tags: ["Content"],
        parameters: [
          {
            name: "threat",
            in: "query",
            description: "La menace. Obligatoire, sauf si `q` est fourni.",
            schema: { type: "string", example: "phishing" },
          },
          {
            name: "q",
            in: "query",
            description: "Autre nom de `threat`, lu quand `threat` est absent.",
            schema: chaine,
          },
          {
            name: "limit",
            in: "query",
            schema: { type: "integer", default: 5, minimum: 1, maximum: 20 },
          },
        ],
        responses: {
          "200": {
            description: "OK",
            content: json(ref("ModuleRecommendations")),
          },
          "400": erreur("Ni `threat` ni `q` : `missing_parameter`."),
          ...ERREURS_CLE,
        },
      },
    },
    "/dpo-export": {
      get: {
        summary: "Export RGPD pour les outils de conformité",
        description:
          "Instantané des preuves RGPD de l'organisation : compteurs sur 90 jours, demandes d'effacement, activité récente, sensibilisation. Il contient des adresses de personnes : il est destiné au délégué à la protection des données. Limité à 10 appels par heure et par organisation ; chaque appel est journalisé.",
        tags: ["Compliance"],
        responses: {
          "200": { description: "OK", content: json(ref("DpoExport")) },
          ...ERREURS_CLE,
          "403": erreur("Offre sans export DPO : `plan_not_authorized`."),
          "404": erreur("`tenant_not_found`."),
          "429": erreur(
            "Plus de 10 appels dans l'heure : `rate_limit_exceeded`.",
          ),
        },
      },
    },
    "/openapi.json": {
      get: {
        summary: "Cette spécification",
        description: "Document OpenAPI 3.0, public, sans clé.",
        tags: ["Meta"],
        security: [],
        responses: {
          "200": {
            description: "OK",
            content: json({ type: "object", additionalProperties: true }),
          },
        },
      },
    },
    // Hors /api/v1 : la boucle fermee vit sous /api/integrations, comme le
    // manifeste Outlook. Le `servers` de chemin surcharge la base v1.
    "/integrations/edr-trigger": {
      servers: [{ url: `${APP_URL}/api` }],
      post: {
        summary:
          "Boucle fermée : une menace réelle déclenche une formation ciblée",
        description: `Un outil de détection (filtre mail, EDR, SIEM) signale qu'une menace a atteint des personnes de l'organisation. Humanix résout la menace en une saison, assigne le premier épisode aux personnes concernées et les prévient dans l'heure.

- Idempotent : \`external_id\` ou empreinte du contenu ; un rejeu répond 200 sans second effet.
- Plafonné : une personne ne reçoit pas deux fois la même saison en 7 jours, ni plus de deux déclenchements.
- \`dry_run\` calcule le plan sans rien écrire.
- La réponse ne contient jamais d'adresse.

Documentation : docs/BOUCLE-FERMEE.md.`,
        tags: ["Integrations"],
        parameters: [
          {
            name: "dry_run",
            in: "query",
            description: "`1` équivaut au champ `dry_run` du corps.",
            schema: { type: "string", enum: ["1"] },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["source", "logins", "reason"],
                properties: {
                  source: {
                    type: "string",
                    maxLength: 40,
                    example: "mailinblack",
                  },
                  logins: {
                    type: "array",
                    items: { type: "string", format: "email" },
                    minItems: 1,
                    maxItems: 500,
                  },
                  reason: { type: "string", maxLength: 2000 },
                  trigger_module: {
                    type: "string",
                    nullable: true,
                    description:
                      "Slug de saison suggéré. Ignoré s'il n'est pas publié.",
                  },
                  subject: { type: "string", nullable: true, maxLength: 500 },
                  from_address: {
                    type: "string",
                    nullable: true,
                    maxLength: 320,
                  },
                  verdict: { type: "string", nullable: true, maxLength: 80 },
                  external_id: {
                    type: "string",
                    nullable: true,
                    maxLength: 200,
                  },
                  dry_run: { type: "boolean" },
                },
              },
            },
          },
        },
        responses: {
          "202": {
            description: "Déclencheur traité",
            content: json(ref("TriggerResult")),
          },
          "200": {
            description: "Rejeu d'un déclencheur déjà traité, aucun effet",
            content: json(ref("TriggerResult")),
          },
          "400": erreur(
            "Corps illisible ou invalide : `invalid_json`, `invalid_body`.",
          ),
          ...ERREURS_CLE,
          "429": erreur(
            "Plus de 60 déclencheurs par heure pour cette clé : `rate_limited`.",
          ),
        },
      },
    },
  },
  tags: [
    { name: "Users", description: "Comptes de l'organisation." },
    { name: "Progress", description: "Avancement pédagogique." },
    { name: "Content", description: "Catalogue des saisons et épisodes." },
    {
      name: "Compliance",
      description: "Conformité réglementaire (NIS2, RGPD, ISO 27001).",
    },
    {
      name: "SIEM",
      description: "Formats pour SIEM (Splunk, Sentinel, QRadar, Sekoia).",
    },
    {
      name: "Integrations",
      description: "Points d'entrée appelés par des outils tiers.",
    },
    { name: "Meta", description: "La documentation elle-même." },
  ],
};

export type OpenApiSpec = typeof OPENAPI_SPEC;
