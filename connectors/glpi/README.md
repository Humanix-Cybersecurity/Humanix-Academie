# humanix-glpi-bridge

Microservice HTTP qui transforme les **webhooks signés Humanix** en **tickets GLPI** (ITSM open-source français).

## À quoi ça sert

Quand une personne signale un message suspect dans Humanix, un ticket GLPI est créé, en urgence haute, dans l'entité que vous indiquez et, si vous la renseignez, dans la catégorie de votre choix. Le pont ne pose ni groupe ni technicien : c'est à vos règles GLPI d'aiguiller le ticket.

Ce pont a été écrit d'après la documentation de l'API de GLPI et son code source. **Il n'a été essayé contre aucune instance GLPI réelle** : faites un premier essai sur une instance de test.

## Pré-requis

- Python 3.10+
- GLPI 10.x. Dans **Configuration → Générale → API** : « Activer l'API Rest » et « Activer la connexion avec un jeton externe ». À partir de GLPI 11, `apirest.php` est l'« API legacy », à activer à part (« Activer l'API REST legacy »).
- Un compte technique GLPI et son jeton : **Mes préférences → Clefs d'accès distant → Jeton d'API**.
- Facultatif : un jeton d'application. Il appartient à un **client de l'API** (« Ajouter un client de l'API », champ « Jeton d'application »), pas à un compte. Laissez `GLPI_APP_TOKEN` vide si votre client de l'API n'en a pas.
- Une instance Humanix configurée pour pousser des webhooks signés HMAC

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner HUMANIX_WEBHOOK_SECRET, GLPI_BASE_URL et GLPI_USER_TOKEN ;
# GLPI_APP_TOKEN, GLPI_ENTITY_ID et GLPI_ITIL_CATEGORY_ID sont facultatives
```

## Lancement

```bash
set -a && source .env && set +a
python humanix_glpi_bridge.py
# Écoute sur :8080 (configurable via PORT)
```

Pour la production, déployer derrière un reverse proxy HTTPS (HAProxy, Nginx, Caddy) et exposer sur un sous-domaine, par exemple :

```
https://humanix-bridge.entreprise.example/webhook
```

## Configuration côté Humanix

Dans `/admin/integrations` → **Nouveau webhook** :

- **Type** : Generic
- **URL** : `https://humanix-bridge.entreprise.example/webhook`
- **Secret** : copier `HUMANIX_WEBHOOK_SECRET` du `.env`
- **Events** : `phishing.reported`, `phishing.campaign_completed`, `evidence.exported`

## Mapping events → tickets

| Event Humanix                 | Ticket GLPI                   | Urgence     |
| ----------------------------- | ----------------------------- | ----------- |
| `phishing.reported`           | "Phishing signalé par <user>" | Haute (4)   |
| `phishing.campaign_completed` | "Campagne phishing terminée"  | Moyenne (3) |
| `evidence.exported`           | "Bundle GRC exporté"          | Basse (2)   |

L'échelle est celle de GLPI : 5 très haute, 4 haute, 3 moyenne, 2 basse, 1 très basse. Si un niveau est désactivé dans votre matrice, GLPI le ramène à « moyenne ».

## Sécurité

- Vérification HMAC-SHA256 obligatoire (rejette les payloads non signés ou avec mauvaise signature, en `timing-safe`)
- Le sujet et l'expéditeur d'un message signalé sont ceux du courriel d'un attaquant : tout ce qui vient du webhook est échappé avant d'entrer dans le contenu du ticket, que GLPI lit comme du HTML
- Corps limité à 256 Kio, refusé avant lecture au-delà
- Pas d'écriture sur disque (sans état)
- Tokens GLPI uniquement dans `.env` (jamais dans le code)

## Tests

```bash
python3 -B -m unittest discover -s connectors/glpi -p 'test_*.py'
```

Sans dépendance à installer ni appel réseau : `requests` est remplacé par une doublure, et les webhooks d'essai sont ceux que le produit émet et signe (`lib/webhooks/glpi-exemples.json`).

## Licence

MIT.
