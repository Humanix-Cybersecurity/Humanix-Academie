# Intégration CISO Assistant ↔ Humanix Académie

> **Statut** : le connecteur se connecte par jeton d'accès personnel. Cette connexion est couverte par des tests avec doublures ; elle n'a été essayée contre aucune instance réelle. Le dernier essai contre une instance date de mai 2026, avant ce mode de connexion.
> **Page publique** : [`/integrations/ciso-assistant`](./app/integrations/ciso-assistant/page.tsx)
> **Connecteur** : [`connectors/ciso-assistant/`](./connectors/ciso-assistant/)

## Pourquoi

[CISO Assistant](https://github.com/intuitem/ciso-assistant-community) (intuitem, AGPL, 🇫🇷) est l'outil GRC open-source en croissance chez les RSSI PME/ETI. Il couvre la conformité (ISO 27001, NIS2, RGPD, ANSSI) mais **pas le facteur humain**. Humanix le complète sans empiéter - co-marketing plutôt que concurrence.

## Principe d'intégration : zero modification côté CISO Assistant

Humanix s'adapte 100% à l'API existante de CISO Assistant Community. Aucun
code à écrire, aucune dépendance à ajouter, aucun endpoint à exposer côté
intuitem. Le connecteur Python d'Humanix pull les preuves chez Humanix,
résout les écarts sémantiques, et POST/PATCH sur l'API REST publique de
CISO Assistant.

## Architecture en place

Connecteur Python autonome qui :

1. Pull `/api/v1/evidence-export` côté Humanix (bundle JSON multi-framework)
2. S'authentifie auprès de CISO Assistant par un jeton d'accès personnel (`Authorization: Token <jeton>`)
3. Crée ou récupère un folder `"Humanix Académie"` (`GET/POST /api/folders/`)
4. Pour chaque contrôle : upsert idempotent (`GET /api/evidences/?folder=...` → `PATCH` si name match, sinon `POST`)

## Endpoint - formats supportés

| Format                       | Usage                                                                                                    |
| ---------------------------- | -------------------------------------------------------------------------------------------------------- |
| `ciso-assistant-v1` (défaut) | Intégration CISO Assistant native                                                                        |
| `oscal-v1`                   | OSCAL Assessment Results 1.1.2 (NIST), valide au schéma officiel ; import dans un outil tiers non essayé |
| `splunk-cim-v1`              | NDJSON HEC-compatible                                                                                    |
| `sentinel-cef-v1`            | CEF - Sentinel, QRadar, Sekoia, Wazuh, Graylog                                                           |
| `raw`                        | JSON brut Humanix (debug)                                                                                |

## Mapping référentiels → données Humanix

Voir [`lib/mapping-grc.ts`](../lib/mapping-grc.ts), qui couvre sept référentiels : ISO 27001:2022, NIS2, RGPD, guide d'hygiène informatique de l'ANSSI, NIST CSF v2, Sapin II et SOC 2.

Chaque contrôle est associé à des artefacts (taux, certificats, Pack NIS2, registre, journal d'audit) et, quand un indicateur le juge, à des seuils explicites. Les contrôles hors du périmètre de Humanix sont listés par référentiel.

### Statut d'un contrôle

Une seule règle, dans [`lib/conformite/preuves.ts`](../lib/conformite/preuves.ts), que lisent la route d'export, la synchronisation vers CISO Assistant et la console `/admin/conformite` :

1. **Un indicateur** (taux de complétion, score…), s'il y en a un, décide par rapport au seuil du contrôle. S'il y en a plusieurs, le premier décide et les autres sont affichés. Un contrôle qui porte sur un sujet précis est jugé sur la saison ou les modules qui en traitent, pas sur tout le catalogue :
   - s'il vise **tous les utilisateurs** (mots de passe, Wi-Fi, supports amovibles), toute l'organisation compte, même si la saison n'est prescrite qu'à certains groupes ;
   - s'il vise **un public précis** (administration du SI, ressources humaines, personnes exposées à la corruption), seules comptent les personnes à qui la saison est prescrite. Sans prescription, c'est toute l'organisation ;
   - sans cette saison au catalogue, ou si l'organisation l'a désactivée, il est `not_assessed` ;
   - l'**authentification forte** (ANSSI M16, SOC 2 CC6.1) se compte sur tous les comptes actifs, administration comprise, d'après leurs deux facteurs ([`lib/conformite/authentification-forte.ts`](../lib/conformite/authentification-forte.ts)).
2. **Un contrôle purement documentaire** prend le meilleur statut de ses pièces :
   - une pièce que Humanix produit lui-même pour chaque organisation (journal d'audit, Pack NIS2, procédure d'incident, certificats) existe par construction ;
   - le **contrat de sous-traitance (DPA)** ne vaut preuve que si l'organisation a accepté en ligne les conditions générales, qui l'emportent depuis leur version 1.1, ou si Humanix a enregistré la date d'un contrat signé à part (Enterprise, revendeurs) ;
   - le **registre des traitements** est tenu par l'organisation, hors de Humanix. Il vaut selon l'étape « registre » de son parcours RGPD (`/admin/conformite-rgpd`) : `fait` donne `compliant`, `en_cours` donne `partial`.
3. **Tout le reste est `not_assessed`**, y compris un contrôle sans aucun artefact, que sa note dit hors du périmètre de Humanix, et un contrôle que seul le journal d'audit documente : le journal montre ce qui s'est passé, pas que l'organisation applique la mesure.

La note de portée (`scope_note`) de chaque preuve dit d'où vient le statut.

## Sécurité

- Authentification : clé API tenant SHA-256 (modèle `ApiKey`)
- Plan-gating : `pro` minimum (anciennement `essentielle`)
- Rate limit : 10 req/h par tenant
- Audit trail : event `evidence.exported` à chaque appel
- Pas de PII brute : seulement liens vers artefacts + métriques agrégées

## Connecteur Python (MIT)

`connectors/ciso-assistant/humanix_ciso_connector.py` - pull bundle Humanix, push vers `/api/evidences/` de CISO Assistant. Mode dry-run, support cron, gestion d'erreurs, **upsert idempotent** (run quotidien sans doublon).

### Écarts schéma absorbés côté Humanix (zero impact intuitem)

Découverts en validant le connecteur contre CISO Assistant Community v2.x. Tous résolus côté connecteur Python :

| Champ                    | Humanix natif                                                     | CISO Assistant attend                                                             | Adaptation                                                                                  |
| ------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Statut                   | `compliant`/`partial`/`non_compliant`/`not_assessed` (conformité) | `draft`/`missing`/`in_review`/`approved`/`rejected`/`expired` (workflow document) | Mapping : compliant→approved, partial→in_review, non_compliant→rejected, not_assessed→draft |
| `folder` (FK)            | Inexistant                                                        | Requis sur Evidence                                                               | Connecteur crée/retrouve un folder "Humanix Académie" au boot                               |
| `link` (URL)             | Renvoyé comme URL relative (`/api/...`)                           | URLField Django : exige absolue                                                   | Connecteur préfixe avec `HUMANIX_BASE_URL`                                                  |
| `metadata` (JSON libre)  | Bundle riche envoyé                                               | Inexistant côté CISO Assistant                                                    | Embeddé dans `description` en markdown lisible                                              |
| Unicité `name` par scope | Pas de contrainte                                                 | Une seule evidence par name+folder                                                | Connecteur GET-by-name puis PATCH si existe, POST sinon                                     |

### Authentification

Le connecteur envoie un jeton d'accès personnel de CISO Assistant dans l'en-tête `Authorization: Token <jeton>` de chaque appel. Ce jeton existe depuis la version 2.5.8 de CISO Assistant. C'est le seul mode de connexion du script Python (`CISO_TOKEN`) comme de la console d'administration (`/admin/integrations/ciso-assistant`, où le jeton est rangé chiffré).

- **Où le créer** (chemin relevé dans la version 4.3.5) : icône du profil, « My profile », « Settings », onglet « Security settings », bloc « Personal Access Tokens », bouton « Generate new token ». Le jeton n'est affiché qu'une fois, à sa création.
- **Durée** : de 1 à 365 jours dans l'interface, 30 par défaut. Le jeton expire : à l'échéance, la synchronisation s'arrête jusqu'à la saisie d'un nouveau jeton.
- **Limites** : cinq jetons en cours au plus par personne ; un utilisateur « tiers » n'y a pas droit.
- **Offre hébergée par l'éditeur de CISO Assistant** : l'API n'y est ouverte qu'aux adresses autorisées (« Settings », « Infrastructure »). L'adresse d'où part le connecteur doit y figurer.

Le jeton n'est écrit dans aucun journal : ni dans le journal de synchronisation que la console diffuse, ni dans le journal d'audit, ni dans la sortie du script, même quand CISO Assistant le recopie dans une réponse d'erreur.

### Dernier essai contre une instance (mai 2026)

Mené contre CISO Assistant Community lancé via `bash docker-compose.sh` (HTTPS 8443, backend Django + Caddy + Qdrant + Huey), avant le passage au jeton d'accès personnel. Aucun essai contre une instance réelle n'a été refait depuis. Un run d'alors :

```
Bundle reçu : 7 contrôles, 6 compliants, 0 non-évalués
Folder Humanix trouvé : 3a16f5af-8c88-49ca-8f7b-cb73ab169380
Cache evidences : 7 entries existantes
OK PATCH A.5.1   -> evidence 511ae193-5f71-4652-88c1-4dee3c8e03d6
OK PATCH A.5.24  -> evidence e00b4c3e-119d-44ae-93d5-a6a8c545bcfd
OK PATCH A.6.3   -> evidence b5624c3b-19f2-4738-bbab-44221b4898bf
OK PATCH A.6.6   -> evidence 0900357c-9e27-4049-a30f-735657a7586b
OK PATCH A.6.8   -> evidence 1e5bb182-d1b3-4c6b-816f-2ef31a9d5c58
OK PATCH A.7.7   -> evidence 55ed380a-8ae9-4b00-b0d7-26de77b75325
OK PATCH A.8.7   -> evidence 2b255a86-2b26-4a0f-a9f3-54087ea71af0
Synchronisés : 7 / Échecs : 0
```

## Webhook outbound (push v1.1)

Event `evidence.exported` signé HMAC-SHA256 - voir [`/integrations/webhooks`](./app/integrations/webhooks/page.tsx).

## Bénéfices

- **Commercial** : différenciant unique (aucun acteur sensibilisation FR n'a ça)
- **Communauté** : visibilité gratuite si PR sur la `frameworks-library` open-source
- **Stratégique** : positionnement « partenaire écosystème »

---

**Humanix-Cybersecurity** · Le hub GRC souverain.
