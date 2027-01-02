// SPDX-License-Identifier: AGPL-3.0-or-later
// Mapping GRC : Humanix -> referentiels de conformite
// (ISO 27001, NIS2, RGPD, ANSSI HG, NIST CSF, Loi Sapin II Art. 17)
// Utilise par /api/v1/evidence-export et le connecteur CISO Assistant.
//
// Philosophie : un mapping est un *contrat stable* entre nos donnees internes
// et le langage des RSSI. On documente explicitement ce qu'on couvre, ce qu'on
// ne couvre pas, et comment on calcule un score par controle.
//
// Conformite et integrite : on ne doit JAMAIS surcoter un controle. Si on n'a
// pas la donnee, on retourne `not_assessed` plutot qu'un score arbitraire.

import { CATALOGUE_CHIFFRES } from "@/lib/catalogue-chiffres";

export type FrameworkRef =
  | "ISO27001:2022"
  | "NIS2"
  | "RGPD"
  | "ANSSI-HG"
  | "NIST-CSF"
  | "SAPIN2"
  | "SOC2";

export type ArtifactType =
  | "metric" // chiffre cle (taux, score, count)
  | "document" // pdf, json, csv telechargeable
  | "report" // rapport genere a la demande
  | "policy" // politique signee (Pack NIS2, DPA)
  | "event_log"; // extrait de la table Event

export type EvidenceStatus =
  | "compliant" // controle couvert + donnees a jour
  | "partial" // controle partiellement couvert
  | "non_compliant" // donnees insuffisantes pour le seuil
  | "not_assessed"; // hors scope Humanix

export type ArtifactSource = {
  type: ArtifactType;
  // Cle logique (resolue par l'endpoint en URL ou valeur)
  source:
    | "tenant_score" // score de maturite tenant calcule en live
    | "completion_rate" // taux de completion de TOUT le catalogue
    // Completion d'UNE saison (filter.saison), ou de quelques-uns de ses
    // modules (filter.modules, slugs separes par une virgule) :
    // - par les personnes a qui elle est prescrite, si le controle vise un
    //   public precis ;
    // - par toute l'organisation, s'il vise tous les utilisateurs.
    // Cf. lib/conformite/saison-prescrite.ts.
    | "saison_prescrite"
    | "saison_tous"
    | "suivi_par_groupe" // matrice groupes x saisons, export nominatif CSV
    | "phishing_report_rate" // taux de signalement phishing
    | "user_certificates" // certificats individuels (lien bulk)
    | "pack_nis2_pdf" // export Pack NIS2 du tenant
    // Deux pieces que Humanix ne produit pas : elles ne valent preuve que
    // si l'organisation en a laisse une trace (cf. lib/conformite/preuves.ts).
    | "registre_traitements_pdf" // registre RGPD art. 30, tenu par l'organisation
    | "dpa_pdf" // contrat de sous-traitance art. 28, accepte avec les CGV
    | "audit_trail" // logs Event filtres
    // Comptes actifs qui ont une authentification forte
    // (lib/conformite/authentification-forte.ts).
    | "strong_auth_rate"
    | "incident_procedure" // procedure incident du Pack NIS2
    | "compliance_report"; // rapport conformite genere a la demande (Sapin II / NIS2 / etc.)
  // Description humaine pour l'auditeur
  label: string;
  // Filtres optionnels (ex : module slug, type d'evenement). Celui d'un
  // indicateur doit etre lu par resolveMetricValue (lib/grc-metrics.ts) : un
  // filtre ignore donne un chiffre qui n'est pas celui du libelle.
  filter?: Record<string, string | number | boolean>;
};

export type ControlMapping = {
  ref: string; // identifiant referentiel (ex: A.6.3, art-21-2-i)
  name: string; // titre du controle dans le referentiel
  category?: string; // chapitre/famille
  artifacts: ArtifactSource[]; // sources de preuves
  // Seuil au-dessus duquel le controle est considere "compliant"
  // Calcule sur le 1er artifact de type "metric".
  thresholdCompliant?: number; // ex: 0.7 -> 70% completion
  thresholdPartial?: number; // ex: 0.4
  // Note pour l'auditeur (ce qu'on couvre, ce qu'on ne couvre pas)
  scopeNote?: string;
};

export type FrameworkMapping = {
  ref: FrameworkRef;
  title: string;
  publisher: string;
  url: string;
  controls: ControlMapping[];
  // Controles hors scope explicitement (transparence)
  outOfScope: { ref: string; reason: string }[];
};

// ---------------------------------------------------------------------------
// ISO 27001:2022 (Annexe A)
// ---------------------------------------------------------------------------

const ISO_27001_2022: FrameworkMapping = {
  ref: "ISO27001:2022",
  title: "ISO/IEC 27001:2022 - Annexe A",
  publisher: "ISO",
  url: "https://www.iso.org/standard/27001",
  controls: [
    {
      ref: "A.5.1",
      name: "Politiques de sécurité de l'information",
      category: "Contrôles organisationnels",
      artifacts: [
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Politique cybersécurité (Pack NIS2)",
        },
        {
          type: "policy",
          source: "dpa_pdf",
          label: "Contrat de sous-traitance DPA",
        },
      ],
      scopeNote:
        "Humanix fournit la politique générale via le Pack NIS2. Les politiques techniques spécifiques restent à la charge du client.",
    },
    {
      ref: "A.5.24",
      name: "Planification et préparation des incidents de sécurité",
      category: "Contrôles organisationnels",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label: "Procédure de réponse à incident (Pack NIS2)",
        },
      ],
    },
    {
      ref: "A.6.3",
      name: "Sensibilisation, formation et entraînement à la sécurité",
      category: "Contrôles relatifs aux personnes",
      artifacts: [
        {
          type: "metric",
          source: "tenant_score",
          label: "Score de maturité cyber humaine du tenant",
        },
        {
          type: "metric",
          source: "completion_rate",
          label: "Taux de complétion sensibilisation",
        },
        {
          type: "document",
          source: "user_certificates",
          label: "Certificats individuels utilisateurs",
        },
        {
          type: "report",
          source: "audit_trail",
          label: "Rapport sensibilisation périodique",
          filter: { type: "episode.completed" },
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote: "Coeur de mission Humanix - couverture forte.",
    },
    {
      ref: "A.6.6",
      name: "Engagements de confidentialité ou de non-divulgation",
      category: "Contrôles relatifs aux personnes",
      artifacts: [
        {
          type: "policy",
          source: "dpa_pdf",
          label: "Contrat de sous-traitance (DPA) accepté avec les CGV",
        },
      ],
    },
    {
      ref: "A.6.8",
      name: "Signalement des événements de sécurité de l'information",
      category: "Contrôles relatifs aux personnes",
      artifacts: [
        {
          type: "metric",
          source: "phishing_report_rate",
          label: "Taux de signalement phishing",
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs événements signalement",
          filter: { type: "phishing.report" },
        },
      ],
      thresholdCompliant: 0.5,
      thresholdPartial: 0.2,
    },
    {
      ref: "A.7.7",
      name: "Bureau et écran propres",
      category: "Contrôles physiques",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Le bureau vide (saison Accès physiques & cartes)",
          filter: { saison: "acces-physiques", modules: "04-bureau-vide" },
        },
      ],
      // Memes seuils que A.6.3. L'ancien (0.5, sans palier) valait pour un
      // indicateur binaire : module deploye ou non.
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote:
        "Humanix couvre uniquement le volet sensibilisation. Les règles de bureau et d'écran propres et le verrouillage automatique des postes restent à la charge de l'organisation.",
    },
    {
      ref: "A.8.7",
      name: "Protection contre les logiciels malveillants",
      category: "Contrôles technologiques",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label: "Taux de complétion de la saison Ransomware & extorsion",
          filter: { saison: "ransomware" },
        },
      ],
      scopeNote:
        "Humanix couvre uniquement le volet sensibilisation. La protection technique (EDR, AV) reste hors scope.",
    },
  ],
  outOfScope: [
    {
      ref: "A.8.1",
      reason: "Équipements terminaux - hors scope sensibilisation",
    },
    {
      ref: "A.8.16",
      reason: "Surveillance réseau - outils techniques GRC requis",
    },
    {
      ref: "A.8.23",
      reason: "Filtrage Web - outils techniques tiers (proxy, DNS)",
    },
  ],
};

// ---------------------------------------------------------------------------
// NIS2 (Directive UE 2022/2555)
// ---------------------------------------------------------------------------

const NIS2: FrameworkMapping = {
  ref: "NIS2",
  title: "Directive (UE) 2022/2555 - NIS2",
  publisher: "Union Européenne",
  url: "https://eur-lex.europa.eu/eli/dir/2022/2555",
  controls: [
    {
      ref: "art-21-2-a",
      name: "Politiques relatives à l'analyse des risques et à la sécurité des SI",
      category: "Mesures de gestion des risques",
      artifacts: [
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Pack NIS2 - politique cybersécurité",
        },
        { type: "policy", source: "dpa_pdf", label: "DPA art. 28 RGPD" },
      ],
    },
    {
      ref: "art-21-2-b",
      name: "Gestion des incidents",
      category: "Mesures de gestion des risques",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label: "Procédure incident Pack NIS2",
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs incidents détectés",
          filter: { type: "incident.declared" },
        },
      ],
    },
    {
      ref: "art-21-2-g",
      name: "Pratiques d'hygiène cybernétique de base et formation à la cybersécurité",
      category: "Mesures de gestion des risques",
      artifacts: [
        {
          type: "metric",
          source: "tenant_score",
          label: "Score de maturité cyber humaine",
        },
        {
          type: "metric",
          source: "completion_rate",
          label: "Taux de complétion sensibilisation",
        },
        {
          type: "document",
          source: "user_certificates",
          label: "Certificats individuels",
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote:
        "Article central pour Humanix - obligation explicite de formation cybersécurité.",
    },
    {
      ref: "art-21-2-i",
      name: "Politiques en matière de ressources humaines / Sécurité du personnel",
      category: "Mesures de gestion des risques",
      artifacts: [
        {
          type: "document",
          source: "registre_traitements_pdf",
          label: "Registre des traitements de l'organisation (parcours RGPD)",
        },
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion du module Construire un onboarding cyber (saison Cyber pour les RH)",
          filter: { saison: "cyber-rh", modules: "01-onboarding-cyber" },
        },
      ],
    },
    {
      ref: "art-23",
      name: "Notification d'incidents (24h / 72h / 1 mois)",
      category: "Obligation de notification",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label: "Procédure de notification (Pack NIS2)",
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs notification incidents",
          filter: { type: "incident.notified" },
        },
      ],
    },
  ],
  outOfScope: [
    {
      ref: "art-21-2-c",
      reason:
        "Continuité des activités - DRP/BCP technique hors scope sensibilisation",
    },
    {
      ref: "art-21-2-d",
      reason: "Sécurité chaîne d'approvisionnement - outils SCRM tiers",
    },
    {
      ref: "art-21-2-h",
      reason: "Cryptographie - configuration technique hors sensibilisation",
    },
  ],
};

// ---------------------------------------------------------------------------
// RGPD
// ---------------------------------------------------------------------------

const RGPD: FrameworkMapping = {
  ref: "RGPD",
  title: "Règlement (UE) 2016/679 - Protection des données",
  publisher: "Union Européenne",
  url: "https://eur-lex.europa.eu/eli/reg/2016/679",
  controls: [
    {
      ref: "art-5",
      name: "Principes relatifs au traitement des données à caractère personnel",
      category: "Principes",
      artifacts: [
        {
          type: "document",
          source: "registre_traitements_pdf",
          label: "Registre des traitements art. 30",
        },
      ],
    },
    {
      ref: "art-25",
      name: "Protection des données dès la conception et par défaut",
      category: "Obligations responsable de traitement",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Audit sécurité public Humanix v1.0",
          filter: { type: "evidence.audit_security" },
        },
      ],
    },
    {
      ref: "art-28",
      name: "Sous-traitant",
      category: "Relations contractuelles",
      artifacts: [
        {
          type: "policy",
          source: "dpa_pdf",
          label: "Contrat de sous-traitance (DPA) avec Humanix",
        },
      ],
    },
    {
      ref: "art-30",
      name: "Registre des activités de traitement",
      category: "Documentation",
      artifacts: [
        {
          type: "document",
          source: "registre_traitements_pdf",
          label:
            "Registre des traitements tenu par l'organisation (parcours RGPD)",
        },
      ],
    },
    {
      ref: "art-32",
      name: "Sécurité du traitement",
      category: "Obligations responsable de traitement",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Rapport audit sécurité Humanix",
          filter: { type: "evidence.audit_security" },
        },
        {
          type: "metric",
          source: "tenant_score",
          label: "Score de maturité humaine (couche organisationnelle)",
        },
      ],
    },
    {
      ref: "art-33",
      name: "Notification d'une violation de données à caractère personnel",
      category: "Obligations en cas de violation",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label: "Procédure violation 72h (Pack NIS2)",
        },
      ],
    },
    {
      ref: "art-39",
      name: "Missions du délégué à la protection des données",
      category: "DPO",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion de la saison Données sensibles & RGPD au quotidien",
          filter: { saison: "donnees-sensibles" },
        },
      ],
    },
  ],
  outOfScope: [
    {
      ref: "art-44-50",
      reason: "Transferts hors UE - non applicable (Humanix 100% France/UE)",
    },
  ],
};

// ---------------------------------------------------------------------------
// ANSSI - Guide d'hygiene informatique (renforcee)
// ---------------------------------------------------------------------------

// ANSSI - Guide d'hygiene informatique v2 (42 mesures, edition 2017)
// Reference : https://cyber.gouv.fr/publications/guide-dhygiene-informatique
//
// COUVERTURE DOUBLE pour Humanix :
//   1. PEDAGOGIQUE (axe principal) : modules MDX qui sensibilisent les utilisateurs
//      aux mesures qui concernent leur poste de travail. Mesure par la
//      completion de la saison ou des modules qui en traitent : `saison_tous`
//      si la mesure vise tous les utilisateurs, `saison_prescrite` si elle vise
//      l'equipe qui administre le SI ou les ressources humaines.
//   2. PLATEFORME (axe complementaire) : conformite de la plateforme Humanix
//      elle-meme aux mesures (ex: M7 inventaire prives via /superadmin/admins-by-tenant,
//      M14 hash scrypt, M36 audit_trail, M37 backup self-host age, etc.).
//      Mesure par presence d'artifacts internes (audit_trail filtre, policy interne).
//      Ce que la plateforme permet ne dit pas ce que l'organisation en fait :
//      M11 (comptes nominatifs) et M12 (bons droits) restent « non evalues »,
//      et M16 compte les comptes qui ont vraiment une authentification forte.
//
// Jusqu'en decembre 2026, six de ces mesures cherchaient un module marketplace
// qui n'existe pas, et M11, M12 et M16 affichaient le score de maturite sous un
// autre libelle.
//
// HORS SCOPE assume : mesures qui ne dependent QUE de la config reseau / postes
// du client (M9 limiter Internet, M19 outil gestion centralisee parc, M20
// pare-feu local, M22 segmentation, M25 passerelle Internet). Elles gardent leur
// ligne dans `controls`, sans artefact : sortie de la grille, une preuve deja
// poussee vers CISO Assistant n'y serait plus jamais corrigee.
const ANSSI_HG: FrameworkMapping = {
  ref: "ANSSI-HG",
  title: "ANSSI - Guide d'hygiène informatique (v2, 42 mesures)",
  publisher: "ANSSI",
  url: "https://cyber.gouv.fr/publications/guide-dhygiene-informatique",
  controls: [
    // -------------------------------------------------------------------------
    // I. Sensibiliser et former
    // -------------------------------------------------------------------------
    {
      ref: "M1",
      name: "Former les équipes opérationnelles à la sécurité des systèmes d'information",
      category: "I. Sensibiliser et former",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion de la saison Sécuriser l'administration du SI",
          filter: { saison: "securiser-administration-si" },
        },
        {
          type: "metric",
          source: "saison_prescrite",
          label: "Taux de complétion de la saison Cyber pour les développeurs",
          filter: { saison: "cyber-dev" },
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote:
        "La saison Cyber pour les développeurs est mesurée à part, pour information.",
    },
    {
      ref: "M2",
      name: "Sensibiliser les utilisateurs aux bonnes pratiques élémentaires de sécurité informatique",
      category: "I. Sensibiliser et former",
      artifacts: [
        {
          type: "metric",
          source: "tenant_score",
          label: "Score de maturité cyber humaine du tenant",
        },
        {
          type: "metric",
          source: "completion_rate",
          label: "Taux de complétion de tout le catalogue",
        },
        {
          type: "document",
          source: "user_certificates",
          label: "Certificats individuels (preuve formation)",
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote: `MESURE PHARE HUMANIX. ${CATALOGUE_CHIFFRES.saisons} saisons / ${CATALOGUE_CHIFFRES.modules} modules couvrent l'ensemble des bonnes pratiques (phishing, mots de passe, données sensibles, mobilité, etc.).`,
    },

    // -------------------------------------------------------------------------
    // II. Connaitre le systeme d'information
    // -------------------------------------------------------------------------
    {
      ref: "M3",
      name: "Maîtriser les risques de l'infogérance",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "policy",
          source: "dpa_pdf",
          label: "Contrat de sous-traitance DPA (art. 28 RGPD)",
        },
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Pack NIS2 - clauses sécurité prestataires",
        },
      ],
      scopeNote:
        "Humanix fournit le DPA et les clauses sécurité type pour encadrer les prestataires du client.",
    },
    {
      ref: "M4",
      name: "Identifier les informations et serveurs les plus sensibles et maintenir un schéma du réseau",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion du module Connaître son SI (saison Les mesures d'hygiène ANSSI)",
          filter: { saison: "hygiene-anssi", modules: "01-connaitre-si" },
        },
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion de la saison Données sensibles & RGPD au quotidien",
          filter: { saison: "donnees-sensibles" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
      scopeNote:
        "Côté sensibilisation : pourquoi et comment tenir l'inventaire du SI. La liste des informations et des serveurs sensibles et le schéma du réseau restent à établir par l'organisation.",
    },
    {
      ref: "M5",
      name: "Disposer d'une cartographie précise de l'installation informatique et la maintenir à jour",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Cartographie technique Humanix (architecture.md interne)",
          filter: { type: "evidence.architecture_map" },
        },
      ],
      scopeNote:
        "Couvert pour la plateforme Humanix (architecture.md, schéma souverain Scaleway). Côté client : hors scope plateforme, mais Humanix sensibilise via saison cyber-dirigeants.",
    },
    {
      ref: "M6",
      name: "Maîtriser les flux et accès aux composants tiers (cartographie applicative)",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Inventaire dépendances + Stack EOL tracking (interne)",
          filter: { type: "evidence.stack_eol" },
        },
      ],
      scopeNote:
        "Plateforme Humanix : doc STACK_EOL_TRACKING.md interne (dépendances Next.js, Prisma, Node, HAProxy, Scaleway). Client : hors scope plateforme.",
    },
    {
      ref: "M7",
      name: "Disposer d'un inventaire exhaustif des comptes privilégiés et le maintenir à jour",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "report",
          source: "audit_trail",
          label:
            "Inventaire comptes privilégiés (/superadmin/admins-by-tenant)",
          filter: { role: "ADMIN_RSSI_SUPERADMIN" },
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Journal des changements de rôle + memberships croisées",
          filter: { type: "USER_ROLE_CHANGED" },
        },
      ],
      thresholdCompliant: 0.95,
      scopeNote:
        "★ COUVERT NATIVEMENT. Page /superadmin/admins-by-tenant liste tous comptes ADMIN/RSSI/SUPERADMIN par tenant + TenantMembership croisées. Export CSV pour audit annuel. Tout changement de rôle audité (table Event, rétention 1 an).",
    },
    {
      ref: "M8",
      name: "Rédiger des procédures d'arrivée et de départ des utilisateurs (privilèges, droits, matériels, secrets)",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion des modules sur l'arrivée et le départ (saison Cyber pour les RH)",
          filter: {
            saison: "cyber-rh",
            modules: "01-onboarding-cyber,02-offboarding",
          },
        },
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Le départ de l'entreprise : que faire des données ? (saison BYOD)",
          filter: {
            saison: "byod-perso-pro",
            modules: "06-depart-entreprise-donnees",
          },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M9",
      name: "Limiter le nombre d'accès Internet de l'entreprise au strict nécessaire",
      category: "II. Connaître le SI",
      artifacts: [],
      scopeNote:
        "Hors scope Humanix : dépend de l'architecture réseau client (firewalls, proxy DNS, etc.).",
    },
    {
      ref: "M10",
      name: "Interdire la connexion d'équipements personnels au système d'information de l'entité",
      category: "II. Connaître le SI",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion de la saison BYOD : la frontière vie pro / vie perso",
          filter: { saison: "byod-perso-pro" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },

    // -------------------------------------------------------------------------
    // III. Authentifier et controler les acces
    // -------------------------------------------------------------------------
    {
      ref: "M11",
      name: "Identifier chaque individu accédant au système par un identifiant nominatif",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Journal d'audit, avec le compte qui agit",
        },
      ],
      scopeNote:
        "★ Côté plateforme : une adresse e-mail n'ouvre qu'un seul compte, et le journal d'audit enregistre le compte qui agit. Humanix ne voit pas si plusieurs personnes se partagent un compte ou une adresse générique : c'est à vérifier dans la liste des utilisateurs.",
    },
    {
      ref: "M12",
      name: "Attribuer les bons droits sur les ressources sensibles du SI",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Journal des changements de rôle",
          filter: { type: "USER_ROLE_CHANGED" },
        },
      ],
      scopeNote:
        "★ Côté plateforme : cinq rôles (LEARNER < MANAGER < RSSI < ADMIN < SUPERADMIN). Un rôle ne modifie que les comptes de rang inférieur au sien, et chaque changement de rôle est inscrit au journal d'audit. Humanix ne voit pas les droits accordés sur les autres ressources sensibles de l'organisation.",
    },
    {
      ref: "M13",
      name: "Définir et vérifier des règles de choix et de dimensionnement des mots de passe",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion de la saison Mots de passe & double authentification",
          filter: { saison: "mots-de-passe" },
        },
        {
          type: "document",
          source: "audit_trail",
          label: "Politique MDP appliquée côté plateforme (lib/password.ts)",
          filter: { type: "evidence.password_policy" },
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
      scopeNote:
        "Plateforme : lib/password.ts impose min 12 caractères, dérivation scrypt.",
    },
    {
      ref: "M14",
      name: "Protéger les mots de passe stockés sur les systèmes",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Hash scrypt RFC 7914 (N=2^15, r=8, p=1, sel 32B aleatoire)",
          filter: { type: "evidence.password_hash" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. lib/password.ts utilise scrypt (RFC 7914), paramètres conformes recommandations CNIL/ANSSI. Aucun mot de passe en clair, jamais.",
    },
    {
      ref: "M15",
      name: "Changer les éléments d'authentification par défaut sur les équipements et services",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Le mot de passe d'usine (saison Objets connectés & maison)",
          filter: { saison: "iot-maison", modules: "03-mdp-par-defaut" },
        },
        {
          type: "document",
          source: "audit_trail",
          label: "Procédure rotation secrets Humanix (interne)",
          filter: { type: "evidence.secret_rotation" },
        },
      ],
      scopeNote:
        "Plateforme : rotation AUTH_SECRET / clés signature / DB credentials via procédure interne. Pédagogique : le module porte sur les objets connectés ; changer les mots de passe d'usine des équipements et services de l'organisation reste à sa charge.",
    },
    {
      ref: "M16",
      name: "Privilégier lorsque c'est possible une authentification forte",
      category: "III. Authentifier et contrôler les accès",
      artifacts: [
        {
          type: "metric",
          source: "strong_auth_rate",
          label:
            "Taux de comptes actifs avec une authentification forte (mot de passe et code TOTP, ou clé d'accès)",
        },
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion des modules La double authentification et Les passkeys (saison Mots de passe)",
          filter: {
            saison: "mots-de-passe",
            modules: "02-double-auth,06-passkeys",
          },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
      scopeNote:
        "★ Côté plateforme : code TOTP (RFC 6238) et clés d'accès WebAuthn FIDO2 proposés à tous les comptes, clé exigée pour la console super-admin de Humanix.",
    },

    // -------------------------------------------------------------------------
    // IV. Securiser les postes
    // -------------------------------------------------------------------------
    {
      ref: "M17",
      name: "Mettre en place un niveau de sécurité minimal sur l'ensemble du parc informatique",
      category: "IV. Sécuriser les postes",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Postes & mises à jour (saison Les mesures d'hygiène ANSSI)",
          filter: { saison: "hygiene-anssi", modules: "03-postes-maj" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
      scopeNote:
        "Côté sensibilisation utilisateur. Mise en oeuvre technique (durcissement OS, AV, EDR) reste côté client.",
    },
    {
      ref: "M18",
      name: "Se protéger des menaces relatives à l'utilisation de supports amovibles",
      category: "IV. Sécuriser les postes",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module La clé USB trouvée sur le parking (saison USB, cloud & stockage de données)",
          filter: { saison: "stockage-cloud", modules: "01-cle-usb-trouvee" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M19",
      name: "Utiliser un outil de gestion centralisée pour homogénéiser les politiques de sécurité",
      category: "IV. Sécuriser les postes",
      artifacts: [],
      scopeNote:
        "Hors scope Humanix : dépend de l'outillage SI client (MDM, GPO, Ansible, Jamf, etc.).",
    },
    {
      ref: "M20",
      name: "Activer et configurer le pare-feu local des postes de travail",
      category: "IV. Sécuriser les postes",
      artifacts: [],
      scopeNote:
        "Hors scope Humanix : le pare-feu des postes se règle avec l'outillage du client (GPO, MDM, etc.), et aucun module n'en traite.",
    },
    {
      ref: "M21",
      name: "Chiffrer les données sensibles, en particulier sur le matériel potentiellement perdable",
      category: "IV. Sécuriser les postes",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Chiffrer un fichier sensible (saison USB, cloud & stockage de données)",
          filter: { saison: "stockage-cloud", modules: "04-chiffrer-fichiers" },
        },
      ],
      thresholdCompliant: 0.5,
      thresholdPartial: 0.2,
    },

    // -------------------------------------------------------------------------
    // V. Securiser le reseau
    // -------------------------------------------------------------------------
    {
      ref: "M22",
      name: "Segmenter le réseau et mettre en place un cloisonnement entre les zones",
      category: "V. Sécuriser le réseau",
      artifacts: [],
      scopeNote:
        "Hors scope Humanix : dépend de la topologie réseau client (VLANs, micro-segmentation, etc.).",
    },
    {
      ref: "M23",
      name: "S'assurer de la sécurité des réseaux d'accès Wi-Fi et de la séparation des usages",
      category: "V. Sécuriser le réseau",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label: "Taux de complétion de la saison Wi-Fi & connexions douteuses",
          filter: { saison: "wifi-reseaux" },
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Campagnes quishing IA (SSID Wi-Fi personnalisé)",
          filter: { type: "quishing.campaign_completed" },
        },
      ],
      thresholdCompliant: 0.5,
      thresholdPartial: 0.2,
    },
    {
      ref: "M24",
      name: "Utiliser des protocoles réseaux sécurisés dès qu'ils existent",
      category: "V. Sécuriser le réseau",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Le cadenas qui rassure à tort (saison Naviguer sans se faire avoir)",
          filter: { saison: "navigation-web", modules: "01-https-cadenas" },
        },
        {
          type: "document",
          source: "audit_trail",
          label: "TLS 1.3 only sur humanix-academie.fr (test SSLLabs A+)",
          filter: { type: "evidence.tls_audit" },
        },
      ],
      scopeNote:
        "Plateforme : HTTPS partout, HSTS preload, TLS 1.3 (Triple A+ Mozilla Observatory).",
    },
    {
      ref: "M25",
      name: "Mettre en place une passerelle d'accès sécurisé à Internet",
      category: "V. Sécuriser le réseau",
      artifacts: [],
      scopeNote:
        "Hors scope Humanix : dépend du SI client (proxy filtrant, NGFW, etc.).",
    },
    {
      ref: "M26",
      name: "Cloisonner les services visibles depuis Internet du reste du système",
      category: "V. Sécuriser le réseau",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Architecture Humanix : HAProxy bare-metal en frontal, app Next.js cloisonnée Docker",
          filter: { type: "evidence.network_segmentation" },
        },
      ],
      scopeNote:
        "Plateforme : reverse-proxy HAProxy en frontal (rate-limit, stick-table), backend Next.js isolé. Côté client : hors scope.",
    },

    // -------------------------------------------------------------------------
    // VI. Securiser l'administration
    // -------------------------------------------------------------------------
    {
      ref: "M27",
      name: "Interdire l'accès à Internet depuis les comptes ou équipements utilisés pour l'administration",
      category: "VI. Sécuriser l'administration",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion du module Le poste dédié à l'administration (saison Sécuriser l'administration du SI)",
          filter: {
            saison: "securiser-administration-si",
            modules: "01-poste-admin-dedie",
          },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M28",
      name: "Utiliser un réseau dédié et cloisonné pour l'administration du SI",
      category: "VI. Sécuriser l'administration",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion du module Cloisonner le réseau d'administration (saison Sécuriser l'administration du SI)",
          filter: {
            saison: "securiser-administration-si",
            modules: "04-cloisonnement-reseau-admin",
          },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M29",
      name: "Limiter au strict besoin les droits d'administration sur les postes de travail",
      category: "VI. Sécuriser l'administration",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion du module Revue trimestrielle des comptes privilégiés (saison Sécuriser l'administration du SI)",
          filter: {
            saison: "securiser-administration-si",
            modules: "06-audit-comptes-privilegies",
          },
        },
        {
          type: "event_log",
          source: "audit_trail",
          label:
            "Vérifications hiérarchie RBAC (canActOn, assertCanChangeRole)",
          filter: { type: "RBAC_HIERARCHY_VIOLATION_BLOCKED" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
      scopeNote: "Plateforme : hiérarchie RBAC stricte (cf. M12).",
    },

    // -------------------------------------------------------------------------
    // VII. Gerer le nomadisme
    // -------------------------------------------------------------------------
    {
      ref: "M30",
      name: "Prendre des mesures de sécurisation physique des terminaux mobiles",
      category: "VII. Gérer le nomadisme",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion des modules Mon laptop oublié dans le train et Le voisin de TGV qui regarde l'écran (saison Télétravail & nomadisme)",
          filter: {
            saison: "teletravail",
            modules: "02-laptop-train,06-shoulder-surfing",
          },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M31",
      name: "Chiffrer les données sensibles transmises par voie Internet",
      category: "VII. Gérer le nomadisme",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Chiffrer un fichier sensible (saison USB, cloud & stockage de données)",
          filter: { saison: "stockage-cloud", modules: "04-chiffrer-fichiers" },
        },
      ],
    },
    {
      ref: "M32",
      name: "Sécuriser la connexion réseau des postes utilisés en situation de nomadisme",
      category: "VII. Gérer le nomadisme",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion des modules Le Wi-Fi de la gare et VPN d'entreprise (saison Télétravail & nomadisme)",
          filter: { saison: "teletravail", modules: "01-wifi-gare,04-vpn" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },
    {
      ref: "M33",
      name: "Adopter des politiques de sécurité dédiées aux terminaux mobiles",
      category: "VII. Gérer le nomadisme",
      artifacts: [
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion de la saison BYOD : la frontière vie pro / vie perso",
          filter: { saison: "byod-perso-pro" },
        },
      ],
      thresholdCompliant: 0.6,
      thresholdPartial: 0.3,
    },

    // -------------------------------------------------------------------------
    // VIII. Maintenir le SI a jour
    // -------------------------------------------------------------------------
    {
      ref: "M34",
      name: "Définir une politique de mise à jour des composants du SI",
      category: "VIII. Maintenir le SI à jour",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Politique mises à jour Humanix (Dependabot + revue mensuelle)",
          filter: { type: "evidence.update_policy" },
        },
        {
          type: "metric",
          source: "saison_tous",
          label:
            "Taux de complétion du module Postes & mises à jour (saison Les mesures d'hygiène ANSSI)",
          filter: { saison: "hygiene-anssi", modules: "03-postes-maj" },
        },
      ],
      scopeNote:
        "Plateforme : Dependabot actif, audit npm hebdomadaire, prod patchée max 7j après CVE critique.",
    },
    {
      ref: "M35",
      name: "Anticiper la fin de la maintenance des logiciels et systèmes et limiter les adhérences",
      category: "VIII. Maintenir le SI à jour",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Tracking EOL stack (STACK_EOL_TRACKING.md interne)",
          filter: { type: "evidence.stack_eol" },
        },
      ],
      scopeNote:
        "Plateforme : doc interne STACK_EOL_TRACKING.md liste pour chaque dépendance critique (Node, Postgres, Prisma, Next.js, HAProxy) la version actuelle, la date EOL, et le plan de migration.",
    },

    // -------------------------------------------------------------------------
    // IX. Superviser, auditer, reagir
    // -------------------------------------------------------------------------
    {
      ref: "M36",
      name: "Activer et configurer les journaux des composants les plus importants",
      category: "IX. Superviser, auditer, réagir",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Table Event - audit trail tamper-evident (rétention 1 an)",
        },
        {
          type: "document",
          source: "audit_trail",
          label: "Logs HAProxy + applicatifs Next.js (Scaleway Object Storage)",
          filter: { type: "evidence.logs_retention" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Table Event (~20 types : auth, role change, incident, etc.). Rétention 1 an. Filtrable par tenant pour le client.",
    },
    {
      ref: "M37",
      name: "Définir et appliquer une politique de sauvegarde des composants critiques",
      category: "IX. Superviser, auditer, réagir",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Backup quotidien Postgres + chiffrement age + FTPS Scaleway Object Storage",
          filter: { type: "evidence.backup_policy" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Backup auto pg_dump quotidien, chiffrement age (X25519), upload FTPS vers Scaleway, rétention 30 jours rolling + 12 mois mensuel. Cf. scripts/backup/.",
    },
    {
      ref: "M38",
      name: "Procéder à des contrôles et audits de sécurité réguliers puis appliquer les actions correctives",
      category: "IX. Superviser, auditer, réagir",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Audits externes (Mozilla Observatory A+, SSLLabs A+, securityheaders.com A+) + pentest annuel",
          filter: { type: "evidence.security_audits" },
        },
      ],
      scopeNote:
        "Plateforme : Triple A+ externe (audits automatisés continus) + pentest annuel formalisé (cf. plan PENTEST_ANNUEL.md interne). Premier pentest Q3 2026.",
    },
    {
      ref: "M39",
      name: "Désigner un point de contact en sécurité des systèmes d'information et le faire connaître",
      category: "IX. Superviser, auditer, réagir",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label:
            "Point de contact sécurité : security@humanix-cybersecurity.fr + RSSI Humanix",
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Page /securite expose security@humanix-cybersecurity.fr (publique). RSSI désigné (Florian Durano) chez Humanix Cybersecurity SASU.",
    },
    {
      ref: "M40",
      name: "Définir une procédure de gestion des incidents de sécurité",
      category: "IX. Superviser, auditer, réagir",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label:
            "Procédure incident Pack NIS2 (notification CNIL 72h + ANSSI 24h/72h/1mois)",
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs incidents déclarés + notifiés",
          filter: { type: "incident.declared" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Procédure unifiée Pack NIS2 couvre RGPD art. 33 (CNIL 72h) + NIS2 art. 23 (ANSSI). PSSI consolidée interne en complément.",
    },

    // -------------------------------------------------------------------------
    // X. Pour aller plus loin
    // -------------------------------------------------------------------------
    {
      ref: "M41",
      name: "Privilégier l'usage de produits et de services qualifiés par l'ANSSI",
      category: "X. Pour aller plus loin",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Démarche de reconnaissance ANSSI Humanix (Q4 2026)",
          filter: { type: "evidence.anssi_recognition" },
        },
      ],
      scopeNote:
        "Humanix est en démarche de reconnaissance ANSSI (objectif visibilité SecNumedu / qualification). Roadmap publique sur /certificat.",
    },
    {
      ref: "M42",
      name: "Mener une démarche de qualification ou certification sur le périmètre le plus pertinent",
      category: "X. Pour aller plus loin",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Roadmap certification ANSSI (dossier Q4 2026, reconnaissance visée 2027)",
          filter: { type: "evidence.certification_roadmap" },
        },
      ],
      scopeNote:
        "Humanix : démarche reconnaissance ANSSI engagée. Côté client : Humanix délivre certificats individuels signés Ed25519 vérifiables cryptographiquement (preuve incontestable de formation).",
    },
  ],
  outOfScope: [
    {
      ref: "M9",
      reason:
        "Limitation des accès Internet de l'entité : dépend de l'architecture réseau client (firewalls, proxy, NGFW)",
    },
    {
      ref: "M19",
      reason:
        "Outil de gestion centralisée du parc : MDM/GPO/Ansible/Jamf côté client",
    },
    {
      ref: "M20",
      reason: "Pare-feu local des postes : GPO/MDM côté client",
    },
    {
      ref: "M22",
      reason:
        "Segmentation réseau / VLANs : dépend de la topologie réseau client",
    },
    {
      ref: "M25",
      reason:
        "Passerelle Internet sécurisée : NGFW / proxy filtrant côté client",
    },
  ],
};

// ---------------------------------------------------------------------------
// NIST CSF (squelette - mapping detaille en v1.1)
// ---------------------------------------------------------------------------

const NIST_CSF: FrameworkMapping = {
  ref: "NIST-CSF",
  title: "NIST Cybersecurity Framework v2.0 (squelette)",
  publisher: "NIST",
  url: "https://www.nist.gov/cyberframework",
  controls: [
    {
      ref: "PR.AT-01",
      name: "Awareness and training - All users",
      category: "Protect",
      artifacts: [
        {
          type: "metric",
          source: "tenant_score",
          label: "Cyber maturity score",
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
    },
    {
      ref: "PR.AT-02",
      name: "Awareness and training - Privileged users",
      category: "Protect",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label:
            "Taux de complétion de la saison Sécuriser l'administration du SI",
          filter: { saison: "securiser-administration-si" },
        },
      ],
    },
  ],
  outOfScope: [
    {
      ref: "ID.* / DE.* / RS.* / RC.*",
      reason:
        "Mapping NIST détaillé prévu en v1.1 - sortie initiale focus sur PR (Protect)",
    },
  ],
};

// ---------------------------------------------------------------------------
// SAPIN II - Loi 2016-1691 du 9 decembre 2016 (anti-corruption)
// Article 17 : 8 mesures obligatoires a partir de 500 salaries ET au-dela de
// 100 M€ de CA, seul ou en groupe (les deux seuils se cumulent). Depuis juin
// 2025, aussi les exploitants de terminaux a conteneurs, sans seuil (loi
// 2025-532, article 54).
//
// Humanix n'en apporte qu'UNE : la formation (mesure 6), par la saison
// Anti-corruption, jugee sur les personnes a qui elle est prescrite.
//
// Jusqu'en decembre 2026 la grille en jugeait quatre, avec des donnees de
// cybersecurite : la maturite cyber pour la cartographie (3), la completion de
// tout le catalogue pour la formation (6), les certificats pour le regime
// disciplinaire (7), le signalement d'hameconnage pour le controle interne
// (8). Aucune ne dit rien de la corruption. La fraude au president, qu'elle
// citait comme preuve, est une escroquerie dont l'entreprise est victime.
//
// Les mesures 3, 7 et 8 restent dans `controls`, sans artefact, au lieu de
// passer dans `outOfScope` : une preuve deja poussee vers CISO Assistant n'est
// corrigee que si sa mesure est encore poussee. Sortie de la grille, elle
// resterait « approuvee » chez le client.
//
// Ne pas renommer ces mesures : leur nom est celui des preuves chez le client
// (cf. cleDeNom dans lib/ciso-assistant/client.ts).
//
// Sources : texte de la loi, et recommandations de l'Agence francaise
// anticorruption (avis NOR ECOZ2035293V) : public a former (180, 189),
// programme (193), indicateurs (199), controle interne (317 et suivants).
// ---------------------------------------------------------------------------
const SAPIN2: FrameworkMapping = {
  ref: "SAPIN2",
  title: "Loi Sapin II - Article 17 (transparence, lutte anti-corruption)",
  publisher: "République française",
  url: "https://www.legifrance.gouv.fr/loda/id/JORFTEXT000033558528/",
  controls: [
    {
      ref: "art-17-II-3",
      name: "Cartographie des risques de corruption (volet humain)",
      category: "Mesure 3 - Cartographie des risques",
      artifacts: [],
      scopeNote:
        "La cartographie des risques de corruption est propre à chaque entreprise (activités, pays, " +
        "tiers) et Humanix ne l'établit pas. C'est elle qui désigne les personnes exposées, donc les " +
        "groupes à qui prescrire la saison Anti-corruption.",
    },
    {
      ref: "art-17-II-6",
      name: "Dispositif de formation des cadres et personnels exposés",
      category: "Mesure 6 - Formation",
      artifacts: [
        {
          type: "metric",
          source: "saison_prescrite",
          label: "Taux de complétion de la saison Anti-corruption (Sapin II)",
          filter: { saison: "sapin2-conformite" },
        },
        {
          type: "report",
          source: "suivi_par_groupe",
          label: "Suivi par groupe, avec la liste nominative en CSV",
        },
      ],
      thresholdCompliant: 0.8,
      thresholdPartial: 0.5,
      scopeNote:
        "Mesuré sur la saison Anti-corruption : cadeaux, conflits d'intérêts, paiements de " +
        "facilitation, tiers, alerte interne, corruption visant les accès et les données. Reste à " +
        "l'entreprise de présenter son propre code de conduite et son dispositif d'alerte, que " +
        "l'Agence française anticorruption place aussi au programme.",
    },
    {
      ref: "art-17-II-7",
      name: "Régime disciplinaire (preuve de connaissance du régime)",
      category: "Mesure 7 - Sanction disciplinaire",
      artifacts: [],
      scopeNote:
        "Le régime disciplinaire relève de l'entreprise. Humanix n'enregistre ni son code de " +
        "conduite ni l'acceptation de ce code.",
    },
    {
      ref: "art-17-II-8",
      name: "Dispositif de contrôle et évaluation interne des mesures",
      category: "Mesure 8 - Contrôle interne",
      artifacts: [],
      scopeNote:
        "Ce contrôle porte sur l'ensemble des mesures et revient à l'entreprise. Humanix n'y " +
        "apporte que le suivi de la formation (mesure 6).",
    },
  ],
  outOfScope: [
    {
      ref: "art-17-II-1",
      reason: "Code de conduite : rédaction juridique, hors scope SAT/HRM",
    },
    {
      ref: "art-17-II-2",
      reason:
        "Dispositif d'alerte interne (whistleblowing) : outils dédiés (Whispli, etc.)",
    },
    {
      ref: "art-17-II-4",
      reason: "Procédure d'évaluation des tiers : outils KYC/KYS dédiés",
    },
    {
      ref: "art-17-II-5",
      reason: "Contrôle comptable : ERP financier (SAP, Sage, etc.)",
    },
  ],
};

// ---------------------------------------------------------------------------
// SOC 2 (Service Organization Control 2) - AICPA Trust Services Criteria 2017
//
// Standard americain de reference pour la confiance dans les SaaS B2B.
// Demande systematiquement par les acheteurs sereieux (Fortune 500, scale-ups
// US, ETI FR avec clients US). Type I = state-in-time, Type II = sur 6+ mois.
//
// 5 Trust Services Criteria (TSC) :
//   - **Security (Common Criteria)** - OBLIGATOIRE, 33 CC : CC1-CC9
//   - Availability - optionnel
//   - Processing Integrity - optionnel
//   - Confidentiality - optionnel
//   - Privacy - optionnel
//
// Humanix couvre principalement les Common Criteria (Security) qui sont
// le coeur du standard. Mapping partiel mais honnete : on ne pretend pas
// avoir un audit SOC 2 Type II - on documente l'alignement de la
// plateforme avec les controles SOC 2 pour faciliter les due diligence
// des clients qui en font la demande.
// ---------------------------------------------------------------------------
const SOC2: FrameworkMapping = {
  ref: "SOC2",
  title: "SOC 2 - Trust Services Criteria 2017 (AICPA)",
  publisher: "AICPA (American Institute of CPAs)",
  url: "https://www.aicpa-cima.com/topic/audit-assurance/audit-and-assurance-greater-than-soc-2",
  controls: [
    // ========================================================================
    // CC1 - Control Environment (5 criteres)
    // ========================================================================
    {
      ref: "CC1.1",
      name: "L'entité démontre un engagement envers l'intégrité et les valeurs éthiques",
      category: "CC1 - Control Environment",
      artifacts: [
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Politique de sécurité & code de conduite (Pack NIS2)",
        },
      ],
      scopeNote:
        "Couvert par le Pack NIS2 + PSSI interne Humanix. AGPLv3 = éthique de transparence affichée publiquement.",
    },
    {
      ref: "CC1.2",
      name: "Le conseil exerce une supervision indépendante",
      category: "CC1 - Control Environment",
      artifacts: [],
      scopeNote:
        "Humanix SASU 1 personne actuellement. Gouvernance formalisée à recruter au-delà de 5 collaborateurs.",
    },
    {
      ref: "CC1.4",
      name: "L'entité recrute, développe et retient des collaborateurs compétents",
      category: "CC1 - Control Environment",
      artifacts: [
        {
          type: "metric",
          source: "completion_rate",
          label: "Taux de complétion sensibilisation collaborateurs",
        },
      ],
      thresholdCompliant: 0.9,
      thresholdPartial: 0.5,
      scopeNote:
        "Côté client : taux de formation cyber des collaborateurs. Côté Humanix : politique RH d'onboarding/offboarding (PSSI section 4.1).",
    },

    // ========================================================================
    // CC2 - Communication and Information (3 criteres)
    // ========================================================================
    {
      ref: "CC2.1",
      name: "L'entité obtient ou génère de l'information pertinente, de qualité, pour supporter le fonctionnement des contrôles",
      category: "CC2 - Communication and Information",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Table Event - audit trail tamper-evident",
        },
        {
          type: "metric",
          source: "tenant_score",
          label: "Score de maturité cyber humaine",
        },
      ],
      scopeNote:
        "Couvert : audit trail + dashboard tenant en temps réel + exports OSCAL.",
    },
    {
      ref: "CC2.2",
      name: "L'entité communique en interne l'information nécessaire au fonctionnement des contrôles",
      category: "CC2 - Communication and Information",
      artifacts: [
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Pack NIS2 - politique cybersécurité",
        },
        {
          type: "metric",
          source: "completion_rate",
          label: "Taux de complétion de tout le catalogue",
        },
      ],
      thresholdCompliant: 0.7,
      thresholdPartial: 0.4,
    },
    {
      ref: "CC2.3",
      name: "L'entité communique avec les parties externes les sujets relatifs aux contrôles internes",
      category: "CC2 - Communication and Information",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Page publique /securite + /architecture + /conformite/anssi-hg",
          filter: { type: "evidence.public_trust_center" },
        },
        {
          type: "document",
          source: "audit_trail",
          label: "security.txt RFC 9116 (security@humanix-cybersecurity.fr)",
          filter: { type: "evidence.security_txt" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Trust Center public, security.txt, code AGPLv3 auditable, page conformité 42 mesures ANSSI HG générée dynamiquement.",
    },

    // ========================================================================
    // CC3 - Risk Assessment (4 criteres)
    // ========================================================================
    {
      ref: "CC3.1",
      name: "L'entité spécifie ses objectifs avec suffisamment de clarté pour identifier et évaluer les risques",
      category: "CC3 - Risk Assessment",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "PSSI Humanix - section 3 objectifs sécurité",
          filter: { type: "evidence.pssi" },
        },
      ],
      scopeNote: "PSSI interne formalisée, revue annuelle minimum.",
    },
    {
      ref: "CC3.2",
      name: "L'entité identifie les risques et détermine comment les gérer",
      category: "CC3 - Risk Assessment",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Audit ANSSI HG 42 mesures + pentest annuel + STACK_EOL_TRACKING",
          filter: { type: "evidence.risk_assessment" },
        },
      ],
      scopeNote:
        "Triple approche : conformité réglementaire (ANSSI HG), pentest offensif (PASSI annuel), gestion technique EOL.",
    },

    // ========================================================================
    // CC4 - Monitoring Activities (2 criteres)
    // ========================================================================
    {
      ref: "CC4.1",
      name: "L'entité sélectionne, développe et exécute des évaluations continues et/ou séparées",
      category: "CC4 - Monitoring Activities",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Triple A+ continu (Mozilla Observatory + SSLLabs + securityheaders.com)",
          filter: { type: "evidence.continuous_monitoring" },
        },
        {
          type: "document",
          source: "audit_trail",
          label: "Plan pentest annuel PASSI (cf. PLAN_PENTEST_ANNUEL interne)",
          filter: { type: "evidence.pentest_plan" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Audits automatisés continus + pentest annuel formalisé (premier Q3 2026).",
    },
    {
      ref: "CC4.2",
      name: "L'entité évalue et communique les déficiences de contrôle interne en temps opportun",
      category: "CC4 - Monitoring Activities",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Audit trail Event - alertes incidents et changements de rôle",
          filter: { type: "incident.declared" },
        },
      ],
    },

    // ========================================================================
    // CC5 - Control Activities (3 criteres)
    // ========================================================================
    {
      ref: "CC5.1",
      name: "L'entité sélectionne et développe des activités de contrôle qui contribuent à la maîtrise des risques",
      category: "CC5 - Control Activities",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "RBAC hiérarchique (lib/role-hierarchy.ts) + multi-tenant isolation",
          filter: { type: "evidence.rbac" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Hiérarchie LEARNER < MANAGER < RSSI < ADMIN < SUPERADMIN, isolation tenant stricte.",
    },
    {
      ref: "CC5.3",
      name: "L'entité déploie des contrôles via des politiques et des procédures",
      category: "CC5 - Control Activities",
      artifacts: [
        {
          type: "policy",
          source: "pack_nis2_pdf",
          label: "Pack NIS2 + PSSI interne + procédures incident",
        },
      ],
    },

    // ========================================================================
    // CC6 - Logical and Physical Access (8 criteres - le plus important !)
    // ========================================================================
    {
      ref: "CC6.1",
      name: "L'entité implémente des mesures de contrôle d'accès logiques pour protéger les données et systèmes",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "metric",
          source: "strong_auth_rate",
          label:
            "Taux de comptes actifs avec une authentification forte (mot de passe et code TOTP, ou clé d'accès)",
        },
      ],
      scopeNote:
        "★ Côté plateforme : Auth.js v5, code TOTP et clés d'accès WebAuthn proposés à tous les comptes, clé exigée pour la console super-admin de Humanix, mots de passe dérivés par scrypt (RFC 7914).",
    },
    {
      ref: "CC6.2",
      name: "Avant d'octroyer l'accès, l'entité enregistre, autorise et identifie les nouveaux utilisateurs",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs USER_INVITED + USER_CREATED + USER_ROLE_CHANGED",
          filter: { type: "USER_INVITED" },
        },
      ],
      scopeNote:
        "Tout cycle de vie utilisateur audité (création, rôle, suspension, suppression).",
    },
    {
      ref: "CC6.3",
      name: "L'entité autorise, modifie ou retire l'accès en fonction des rôles et responsabilités",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "report",
          source: "audit_trail",
          label:
            "Inventaire comptes privilégiés (/superadmin/admins-by-tenant)",
          filter: { role: "ADMIN_RSSI_SUPERADMIN" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Cf. mesure 7 ANSSI HG : inventaire exhaustif + export CSV + détection dormants.",
    },
    {
      ref: "CC6.6",
      name: "L'entité implémente des contrôles pour protéger contre les menaces depuis l'extérieur du périmètre",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "HAProxy frontal + rate-limit + WAF léger + HSTS preload + CSP nonce",
          filter: { type: "evidence.network_defense" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Défense en profondeur réseau + applicative.",
    },
    {
      ref: "CC6.7",
      name: "L'entité restreint la transmission, le mouvement et la suppression de données aux objectifs autorisés",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "TLS 1.3 only + chiffrement age backup + isolation multi-tenant Prisma",
          filter: { type: "evidence.data_protection" },
        },
      ],
    },
    {
      ref: "CC6.8",
      name: "L'entité implémente des contrôles pour prévenir ou détecter et agir sur l'introduction de logiciels malveillants",
      category: "CC6 - Logical and Physical Access",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Dependabot + npm audit hebdo + scan secrets en CI + provenance SLSA + SBOM",
          filter: { type: "evidence.supply_chain" },
        },
      ],
      scopeNote:
        "Couverture supply chain : alertes deps + scan secrets + provenance Docker.",
    },

    // ========================================================================
    // CC7 - System Operations (5 criteres)
    // ========================================================================
    {
      ref: "CC7.1",
      name: "L'entité utilise des procédures de détection pour identifier les changements de configuration et les vulnérabilités",
      category: "CC7 - System Operations",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Monitoring Scaleway Cockpit + logs HAProxy + alertes prod",
          filter: { type: "evidence.monitoring" },
        },
      ],
    },
    {
      ref: "CC7.2",
      name: "L'entité surveille les composants du système et l'environnement pour les anomalies",
      category: "CC7 - System Operations",
      artifacts: [
        {
          type: "event_log",
          source: "audit_trail",
          label:
            "Détection bursts admin / exfiltration en masse (sprint 3 pentest)",
          filter: { type: "anomaly.detected" },
        },
      ],
      scopeNote:
        "Sprint 3 pentest : rate-limit endpoints /api/admin/*/export + détection > 100 req/60s.",
    },
    {
      ref: "CC7.3",
      name: "L'entité évalue les événements de sécurité et détermine s'ils constituent un incident",
      category: "CC7 - System Operations",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label: "Procédure incident Pack NIS2 (qualification < 1h)",
        },
      ],
    },
    {
      ref: "CC7.4",
      name: "L'entité répond aux incidents de sécurité identifiés en exécutant un programme de réponse",
      category: "CC7 - System Operations",
      artifacts: [
        {
          type: "policy",
          source: "incident_procedure",
          label:
            "Procédure incident unifiée (CNIL 72h + ANSSI 24h/72h/1mois + client < 24h)",
        },
        {
          type: "event_log",
          source: "audit_trail",
          label: "Logs incident.declared + incident.notified",
          filter: { type: "incident.declared" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Procédure formalisée + tests tabletop annuels.",
    },
    {
      ref: "CC7.5",
      name: "L'entité identifie, développe et implémente les activités pour se remettre des incidents",
      category: "CC7 - System Operations",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label: "Backup quotidien chiffré age + test restauration trimestriel",
          filter: { type: "evidence.backup_policy" },
        },
      ],
    },

    // ========================================================================
    // CC8 - Change Management (1 critere)
    // ========================================================================
    {
      ref: "CC8.1",
      name: "L'entité autorise, conçoit, développe ou se procure, configure, documente, teste, approuve et implémente les changements",
      category: "CC8 - Change Management",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "PR review obligatoire + CI/CD + tests automatisés Vitest + Production build",
          filter: { type: "evidence.change_management" },
        },
      ],
      scopeNote:
        "★ COUVERT NATIVEMENT. Branches protégées main/develop, review obligatoire, CI verte requise, deploy manuel.",
    },

    // ========================================================================
    // CC9 - Risk Mitigation (2 criteres)
    // ========================================================================
    {
      ref: "CC9.1",
      name: "L'entité identifie, sélectionne et développe des activités pour atténuer les risques liées à la perturbation des activités",
      category: "CC9 - Risk Mitigation",
      artifacts: [
        {
          type: "document",
          source: "audit_trail",
          label:
            "Plan de reprise + tests restauration mensuel + geo-redondance Scaleway Paris/Amsterdam",
          filter: { type: "evidence.brc_drp" },
        },
      ],
      scopeNote:
        "DRP/BCP partiel : backup + geo-redondance OK, mais test formel annuel à formaliser.",
    },
    {
      ref: "CC9.2",
      name: "L'entité évalue et gère les risques associés aux fournisseurs et partenaires",
      category: "CC9 - Risk Mitigation",
      artifacts: [
        {
          type: "policy",
          source: "dpa_pdf",
          label: "Contrat de sous-traitance (DPA) avec Humanix",
        },
      ],
      // Avant : « DPA signé avec tous les sous-traitants (Scaleway, Mollie,
      // Mistral, OVH) » et « Tous sous-traitants UE souverains ». Rien ne le
      // verifiait, et la liste publiee sur /securite ne cite pas OVH.
      scopeNote:
        "Ne couvre qu'un fournisseur : Humanix, dont les sous-traitants ultérieurs sont publiés sur /securite. L'évaluation des autres fournisseurs reste à la charge de l'organisation.",
    },
  ],
  outOfScope: [
    {
      ref: "A1.1-A1.3",
      reason:
        "Availability TSC : on aligne sur SLA 99% mensuel mais pas certifié SOC 2 Type II",
    },
    {
      ref: "PI1.1-PI1.5",
      reason:
        "Processing Integrity TSC : pas applicable à un SaaS de sensibilisation (pas de transactions financières critiques pour le client)",
    },
    {
      ref: "C1.1-C1.2",
      reason:
        "Confidentiality TSC : couvert via Security CC6.x. Pas de scope étendu spécifique.",
    },
    {
      ref: "P1.0-P8.1",
      reason:
        "Privacy TSC : couvert via RGPD (référentiel européen, plus strict que SOC 2 Privacy)",
    },
    {
      ref: "CC1.3, CC1.5, CC3.3, CC3.4, CC5.2",
      reason:
        "Contrôles de gouvernance entreprise spécifiques au scaling > 5 collaborateurs",
    },
    {
      ref: "CC6.4, CC6.5",
      reason:
        "Accès physique aux installations (datacenters) : délégué à Scaleway (certifié ISO 27001, ISO 50001, HDS)",
    },
  ],
};

// ---------------------------------------------------------------------------
// Registre principal
// ---------------------------------------------------------------------------

export const FRAMEWORKS: Record<FrameworkRef, FrameworkMapping> = {
  "ISO27001:2022": ISO_27001_2022,
  NIS2,
  RGPD,
  "ANSSI-HG": ANSSI_HG,
  "NIST-CSF": NIST_CSF,
  SAPIN2,
  SOC2,
};

export const SUPPORTED_FRAMEWORKS: FrameworkRef[] = [
  "ISO27001:2022",
  "NIS2",
  "RGPD",
  "ANSSI-HG",
  "NIST-CSF",
  "SAPIN2",
  "SOC2",
];

/**
 * Calcule le statut d'un controle a partir d'une valeur metric (0-1).
 * Retourne `not_assessed` si la valeur n'est pas fournie ou si le controle
 * n'a pas de seuil defini (cas des controles purement documentaires).
 */
export function statusFromMetric(
  value: number | null | undefined,
  control: ControlMapping,
): EvidenceStatus {
  if (value === null || value === undefined) return "not_assessed";
  // Sans seuil explicite, on ne peut PAS evaluer la conformite -> not_assessed.
  // Avant : on retournait "compliant" par defaut, ce qui faisait apparaitre
  // un controle metrique a 0% comme COMPLIANT et faussait les rapports audit
  // (CISO Assistant affichait "approved" alors que le score etait 0/100).
  // Si un controle est volontairement documentaire (la simple existence d'un
  // artifact suffit comme preuve), on lui donne des artifacts de type
  // policy/document -> isDocumentaryOnly() court-circuite avant d'appeler
  // cette fonction (cf. lib/ciso-assistant/build-bundle.ts).
  if (control.thresholdCompliant === undefined) return "not_assessed";
  if (value >= control.thresholdCompliant) return "compliant";
  if (
    control.thresholdPartial !== undefined &&
    value >= control.thresholdPartial
  )
    return "partial";
  return "non_compliant";
}

/** Vrai si l'indicateur porte sur une saison, et non sur tout le catalogue. */
export function estIndicateurDeSaison(artifact: ArtifactSource): boolean {
  return (
    artifact.source === "saison_prescrite" || artifact.source === "saison_tous"
  );
}

/**
 * Vrai si tous les artefacts du controle sont des documents (policy,
 * document). Cette fonction ne dit RIEN de l'existence de ces documents :
 * le statut d'un tel controle se decide dans lib/conformite/preuves.ts, qui
 * regarde chaque piece. Elle vaut aussi vrai pour un controle sans aucun
 * artefact, qui n'est donc jamais « conforme » a ce seul titre.
 */
export function isDocumentaryOnly(control: ControlMapping): boolean {
  return control.artifacts.every(
    (a) => a.type === "policy" || a.type === "document",
  );
}
