# humanix-harfanglab-connector

Lit les alertes récentes de **HarfangLab EDR** et signale à **Humanix Académie** les personnes concernées, qui reçoivent une formation sur la famille de menace en cause.

> **Bêta.** Ce connecteur n'a pas été essayé contre un Manager HarfangLab réel.

## Ce qui est vérifié, et ce qui ne l'est pas

- **Vérifié** dans le code de l'intégration Cortex XSOAR écrite par HarfangLab, qui est public : le point d'entrée `/api/data/alert/alert/Alert/`, l'en-tête `Authorization: Token`, les paramètres `limit`, `offset`, `ordering` et `alert_time__gte`, la forme de la réponse.
- **Non vérifié** : le comportement d'un Manager réel. Commencez par `--dry-run`.

## Une alerte ne donne pas d'adresse

Une alerte désigne un compte de session, pas une adresse : `process.username` vaut par exemple `EXEMPLE\jdupont`. Humanix, lui, reconnaît ses comptes par leur adresse. Il faut donc une **table de correspondance**, que vous fournissez :

```text
# compte Windows ; adresse
EXEMPLE\jdupont;jeanne.dupont@entreprise.example
mmartin;m.martin@entreprise.example
```

- Séparateur `;` ou `,`. Une ligne vide ou qui commence par `#` est ignorée, la première ligne utile peut être un en-tête.
- La casse ne compte pas. Un compte écrit sans domaine vaut pour tous les domaines.
- Un compte absent de la table est compté et ignoré. Avec `--dry-run`, ces comptes sont listés, pour compléter la table.
- Les comptes de service (`NT AUTHORITY\…`, comptes de machine) sont toujours ignorés.

## Ce que fait le connecteur

```bash
python humanix_harfanglab_connector.py pull --hours 4 --dry-run
```

1. Il lit les alertes des dernières heures, page par page, 2 000 au plus par passage.
2. Il garde celles de niveau `high` ou `critical` (`--min-level` pour changer) qui ne sont pas classées faux positif.
3. Il traduit chaque compte en adresse par la table.
4. Il envoie à Humanix un déclencheur par famille de menace (`POST /api/integrations/edr-trigger`, voir `docs/BOUCLE-FERMEE.md`) : `ransomware` pour les alertes de type `ransom`, `malware` pour les autres.

Une alerte EDR ne dit pas toujours la technique en cause : la formation poussée est celle de la famille, pas celle d'une technique précise. Humanix choisit la saison ; pour en imposer une, donnez son slug à `HUMANIX_TRIGGER_MODULE` (une saison inconnue ou non publiée est ignorée par Humanix, qui reprend alors son propre choix).

Seules partent vers Humanix les adresses de la table. Ni nom de poste, ni règle, ni ligne de commande. Relancer le script sur les mêmes alertes ne déclenche rien une seconde fois, et Humanix ne pousse pas deux fois la même saison à une personne en sept jours.

`--dry-run` lit les alertes et n'appelle pas Humanix.

## L'ancien sens « push » est retiré

Il postait les preuves de conformité vers une adresse du Manager. Rien de public ne montre que le Manager reçoit des événements externes : sa documentation décrit l'envoi de ses propres événements vers un collecteur. Une tâche planifiée qui appelait cette commande s'arrête maintenant sur une erreur d'usage.

## Pré-requis

- Un jeton d'API HarfangLab qui peut lire les alertes.
- Une clé API Humanix (offre Pro ou supérieure), à générer dans `/admin/api-keys`.
- La table de correspondance.
- Python 3 (essayé avec Python 3.11).

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner HARFANGLAB_*, HUMANIX_*
```

## Tâche planifiée

```cron
# Alertes des quatre dernières heures, toutes les quatre heures
0 */4 * * * python /opt/humanix-hl/humanix_harfanglab_connector.py pull --hours 4
```

Le script rend un code de sortie non nul si HarfangLab ou Humanix refuse ou ne répond pas.

## Tests

```bash
python3 -m unittest discover -s connectors/harfanglab -p 'test_*.py'
```

À lancer depuis la racine du dépôt. Aucune dépendance à installer, aucun appel réseau : `requests` est remplacé par une doublure. Un des tests compare ce que le connecteur envoie aux exemples de `lib/boucle-fermee/ponts-exemples.json`, que la suite du produit passe à la vraie route ; il est sauté dans une copie du seul dossier.

## Licence

MIT.
