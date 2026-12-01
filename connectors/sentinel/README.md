# humanix-sentinel-connector

Connecteur autonome qui pousse les preuves de conformité Humanix Académie vers **Microsoft Sentinel** via la Logs Ingestion API.

## À quoi ça sert

À chaque exécution (une par jour suffit), un enregistrement par contrôle du référentiel choisi arrive dans la table personnalisée `HumanixCompliance_CL` : son statut et sa mesure de 0 à 1 pour tout votre espace. Un contrôle sans mesure est envoyé sans score, pas avec un zéro. Le classeur fourni (`humanix-workbook.json`) montre :

- le statut global (conforme, partiel, non conforme) au dernier export ;
- l'évolution du score moyen sur la période choisie ;
- le détail par contrôle ;
- des filtres par espace et par référentiel.

Ce connecteur a été écrit d'après la documentation de Microsoft (« Logs Ingestion API »). **Il n'a été essayé dans aucun espace de travail réel**, le classeur non plus : commencez par `--dry-run`, et regardez les premières lignes arrivées avant de vous fier au classeur.

## Mise en place dans Azure (une fois)

### 1. Point de collecte (Data Collection Endpoint)

Portail Azure → **Monitor** → **Data Collection Endpoints** → **Create**.
Même région que votre espace de travail Log Analytics.
Notez la valeur **Logs ingestion** (URI) : c'est `AZURE_DCE_URL`.

### 2. Fichier d'exemple

Le portail ne prend pas une liste de colonnes : il déduit le schéma d'un fichier d'exemple, un tableau JSON d'enregistrements. Le connecteur sait l'écrire, sans rien envoyer à Azure :

```bash
set -a && source .env && set +a
python humanix_sentinel_connector.py --framework NIS2 --dry-run --output exemple.json
```

(Seules `HUMANIX_BASE_URL` et `HUMANIX_API_KEY` sont nécessaires à cette étape.)

### 3. Table personnalisée et règle de collecte (DCR)

Espace de travail Log Analytics → **Tables** → **Create** → **New custom log (DCR based)**.
Nom : `HumanixCompliance` (le suffixe `_CL` est ajouté).
L'assistant vous demande de créer une règle de collecte (« Create a new data collection rule ») ou d'en choisir une, puis le point de collecte de l'étape 1, puis le fichier `exemple.json`.

Une fois la règle créée : **Monitor** → **Data collection rules** → votre règle → **Overview** → **JSON View** → copiez la valeur `immutableId` : c'est `AZURE_DCR_IMMUTABLE_ID`.

### 4. Inscription d'application

**Microsoft Entra ID** → **App registrations** → **New registration**.
Nom : `humanix-sentinel-connector`.
Récupérez l'identifiant du locataire, l'identifiant de l'application (client) et un secret client.

Sur la règle de collecte : **Access control (IAM)** → **Add role assignment** → `Monitoring Metrics Publisher` pour cette application. Le rôle peut mettre jusqu'à trente minutes à s'appliquer.

### 5. Classeur

Sentinel → **Workbooks** → **Add workbook** → **Edit** → éditeur avancé (`</>`) → collez le contenu de [`humanix-workbook.json`](./humanix-workbook.json) → **Apply**, puis enregistrez.

## Installation du connecteur

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner les 8 variables
```

## Utilisation

```bash
# 1. Test à blanc
set -a && source .env && set +a
python humanix_sentinel_connector.py --framework ISO27001:2022 --dry-run

# 2. Envoi réel
python humanix_sentinel_connector.py --framework NIS2

# 3. Cron quotidien
0 6 * * * cd /opt/humanix-sentinel && set -a && . ./.env && set +a && python humanix_sentinel_connector.py --framework NIS2 >> /var/log/humanix-sentinel.log 2>&1
```

## Vérifier l'arrivée des données

Dans Log Analytics → Logs → exécutez :

```kql
HumanixCompliance_CL
| order by TimeGenerated desc
| take 10
```

## Licence

MIT.

## Support

Le connecteur lit l'export `format=raw` de `/api/v1/evidence-export` · Bug : security@humanix-cybersecurity.fr
