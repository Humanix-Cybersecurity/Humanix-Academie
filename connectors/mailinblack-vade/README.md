# humanix-antiphishing-bridge

Récepteur HTTP qui transforme le signalement d'un message malveillant en formation : les destinataires du message reçoivent, dans Humanix Académie, l'épisode qui correspond à la menace.

> **Bêta.** Ce pont n'a pas été essayé avec un compte Mailinblack ou Vade réel.

## Ce que ce pont est, et ce qu'il n'est pas

C'est un **récepteur générique** : son format d'entrée est défini ici, pas par un éditeur.

Ni Mailinblack ni Vade ne documentent publiquement de webhook sortant qui produirait ce format (centres d'aide, notes de version et guide d'administration lus le 1er décembre 2026) :

- **Vade for M365** documente une API de journaux que le client interroge, avec un jeton OAuth2 (guide d'administration de juin 2023, le dernier lisible sans compte) ;
- **Mailinblack** annonce une API à clés dans ses notes de version, mais sa documentation n'est pas publique ; les alertes que décrit son aide sont des e-mails.

Il faut donc un **relais** entre le filtre de messagerie et ce pont : une relève de cette API, une règle de SIEM ou de SOAR, un script. Ce relais n'est pas fourni.

## Ce qui se passe

1. Votre relais envoie au pont le signalement : qui a reçu le message, de qui, avec quel objet.
2. Le pont le transmet à Humanix (`POST /api/integrations/edr-trigger`, voir `docs/BOUCLE-FERMEE.md`).
3. Humanix choisit la saison d'après le verdict et l'objet, assigne son premier épisode aux destinataires qui ont un compte actif, et les prévient. Une personne ne reçoit pas deux fois la même saison en sept jours, ni plus de deux déclenchements sur la même période.

## Format d'entrée

```http
POST /webhook/<source>
Authorization: Bearer <BRIDGE_TOKEN>
Content-Type: application/json

{
  "recipients": ["a@entreprise.example", "b@entreprise.example"],
  "subject": "Votre facture",
  "from": "compta@fournisseur.example",
  "verdict": "phishing",
  "id": "identifiant-cote-source"
}
```

`<source>` nomme l'outil qui signale (`mailinblack`, `vade`, `mon-siem`…) : lettres minuscules, chiffres, `-` et `_`, 40 caractères au plus.

| Champ        | Obligatoire | Sens                                                                                               |
| ------------ | ----------- | -------------------------------------------------------------------------------------------------- |
| `recipients` | oui         | Adresses des destinataires, 500 au plus. Des objets `{"email": "…"}` sont acceptés aussi.          |
| `subject`    | non         | Objet du message. Humanix le cite aux destinataires, pour qu'il soit reconnu.                      |
| `from`       | non         | Expéditeur (ou `sender`). Jamais cité aux destinataires : il a pu être usurpé.                     |
| `verdict`    | non         | Nature de la détection (ou `category`). Sans verdict, le signalement est tenu pour un hameçonnage. |
| `id`         | non         | Identifiant côté source. Un même identifiant n'est traité qu'une fois par Humanix.                 |

## Réponses

| Code  | Sens                                                                                                                                                                                                      |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `202` | Humanix a traité le signalement. Le corps reprend son statut (`assigned`, `already_done`, `all_throttled`, `no_match`, `no_recipients`, `dry_run`), la saison choisie et ses compteurs. Jamais d'adresse. |
| `204` | Aucune adresse exploitable dans le signalement.                                                                                                                                                           |
| `400` | Corps illisible.                                                                                                                                                                                          |
| `401` | Jeton absent ou faux.                                                                                                                                                                                     |
| `404` | Chemin inconnu.                                                                                                                                                                                           |
| `413` | Corps de plus de 256 Kio.                                                                                                                                                                                 |
| `422` | Plus de 500 destinataires.                                                                                                                                                                                |
| `502` | Humanix a refusé le signalement ou n'a pas répondu.                                                                                                                                                       |

Un `202` n'est pas toujours une formation assignée : `no_recipients` veut dire qu'aucune adresse n'est un compte actif de votre espace, `no_match` qu'aucune saison ne correspond au verdict.

## Ce qui circule

- **Vers Humanix** : les adresses des destinataires, l'expéditeur, l'objet et le verdict. Ni le corps du message ni ses pièces jointes : le pont ne les reçoit pas.
- **Dans le journal du pont** : des statuts et des compteurs, jamais d'adresse.
- Aucune saison n'est suggérée par le pont : Humanix la choisit, il connaît son catalogue. Pour en imposer une, donnez son slug à `HUMANIX_TRIGGER_MODULE` ; une saison inconnue ou non publiée est ignorée par Humanix, qui reprend alors son propre choix.

## Pré-requis

- Une clé API Humanix (offre Pro ou supérieure), à générer dans `/admin/api-keys`.
- Un jeton partagé avec votre relais, `BRIDGE_TOKEN`, de 32 caractères au moins. Par exemple : `openssl rand -hex 32`.
- Python 3 (essayé avec Python 3.11).

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner HUMANIX_BASE_URL, HUMANIX_API_KEY et BRIDGE_TOKEN
```

## Lancement

```bash
set -a && . ./.env && set +a
python humanix_antiphishing_bridge.py
```

Le pont refuse de démarrer sans ses trois valeurs. Il n'écoute que la machine (`127.0.0.1:8081`) : placez-le derrière un proxy HTTPS, qui sera la seule porte d'entrée.

## Essayer sans rien déclencher

Avec `DRY_RUN=1`, Humanix calcule ce qu'il ferait (saison choisie, personnes reconnues, personnes plafonnées) sans rien assigner ni prévenir personne.

```bash
curl -X POST http://127.0.0.1:8081/webhook/essai \
  -H "Authorization: Bearer $BRIDGE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"recipients":["a@entreprise.example"],"subject":"Essai","verdict":"phishing"}'
```

## Tests

```bash
python3 -m unittest discover -s connectors/mailinblack-vade -p 'test_*.py'
```

À lancer depuis la racine du dépôt. Aucune dépendance à installer, aucun appel hors de la machine : `requests` est remplacé par une doublure. Un des tests compare ce que le pont envoie aux exemples de `lib/boucle-fermee/ponts-exemples.json`, que la suite du produit passe à la vraie route ; il est sauté dans une copie du seul dossier.

## Licence

MIT.
