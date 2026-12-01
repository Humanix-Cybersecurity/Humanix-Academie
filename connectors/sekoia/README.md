# humanix-sekoia-connector

Pousse les preuves de conformité Humanix vers **Sekoia.io** (SIEM/XDR souverain français) par son API d'ingestion HTTPS.

Ce connecteur a été écrit d'après la documentation publique de l'éditeur (« Ingestion methods > HTTPS > Format », lue le 1er décembre 2026) et le code de son SDK. **Il n'a été essayé contre aucun intake réel** : faites un premier envoi sur un intake de test et regardez ce que Sekoia en garde.

## Ce qui est envoyé

- Un instantané par exécution : une ligne CEF par contrôle du référentiel, avec son statut et sa mesure pour tout l'espace.
- Aucune donnée par personne, aucun événement de signalement : seulement des mesures agrégées.
- L'export Humanix est limité à 10 appels par heure : une exécution par jour suffit.

Ce que le format « CEF » générique de Sekoia garde de nos champs (`cs1` à `cs6`, `cn1`, `cn2`) n'a pas été vérifié.

## Côté Sekoia.io

1. **Configure > Intakes**, puis **+ Intake**.
2. Format : **CEF**.
3. Sur la carte de l'intake, **...** puis **Copy intake key**. La clé d'intake n'est pas l'UUID de l'intake (« Copy intake UUID »).
4. Région : `https://intake.sekoia.io` pour FRA1. Ailleurs, la base est `https://intake.<région>.sekoia.io/api/v1/intake-http` (par exemple `https://intake.fra2.sekoia.io/api/v1/intake-http`) : renseignez-la dans `SEKOIA_INTAKE_URL`.

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner HUMANIX_BASE_URL, HUMANIX_API_KEY, SEKOIA_INTAKE_KEY
```

## Utilisation

```bash
set -a && source .env && set +a
python humanix_sekoia_connector.py --framework NIS2 --dry-run
python humanix_sekoia_connector.py --framework NIS2

# Cron quotidien
0 6 * * * cd /opt/humanix-sekoia && set -a && . ./.env && set +a \
  && python humanix_sekoia_connector.py --framework NIS2 >> /var/log/humanix-sekoia.log 2>&1
```

Le connecteur poste à `<SEKOIA_INTAKE_URL>/batch` le corps `{"intake_key": "…", "jsons": ["ligne CEF", …]}`, par lots de 50. Il ne compte comme reçu que ce que l'intake accuse dans `event_ids`, et sort en code 1 si un événement manque.

## Tests

```bash
python3 -B -m unittest discover -s connectors/sekoia -p 'test_*.py'
```

Sans dépendance à installer ni appel réseau.

## Licence

MIT.
