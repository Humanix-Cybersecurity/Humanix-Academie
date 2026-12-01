# humanix-ciso-connector

Connecteur autonome qui synchronise les preuves de conformité (evidence) de **Humanix Académie** vers **CISO Assistant** (intuitem).

> Premier - et à ce jour seul - connecteur natif entre une plateforme française de sensibilisation cyber et un outil GRC open-source.

## À quoi ça sert

Vous gérez votre conformité (ISO 27001, NIS2, RGPD, ANSSI HG) dans CISO Assistant. Vos collaborateurs se forment dans Humanix Académie. Ce connecteur fait le pont :

- récupère les preuves vivantes depuis l'API Humanix (`/api/v1/evidence-export`)
- les transforme au format attendu par CISO Assistant
- crée ou met à jour les evidences dans CISO Assistant via son API REST

Plus de copier-coller manuel. Plus d'Excel partagé. Le score de conformité reflète automatiquement le facteur humain.

## Pré-requis

- Python 3.10+
- Une clé API Humanix (offre Pro ou supérieure - voir `/admin/api-keys`)
- Un jeton d'accès personnel CISO Assistant (version 2.5.8 ou plus récente), créé par une personne qui peut écrire les evidences

## Jeton d'accès personnel

Le connecteur se connecte à CISO Assistant par un jeton d'accès personnel, envoyé tel quel dans l'en-tête `Authorization: Token <jeton>`.

- **Où le créer** (chemin relevé dans la version 4.3.5) : icône du profil, « My profile », « Settings », onglet « Security settings », bloc « Personal Access Tokens », bouton « Generate new token ». Le jeton n'est affiché qu'une fois, à sa création.
- **Durée** : de 1 à 365 jours dans l'interface, 30 par défaut. Le jeton expire : à l'échéance, le connecteur s'arrête sur le message « Jeton CISO Assistant refusé, expiré ou révoqué », jusqu'à ce qu'un nouveau jeton soit placé dans `CISO_TOKEN`.
- **Limites** : cinq jetons en cours au plus par personne ; un compte « tiers » n'y a pas droit.
- **Offre hébergée par l'éditeur de CISO Assistant** : l'API n'y est ouverte qu'aux adresses autorisées (« Settings », « Infrastructure »). L'adresse de la machine qui lance ce connecteur doit y figurer.

`CISO_USERNAME` et `CISO_PASSWORD` ne sont plus lues : retirez-les de votre `.env`.

Ce connecteur n'a pas été essayé contre une instance réelle depuis le passage au jeton : ses tests emploient des doublures.

## Installation

```bash
git clone --depth 1 https://github.com/Humanix-Cybersecurity/Humanix-Academie.git
cd Humanix-Academie/connectors/ciso-assistant
pip install -r requirements.txt
cp .env.sample .env
# renseigner les valeurs dans .env
```

## Utilisation

### Mode dry-run (recommandé pour le premier essai)

```bash
set -a && source .env && set +a
python humanix_ciso_connector.py --framework ISO27001:2022 --dry-run
```

Cela affiche ce qui serait synchronisé sans rien écrire dans CISO Assistant.

### Mode live

```bash
python humanix_ciso_connector.py --framework NIS2
```

### Tous les frameworks supportés

```
ISO27001:2022   ISO/IEC 27001:2022 (Annexe A)
NIS2            Directive UE 2022/2555
RGPD            Règlement UE 2016/679
ANSSI-HG        Guide d'hygiène informatique ANSSI
NIST-CSF        NIST Cybersecurity Framework v2.0 (mapping partiel)
```

### Cron quotidien

```cron
# Tous les jours à 6h, sync NIS2
0 6 * * * cd /opt/humanix-ciso && set -a && . ./.env && set +a && python humanix_ciso_connector.py --framework NIS2 >> /var/log/humanix-ciso.log 2>&1
```

### Debug - sauvegarder le bundle brut

```bash
python humanix_ciso_connector.py --framework RGPD --output bundle.json --dry-run
jq '.evidences[] | {control_ref, status, score}' bundle.json
```

## Comportement

- En cas d'erreur sur un contrôle, le connecteur continue avec les suivants et fait un résumé final.
- Le code retour est `1` si au moins un upsert a échoué, `0` sinon.
- Un jeton refusé (réponse 401 ou 403 au premier appel) arrête le connecteur avant toute écriture.
- Le score écrit dans la description d'une evidence est un pourcentage entier (« 73 % »), ou « non mesuré » quand le contrôle n'a pas de mesure.

## Tests

Sans dépendance à installer ni appel réseau (`requests` est remplacé par une doublure) :

```bash
python3 -m unittest discover -s connectors/ciso-assistant -p 'test_*.py'
```

Voir `test_humanix_ciso_connector.py`.

## Sécurité

- La clé API Humanix donne accès **en lecture** aux preuves de conformité de votre tenant uniquement (cloisonnement strict).
- Aucune PII brute ne transite par ce connecteur : seuls des liens vers les certificats et des métriques agrégées.
- Le jeton CISO Assistant doit être stocké dans un coffre-fort (vault, secret manager) en production. Le connecteur ne l'écrit dans aucun journal, même quand CISO Assistant le recopie dans une réponse d'erreur.

## Licence

MIT - utilisable librement, y compris dans des projets propriétaires ou AGPL.

## Support

- **Bug Humanix** : security@humanix-cybersecurity.fr
- **Bug CISO Assistant** : voir https://github.com/intuitem/ciso-assistant-community
- **Spec technique** : https://github.com/Humanix-Cybersecurity/Humanix-Academie/blob/main/docs/INTEGRATION_CISO_ASSISTANT.md
