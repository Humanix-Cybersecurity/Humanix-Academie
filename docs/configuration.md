# Configuration - Référence complète des variables d'environnement

Ce document liste toutes les variables d'environnement supportées par
Humanix Académie Community Edition, avec leur usage, leur valeur par défaut,
et leur statut (requise ou optionnelle).

Les variables sont chargées depuis `.env` (et `.env.local` en développement)
au démarrage de l'application.

---

## Variables requises

Ces 5 variables doivent **obligatoirement** être renseignées pour que
l'application démarre correctement.

### `DATABASE_URL`

URL de connexion PostgreSQL. Format standard libpq.

```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?schema=public"
```

| Param            | Exemple                                         | Notes                                                  |
| ---------------- | ----------------------------------------------- | ------------------------------------------------------ |
| `USER`           | `humanix`                                       | Utilisateur PostgreSQL dédié, droits limités à la base |
| `PASSWORD`       | `un-mot-de-passe-fort`                          | URL-encoded si caractères spéciaux                     |
| `HOST`           | `postgres` (Docker) ou `localhost` (bare-metal) |                                                        |
| `PORT`           | `5432`                                          | Port standard PostgreSQL                               |
| `DATABASE`       | `humanix`                                       | Nom de la base, créée préalablement                    |
| `?schema=public` | obligatoire                                     | Prisma utilise le schema `public` par défaut           |

**Avec le `docker-compose.yml` du dépôt**, ne la renseigne pas : le compose
construit lui-même cette URL à partir de `POSTGRES_PASSWORD`, le mot de passe
de la base qu'il crée. C'est `POSTGRES_PASSWORD` qui est requis dans le `.env`
(`openssl rand -hex 24`). Il n'est lu qu'à la création de la base : pour le
changer ensuite, voir [upgrade.md](./upgrade.md).

**Bonnes pratiques** :

- Ne JAMAIS exposer ce port sur Internet
- Utiliser un user dédié sans privilège `CREATE`/`DROP` en production
- Pour managed DB (RDS, Scaleway DB) : ajouter `?sslmode=require`

### `AUTH_SECRET`

Secret de signature des tokens de session NextAuth. Doit être aléatoire,
imprévisible, et identique entre tous les pods en mode multi-instance.

```env
AUTH_SECRET="...32+ caractères aléatoires base64..."
```

**Génération** :

```bash
openssl rand -base64 32
# Exemple : Iqx9Ot/tCBmrFqkAcLqxdj9DZpvEBALMqoqW2Bxxxxx=
```

**Important** :

- 32 caractères au moins sont recommandés. En dessous de 16, le conteneur
  refuse de démarrer
- Ne recopie jamais une valeur d'exemple, celle de cette page comprise : le
  conteneur refuse de démarrer avec les valeurs que ce dépôt a publiées
- Régénérer = déconnecter tout le monde, et rendre illisibles le mot de
  passe SMTP et le jeton CISO Assistant enregistrés (voir
  [upgrade.md](./upgrade.md))
- Ne JAMAIS commiter en git (gitignore couvre `.env`)
- Stocker dans un secret manager en production

### `AUTH_URL`

URL publique canonique de ton instance. Utilisée par NextAuth pour les
redirections OAuth et les liens dans les emails magic link.

```env
AUTH_URL="https://academie.tonentreprise.fr"
```

Doit correspondre exactement à `NEXT_PUBLIC_APP_URL` (sans slash final).

### `NEXT_PUBLIC_APP_URL`

Adresse publique de ton instance, lue par le serveur. Il s'en sert pour écrire
les adresses absolues (liens des emails, exports, adresse canonique des
pages), pour reconnaître les espaces servis par sous-domaine et pour fixer le
domaine du cookie de session. Aucun code exécuté dans le navigateur ne la lit.

```env
NEXT_PUBLIC_APP_URL="https://academie.tonentreprise.fr"
```

| Environnement       | Valeur typique                              |
| ------------------- | ------------------------------------------- |
| Développement local | `http://localhost:3000`                     |
| Staging             | `https://staging.academie.tonentreprise.fr` |
| Production          | `https://academie.tonentreprise.fr`         |

Même valeur que `AUTH_URL`. Ton instance doit être jointe sous cette adresse :
le cookie de session est posé pour ce domaine et ses sous-domaines.

**Où la régler** dépend de la façon dont l'image a été construite. Next.js
écrit dans le code, à la construction, la valeur de toute variable
`NEXT_PUBLIC_*` déclarée à ce moment-là :

- **Avec le `docker-compose.yml` du dépôt**, qui construit l'image depuis les
  sources, le compose passe la valeur de ton `.env` à la construction : elle
  est écrite dans le code. Pour la changer, modifie `.env` puis reconstruis
  avec `docker compose up -d --build`. Relancer le conteneur ne suffit pas.
- **Avec l'image publiée**, construite sans adresse, le serveur lit la
  variable dans l'environnement du conteneur : c'est là qu'elle se règle, et
  relancer le conteneur avec la nouvelle valeur suffit.

Dans l'image publiée, deux choses restent écrites à la construction et ne
portent donc pas ton adresse, mais celle que le code prend par défaut :
`robots.txt`, et les adresses absolues de six pages (`/nis2`,
`/nis2/comprendre`, `/nis2/concerne`, `/diagnostic-nis2`, `/exposition`,
`/maitrise-ia`) : adresse canonique, image de partage, données structurées.
Le document OpenAPI (`/api/v1/openapi.json`) est écrit à la construction lui
aussi, puis l'instance le réécrit avec sa propre adresse : seules ses
premières réponses peuvent encore porter celle de la construction. Pour que
tout porte ton adresse, construis l'image depuis les sources.

### `NEXT_PUBLIC_APP_NAME`

Nom affiché dans le titre des onglets, dans les emails et dans le footer.
Permet le rebranding interne sans modifier le code.

```env
NEXT_PUBLIC_APP_NAME="Humanix Académie"
```

---

## Variables fortement recommandées

### `SCALEWAY_TEM_TOKEN`

Clé API du service [Scaleway TEM](https://resend.com) pour envoyer les emails
transactionnels (magic links, notifications, rapports).

```env
SCALEWAY_TEM_TOKEN="re_xxxxxxxxxxxxxxxxxxxxx"
```

**Sans cette clé** :

- Les magic links ne sont pas envoyés (utilisateurs ne peuvent pas se
  connecter sauf via SSO ou en mode `DEMO_MODE=true`)
- Les rappels automatiques ne fonctionnent pas

**Alternative** : adapte `lib/email.ts` pour utiliser un autre provider
(SendGrid, Mailgun, SMTP standard via Nodemailer, etc.).

### `EMAIL_FROM`

Adresse expéditeur des emails transactionnels.

```env
EMAIL_FROM="noreply@academie.tonentreprise.fr"
```

**Pré-requis** :

- Domaine vérifié dans Scaleway TEM (SPF + DKIM configurés)
- Pour les domaines custom : configurer DMARC à `quarantine` minimum

---

## Variables optionnelles

### `DEMO_MODE`

Active le mode démo : connexion 1-clic via `/demo`, pas de magic link envoyé.
L'instance répond aussi `X-Robots-Tag: noindex` : les moteurs de recherche ne la
référencent pas.

```env
DEMO_MODE="false"   # Production
DEMO_MODE="true"    # Démo / dev local
```

**À NE JAMAIS activer en production** avec de vraies données utilisateurs.

### `DEMO_PUBLIC` (Q3 2026)

Active le mode démo publique sans login pour l'instance de démonstration
dédiée. À **n'activer que sur l'instance de démo**, jamais en prod
avec de vrais utilisateurs.

```env
DEMO_PUBLIC="false"  # Défaut (production)
DEMO_PUBLIC="true"   # Instance de démonstration uniquement
```

Voir `00_Business_Strategie/05_Pivot_OSS_Mai_2026/04_DEMO_PUBLIQUE_SPEC.md`
pour les détails (hors repo public).

### `MISTRAL_API_KEY`

Clé API [Mistral AI](https://mistral.ai) pour les features IA souveraines :

- **Phishing email** personnalisé par employé (palier Pro+, feature `phishing_ia`)
- **Vishing** : génération de scripts de voix piégée (palier Pro+, feature `vishing`)
- **Smishing** : génération de SMS piégés (palier Pro+, feature `smishing`)
- **IA Coach Hex** (palier Pro+)
- Génération d'anecdotes cyber (admin)

```env
MISTRAL_API_KEY="..."
MISTRAL_MODEL="ministral-8b-latest"  # par défaut, suffisant pour la génération
```

**Sans cette clé** : ces features sont désactivées silencieusement (UI grisée
avec message d'upsell). En `DEMO_MODE=true`, les fixtures statiques sont
utilisées pour la démo commerciale.

**Sortie HTML sanitizée** : tout `bodyHtml` retourné par Mistral passe par
DOMPurify (parseur HTML5, audit Cure53) avant rendu côté client. Whitelist
stricte de balises (p, br, strong, em, a, ul/ol/li, h1-h6, code, blockquote,
span, div). URLs `javascript:` / `data:` bloquées. Cf. `lib/ai/mistral.ts`.

### `MOLLIE_*` (paiement souverain FR - instance commerciale)

Clés API [Mollie](https://www.mollie.com) pour la facturation cloud SaaS.

```env
MOLLIE_SECRET_KEY="<your-mollie-secret-key>"
MOLLIE_WEBHOOK_SECRET="<your-webhook-hmac-secret>"
MOLLIE_PLAN_STARTER="<plan-id-starter>"
MOLLIE_PLAN_PRO="<plan-id-pro>"
```

**Diagnostic au boot** : la fonction `validateMollieSetup()` exportée
par `lib/mollie.ts` audite la configuration et logge les warnings au
démarrage.

**Sans ces clés** : la facturation cloud est désactivée (mode self-host
ou démo). Le parcours d'abonnement est désactivé proprement.

### Connecteurs SSO (optionnels, palier Pro+)

```env
# Microsoft 365 / Entra ID
AUTH_MICROSOFT_ENTRA_ID="<client-id>"
AUTH_MICROSOFT_ENTRA_SECRET="<client-secret>"
AUTH_MICROSOFT_ENTRA_TENANT_ID="<tenant-id>"

# Google Workspace
AUTH_GOOGLE_ID="<client-id>"
AUTH_GOOGLE_SECRET="<client-secret>"
```

Configuration SSO : voir [docs/sso.md] (à venir Sprint 5).

### Observabilité

```env
# Sentry (error tracking)
SENTRY_DSN="https://...@sentry.io/..."
SENTRY_ENVIRONMENT="production"  # ou staging, development

# Plausible Analytics (RGPD-friendly, self-hosted recommandé)
NEXT_PUBLIC_PLAUSIBLE_DOMAIN="academie.tonentreprise.fr"
NEXT_PUBLIC_PLAUSIBLE_API_HOST="https://plausible.tonentreprise.fr"

# OpenTelemetry (traces)
OTEL_EXPORTER_OTLP_ENDPOINT="http://collector:4318"
OTEL_SERVICE_NAME="humanix-academie"
```

### Storage (uploads modules contributeurs)

Si tu actives la marketplace de modules contribués (palier Pro+) avec médias,
configure un stockage compatible S3.

```env
S3_ENDPOINT="https://s3.fr-par.scw.cloud"
S3_REGION="fr-par"
S3_ACCESS_KEY_ID="SCW..."
S3_SECRET_ACCESS_KEY="..."
S3_BUCKET="humanix-uploads"
S3_PUBLIC_URL="https://humanix-uploads.s3.fr-par.scw.cloud"
```

Providers supportés et testés :

- **Scaleway Object Storage** (recommandé, FR/EU souverain)
- **OVHcloud Object Storage**
- **AWS S3**
- **MinIO** self-hosted
- **Cloudflare R2**

### TTS (Text-to-Speech, palier Pro+)

```env
TTS_PROVIDER="azure"     # azure | google | elevenlabs | local
TTS_API_KEY="..."
TTS_REGION="francecentral"
TTS_MIN_PLAN="pro"       # paliers requis pour activer le TTS
```

### Webhooks (palier Pro+)

```env
# Secret de signature des webhooks sortants (HMAC-SHA256)
WEBHOOK_SECRET="<32+ caractères>"

# Timeout requête webhook (ms)
WEBHOOK_TIMEOUT_MS="5000"

# Nombre de retry en cas d'échec
WEBHOOK_MAX_RETRIES="3"
```

### Rate limiting

```env
# Limite globale de requêtes par IP par minute
RATE_LIMIT_PER_MINUTE="120"

# Limite spécifique aux endpoints d'auth
RATE_LIMIT_AUTH_PER_MINUTE="10"
```

---

## Variables de développement

### `NODE_ENV`

```env
NODE_ENV="production"   # Défaut en build
NODE_ENV="development"  # Développement local (watch mode, sourcemaps verbeux)
NODE_ENV="test"         # Tests (CI)
```

### `PRISMA_LOG_LEVEL`

```env
PRISMA_LOG_LEVEL="info"   # Défaut
PRISMA_LOG_LEVEL="query"  # Affiche toutes les requêtes SQL (DEBUG ONLY)
```

**Ne JAMAIS** activer `query` en production : performance + risque de fuite
de données dans les logs.

### `LOG_LEVEL`

```env
LOG_LEVEL="info"   # Défaut production
LOG_LEVEL="debug"  # Verbose pour debug
LOG_LEVEL="warn"   # Production sobre
```

---

## Migrations entre versions

Si tu mets à jour Humanix d'une version à une autre, certaines variables
peuvent changer (renommage, déprécation). Voir [upgrade.md](./upgrade.md)
section **Breaking changes** pour chaque release.

Le fichier `.env.example` du repo est toujours à jour avec la dernière
version - diff-le contre ton `.env` après chaque pull pour repérer les
nouvelles variables.

```bash
diff -u .env .env.example | grep "^[-+]"
```

---

## Stockage sécurisé des secrets

En production, **ne stocke pas** les secrets dans un fichier `.env` en clair
sur disque. Utilise un secret manager :

| Manager                 | Notes                                                                |
| ----------------------- | -------------------------------------------------------------------- |
| **HashiCorp Vault**     | Standard de l'industrie, self-hosted ou Cloud                        |
| **AWS Secrets Manager** | Si déjà sur AWS                                                      |
| **Scaleway Secrets**    | Souverain FR, intégration native Scaleway                            |
| **Doppler**             | Cloud, simple, free tier généreux                                    |
| **Kubernetes Secrets**  | Si déploiement K8s, avec sealed-secrets ou external-secrets-operator |

Exemple avec Vault (extrait `entrypoint.sh`) :

```bash
export AUTH_SECRET="$(vault kv get -field=auth_secret humanix/prod)"
export DATABASE_URL="$(vault kv get -field=database_url humanix/prod)"
exec node node_modules/.bin/next start
```

---

## Validation des secrets au démarrage

Avant toute autre chose, le conteneur vérifie ses secrets
(`docker-entrypoint.sh`) et **refuse de démarrer** si :

- `AUTH_SECRET` est vide ou fait moins de 16 caractères ;
- `AUTH_SECRET` vaut l'une des valeurs d'exemple que ce dépôt a publiées
  (ancien `docker-compose.yml`, `.env.example`, documentation) ;
- `CRON_SECRET` vaut la valeur d'exemple de l'ancien `docker-compose.yml`.
  Vide, il est accepté : les routes `/api/cron/*` refusent alors tout appel.

Le journal du conteneur dit pourquoi, sans jamais afficher la valeur :

```
  DEMARRAGE REFUSE : un secret n'en est pas un.

  - AUTH_SECRET est une valeur d'exemple publiee dans le depot : tout le monde la connait.
```

Il n'y a pas de contournement : la correction est de générer une valeur. Entre
16 et 31 caractères, le conteneur démarre en le signalant.

Avec le `docker-compose.yml` du dépôt, un contrôle a lieu plus tôt encore :
`docker compose` refuse de lancer la stack tant que `AUTH_SECRET` ou
`POSTGRES_PASSWORD` manquent dans le `.env`.

Une base injoignable arrête aussi le démarrage (`DATABASE_URL`). Les autres
variables ne sont pas contrôlées au démarrage : une URL publique fausse ou un
jeton d'envoi absent se voient à l'usage.

C'est une protection **anti-déploiement-cassé** : un service qui répond avec
un secret connu de tous est pire qu'un service qui refuse de démarrer.

---

## Aide

- Question sur une variable : [GitHub Discussions Q&A](https://github.com/humanix-cybersecurity/humanix-academie/discussions/categories/q-a)
- Erreur au démarrage : [docs/faq.md](./faq.md) section troubleshooting
- Vulnérabilité de configuration : security@humanix-cybersecurity.fr
