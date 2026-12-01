// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Exemples montres par la page /integrations/api : une requete et la reponse
// qu'elle rend.
//
// Ils vivent ici, hors de la page, pour que lib/openapi/spec.test.ts les
// valide contre la specification, elle-meme validee contre les routes. La
// page d'avant montrait des reponses qu'aucune route n'a jamais rendues
// ({ users, total }, un riskScore, un score « par referentiel »).
//
// Chaque reponse est celle de la PREMIERE requete de son exemple. Les valeurs
// sont fictives ; la forme est celle que rend le code.

export type ExempleApi = {
  /** Chemin de la specification, sous /api/v1. */
  path: string;
  /** Ce que l'exemple montre, en une phrase, sans balisage. */
  description: string;
  /** Chaines de requete ; la premiere est celle dont on montre la reponse. */
  requetes: { titre?: string; requete: string }[];
  reponse: unknown;
};

const ORGANISATION = "cmf2k0x9a0000organisation";
const BASE = "https://humanix-academie.fr";

export const EXEMPLES_API: ExempleApi[] = [
  {
    path: "/users",
    description:
      "Les comptes de l'organisation, actifs ou non. Pour le provisionnement, préférer SCIM (/scim/v2/Users).",
    requetes: [{ requete: "?limit=50" }],
    reponse: {
      data: [
        {
          id: "cmf2k1b7c0001compte",
          email: "camille.martin@acme.example",
          name: "Camille Martin",
          role: "LEARNER",
          service: "Comptabilité",
          isActive: true,
          level: 3,
          coins: 145,
          createdAt: "2026-01-05T09:00:00.000Z",
        },
      ],
      meta: { count: 1, tenantId: ORGANISATION },
    },
  },
  {
    path: "/progress",
    description:
      "Une ligne par personne et par épisode, 500 au plus. Filtres : status et userId.",
    requetes: [{ requete: "?status=COMPLETED" }],
    reponse: {
      data: [
        {
          id: "cmf2k3d1e0002progression",
          user: {
            id: "cmf2k1b7c0001compte",
            email: "camille.martin@acme.example",
            name: "Camille Martin",
            service: "Comptabilité",
          },
          saison: {
            id: "cmf2k2a4b0003saison",
            slug: "mots-de-passe-bases",
            title: "Mots de passe : les bases",
          },
          episode: {
            id: "cmf2k2a4b0004episode",
            slug: "01-longueur",
            title: "La longueur compte",
          },
          status: "COMPLETED",
          score: 120,
          bestScore: 130,
          quizScorePct: 90,
          bestQuizScorePct: 100,
          attempts: 2,
          startedAt: "2026-11-01T09:00:00.000Z",
          completedAt: "2026-11-02T09:12:40.000Z",
        },
      ],
      meta: { count: 1, tenantId: ORGANISATION },
    },
  },
  {
    path: "/saisons",
    description:
      "Les saisons publiées que l'organisation voit, leurs épisodes et leur réglage : activée, obligatoire, groupes prescrits.",
    requetes: [{ requete: "" }],
    reponse: {
      data: [
        {
          id: "cmf2k2a4b0003saison",
          slug: "mots-de-passe-bases",
          title: "Mots de passe : les bases",
          description:
            "Les 3 règles d'or pour protéger ses comptes : longueur, unicité, double authentification.",
          coverEmoji: "🔑",
          order: 1,
          isActive: true,
          isMandatory: true,
          groupes: ["compta"],
          episodes: [
            {
              id: "cmf2k2a4b0004episode",
              slug: "01-longueur",
              title: "La longueur compte",
              order: 1,
              durationMinutes: 5,
              xpReward: 50,
            },
          ],
        },
      ],
      meta: { count: 1, tenantId: ORGANISATION },
    },
  },
  {
    path: "/conformity-score",
    description:
      "Le score global de l'organisation. Il ne dépend d'aucun référentiel : pour l'état d'un référentiel, voir /evidence-export.",
    requetes: [{ requete: "" }],
    reponse: {
      data: {
        conformityScore: 63,
        activationRate: 80,
        totalSeats: 25,
        activatedSeats: 20,
        completedEpisodes: 310,
        totalEpisodes: 600,
        verdict: "CORRECT",
        computedAt: "2026-11-30T12:00:00.000Z",
      },
      meta: { tenantId: ORGANISATION },
    },
  },
  {
    path: "/evidence-export",
    description:
      "L'état des contrôles d'un référentiel et leurs preuves. JSON par défaut ; OSCAL, NDJSON Splunk ou CEF sur demande. Limité à 10 appels par heure.",
    requetes: [
      {
        titre: "Un contrôle de NIS2, en JSON",
        requete: "?framework=NIS2&controls=art-21-2-g",
      },
      {
        titre: "Splunk CIM (NDJSON, une ligne par contrôle)",
        requete: "?framework=ISO27001:2022&format=splunk-cim-v1",
      },
      {
        titre: "CEF pour Microsoft Sentinel, QRadar, Sekoia",
        requete: "?framework=NIS2&format=sentinel-cef-v1",
      },
    ],
    reponse: {
      version: "1.0",
      format: "ciso-assistant-v1",
      tenant: { id: ORGANISATION, name: "ACME SAS" },
      framework: {
        ref: "NIS2",
        title: "Directive (UE) 2022/2555 - NIS2",
        publisher: "Union Européenne",
        url: "https://eur-lex.europa.eu/eli/dir/2022/2555",
      },
      generated_at: "2026-11-30T12:00:00.000Z",
      summary: {
        total_controls: 5,
        assessed_controls: 1,
        compliant: 1,
        partial: 0,
        non_compliant: 0,
      },
      evidences: [
        {
          control_ref: "art-21-2-g",
          control_name:
            "Pratiques d'hygiène cybernétique de base et formation à la cybersécurité",
          category: "Mesures de gestion des risques",
          status: "compliant",
          score: 0.73,
          scope_note:
            "Article central pour Humanix - obligation explicite de formation cybersécurité.",
          artifacts: [
            {
              type: "metric",
              name: "Score de maturité cyber humaine",
              value: 73,
              unit: "%",
            },
            {
              type: "document",
              name: "Certificats individuels",
              url: `${BASE}/admin/utilisateurs`,
            },
          ],
        },
      ],
      out_of_scope: [
        {
          ref: "art-21-2-h",
          reason:
            "Cryptographie - configuration technique hors sensibilisation",
        },
      ],
      meta: {
        tenant_id: ORGANISATION,
        api_key_id: "cmf2k5f6g0005cle",
        humanix_version: "v1.0",
        docs: `${BASE}/integrations/ciso-assistant`,
      },
    },
  },
  {
    path: "/team-module-performance",
    description:
      "Complétion et résultats de quiz d'un groupe sur une saison. Les personnes en échec sont pseudonymisées : ni nom ni adresse. Limité à 30 appels par heure.",
    requetes: [{ requete: "?module=mots-de-passe-bases&team=compta" }],
    reponse: {
      module: {
        slug: "mots-de-passe-bases",
        title: "Mots de passe : les bases",
        totalEpisodes: 3,
        url: `${BASE}/admin/modules/cmf2k2a4b0003saison`,
      },
      group: { slug: "compta", name: "Comptabilité", memberCount: 8 },
      completion: { rate: 0.625, completedUsers: 5, totalUsers: 8 },
      quiz: {
        averagePct: 71.4,
        medianPct: 75,
        failingUsersCount: 1,
        failingThresholdPct: 60,
      },
      top_failing: [
        { pseudo: "6ca202c88e54", service: "Comptabilité", quizAvgPct: 48 },
      ],
      meta: {
        tenant_id: ORGANISATION,
        generated_at: "2026-11-30T12:00:00.000Z",
        privacy_note:
          "Utilisateurs pseudonymisés (SHA-256). Pas de PII brute exposée.",
      },
    },
  },
  {
    path: "/recommend-modules",
    description:
      "Les saisons les plus pertinentes face à une menace, à partir de mots-clés.",
    requetes: [{ requete: "?threat=phishing&limit=3" }],
    reponse: {
      query: "phishing",
      recommendations: [
        {
          slug: "phishing",
          title: "Phishing & ingénierie sociale",
          description:
            "Détecter mails, SMS et appels piégés en 5 secondes. Cas réels français.",
          emoji: "🎣",
          episodes_count: 6,
          relevance_score: 10,
          url: `${BASE}/apprendre/phishing`,
        },
      ],
      meta: {
        tenant_id: ORGANISATION,
        generated_at: "2026-11-30T12:00:00.000Z",
        query_tokens: ["phishing"],
      },
    },
  },
  {
    path: "/dpo-export",
    description:
      "L'instantané RGPD de l'organisation, pour un outil de conformité. Il contient des adresses de personnes. Limité à 10 appels par heure.",
    requetes: [{ requete: "" }],
    reponse: {
      schema_version: "1.0",
      generated_at: "2026-11-30T12:00:00.000Z",
      tenant: {
        id: ORGANISATION,
        name: "ACME SAS",
        plan: "pro",
        data_retention_days: 365,
      },
      rgpd_counters_90d: {
        DATA_ACCESSED: 4,
        DATA_EXPORTED: 1,
        DATA_ERASURE_REQUESTED: 1,
        DATA_ERASURE_COMPLETED: 0,
        CONSENT_GIVEN: 25,
        CONSENT_WITHDRAWN: 0,
      },
      erasure_queue: [
        {
          request_id: "cmf2k7h8i0006demande",
          user_email: "camille.martin@acme.example",
          requested_at: "2026-11-20T09:00:00.000Z",
          completed_at: null,
          days_pending: 10,
          overdue: false,
        },
      ],
      recent_activity_30d: [
        {
          id: "cmf2k7h8i0007journal",
          action: "DATA_EXPORTED",
          actor_email: "camille.martin@acme.example",
          target_label: "user:cmf2k1b7c0001compte",
          occurred_at: "2026-11-20T09:00:00.000Z",
          severity: "INFO",
        },
      ],
      rgpd_awareness: {
        season_slug: "dpo-quotidien",
        module_completion_rate: 0.78,
        users_with_certificate: 12,
      },
      links: {
        trust_center: `${BASE}/securite`,
        confidentiality_policy: `${BASE}/confidentialite`,
        dpa_template: `${BASE}/securite#rgpd`,
        admin_dpo_dashboard: `${BASE}/admin/dpo`,
      },
    },
  },
];
