# humanix-lucca-connector

Synchronise les personnes de **Lucca** (SIRH français) vers **Humanix Académie** par les routes SCIM v2 de Humanix.

Ce connecteur a été écrit d'après la documentation publique de l'API de Lucca (« List users », lue le 1er décembre 2026). **Il n'a été essayé contre aucun compte Lucca réel** : commencez par `--dry-run`, qui lit Lucca et Humanix sans rien écrire, et relisez le résumé.

## Ce qu'il fait

- **Arrivée** : à partir du premier jour du contrat, le compte Humanix est créé, avec le rôle LEARNER. Humanix lui affecte les parcours obligatoires de l'espace. Aucun courriel n'est envoyé par le connecteur ni par la création du compte.
- **Départ** : le lendemain du dernier jour du contrat, le compte est désactivé. L'historique de formation est conservé.
- **Retour** : une personne de nouveau en poste est réactivée.
- **Nom et service** suivent Lucca à chaque exécution. Les groupes SCIM de Humanix se déduisent du service. Le rôle n'est jamais modifié.

## Ce qu'il ne fait pas

- Il ne touche qu'aux personnes que Lucca rend. Un compte Humanix que Lucca ne connaît pas (créé à la main, compte d'administration) n'est jamais lu ni modifié.
- Il ne crée personne sans adresse de messagerie, ni avant son premier jour.
- Il n'écrit rien quand rien n'a changé.

## Pré-requis

- Python 3.10+
- Une clé d'API Lucca qui lit les utilisateurs.
- Clé API Humanix avec l'écriture SCIM, créée par un compte ADMIN dans `/admin/api-keys` (plan Pro ou supérieur). Une clé ordinaire ne fait que lire : le connecteur recevrait une erreur 403.

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner LUCCA_BASE_URL, LUCCA_API_KEY, HUMANIX_BASE_URL, HUMANIX_API_KEY
```

## Utilisation

```bash
# Essai : lit Lucca et Humanix, n'écrit rien
set -a && source .env && set +a
python humanix_lucca_connector.py --dry-run

# Synchronisation réelle
python humanix_lucca_connector.py

# Une fois par jour suffit : un départ se lit à la date de fin du contrat
0 5 * * * cd /opt/humanix-lucca && set -a && . ./.env && set +a && python humanix_lucca_connector.py >> /var/log/humanix-lucca.log 2>&1
```

Le journal porte les identifiants Lucca des personnes, pas leurs adresses. Le script sort en code 1 si une personne n'a pas pu être traitée.

## Comment un départ est lu

L'API de Lucca n'a ni filtre ni champ qui dise qu'une personne est active. Le connecteur demande `GET /api/v3/users` avec `formerEmployees=true` (sans ce paramètre, Lucca ne rend pas les personnes parties) et lit les dates du contrat :

| Dates du contrat                         | Ce que fait le connecteur                 |
| ---------------------------------------- | ----------------------------------------- |
| `dtContractStart` dans le futur          | rien : la personne n'est pas arrivée      |
| en poste (`dtContractEnd` vide ou futur) | crée le compte, ou le met à jour          |
| `dtContractEnd` aujourd'hui              | rien : le dernier jour est travaillé      |
| `dtContractEnd` passé                    | désactive le compte s'il existe           |
| date illisible                           | rien, et la personne est comptée en échec |

Lucca rend mille personnes par page : le connecteur lit toutes les pages. Sur une réponse 429 (Lucca admet 50 requêtes par minute ; Humanix 200 lectures, 100 modifications et 50 créations par minute), il attend le délai indiqué puis reprend.

## Correspondance Lucca → Humanix

| Champ Lucca                        | Champ Humanix (SCIM)             |
| ---------------------------------- | -------------------------------- |
| `mail`                             | `userName` + `emails[0].value`   |
| `firstName` + `lastName`           | `displayName` + `name`           |
| `department.name`                  | `urn:humanix:...:service`        |
| `dtContractStart`, `dtContractEnd` | `active`                         |
| (à la création seulement)          | `urn:humanix:...:role = LEARNER` |

## Tests

```bash
python3 -B -m unittest discover -s connectors/lucca -p 'test_*.py'
```

Sans dépendance à installer ni appel réseau. Les requêtes d'essai sont aussi passées aux vraies routes SCIM par la suite du produit (`lib/scim/lucca.test.ts`).

## Licence

MIT.
