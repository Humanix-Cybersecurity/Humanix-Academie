# Humanix × CISO Assistant - Community Frameworks

Bibliothèques **CC BY-SA 4.0** publiées par Humanix-Cybersecurity pour
enrichir l'écosystème CISO Assistant (intuitem) avec la couche humaine
de la cybersécurité.

## Contenu

| Fichier                                                 | Type           | Description                                                                                                |
| ------------------------------------------------------- | -------------- | ---------------------------------------------------------------------------------------------------------- |
| `humanix-awareness-catalog-v1.yaml`                     | Référentiel    | Catalogue des 26 modules de sensibilisation Humanix Académie.                                              |
| `humanix-human-threats-catalog-v1.yaml`                 | Menaces        | Catalogue de menaces visant les personnes (fraude au président, vishing, hypertrucage…).                   |
| `mapping-humanix-awareness-to-iso27001-2022.yaml`       | Correspondance | Modules vers les mesures de l'annexe A d'ISO/IEC 27001:2022 (`equal` ou `intersect`).                      |
| `mapping-humanix-awareness-to-nis2-directive.yaml`      | Correspondance | Modules vers les points de l'article 21, paragraphe 2, de NIS2.                                            |
| `mapping-humanix-awareness-to-gdpr.yaml`                | Correspondance | Modules vers des alinéas des articles 5, 24, 25, 32, 33 et 35 du RGPD.                                     |
| `mapping-humanix-awareness-to-anssi-guide-hygiene.yaml` | Correspondance | Modules vers les règles du guide d'hygiène de l'ANSSI.                                                     |
| `mapping-humanix-awareness-to-nist-csf-2.0.yaml`        | Correspondance | Modules vers NIST CSF 2.0 (`PR.AT`).                                                                       |
| `amont/*.tsv`                                           | Référence      | Identifiants des nœuds de chaque référentiel cible dans CISO Assistant `v4.3.5`, et s'ils sont évaluables. |

## Ce qui est vérifié, et ce qui ne l'est pas

- **Vérifié par un test** (`lib/ciso-assistant/correspondances.test.ts`) : chaque source est un module du catalogue ; chaque cible existe dans la bibliothèque du référentiel publiée par CISO Assistant à l'étiquette `v4.3.5`, et c'est un nœud **évaluable**. Les listes de `amont/` sont fabriquées depuis ces bibliothèques (identifiants seuls) ; elles sont identiques à `v3.16.3`.
- **Non vérifié** : ces bibliothèques n'ont été chargées dans aucune instance CISO Assistant. CISO Assistant charge sans erreur une correspondance dont une cible manque ou n'est pas évaluable : la ligne est simplement sans effet. Regardez le résultat après chargement.
- **Limites de l'amont** : la bibliothèque NIS2 de CISO Assistant ne contient que l'article 21 (ni le 20, ni le 23) ; dans celle du RGPD, l'article 39 (missions du DPO) n'a aucun nœud évaluable. Nos correspondances ne peuvent donc pas les viser.
- Le choix de l'alinéa visé pour chaque ligne du RGPD est le nôtre : relisez-le avant de vous y fier.

## Pourquoi ce projet

CISO Assistant fédère une communauté ouverte autour de correspondances
entre référentiels. Humanix Académie y contribue en publiant la
correspondance **couche humaine ↔ contrôles GRC** sous licence CC BY-SA 4.0 :

- on voit quel module traite quel contrôle ;
- l'écart entre « techniquement couvert » et « humainement couvert » devient visible ;
- la correspondance vit du côté ouvert, pas dans la boîte noire d'un éditeur.

## Comment charger ces bibliothèques dans votre instance CISO Assistant

### Méthode 1 - Par l'interface

1. Téléchargez les fichiers YAML de ce dossier.
2. Dans CISO Assistant, **Catalog → Libraries**, puis le bouton d'ajout
   (« Add your own library »).
3. Envoyez `humanix-awareness-catalog-v1.yaml` en premier : les
   correspondances en dépendent.
4. Envoyez ensuite la ou les correspondances voulues. Chaque fichier
   envoyé est chargé aussitôt ; il apparaît dans « Loaded libraries ».

### Méthode 2 - Par l'API

L'API attend un jeton d'accès personnel, créé depuis votre profil
(« My profile → Settings → Security settings → Personal Access Tokens →
Generate new token »), dans l'en-tête `Authorization: Token <jeton>`.
La connexion par compte et mot de passe (`POST` sur l'ancienne route de
connexion) a été retirée de CISO Assistant à la version 3.18.3. Sur
l'offre hébergée par intuitem, l'API n'est ouverte qu'aux adresses que
vous avez autorisées.

```bash
TOKEN="votre jeton d'accès personnel"

# Le nom du fichier est obligatoire : l'API le lit dans Content-Disposition.
curl -X POST "https://ciso.entreprise.example/api/stored-libraries/upload/" \
  -H "Authorization: Token $TOKEN" \
  -H "Content-Disposition: attachment; filename=humanix-awareness-catalog-v1.yaml" \
  --data-binary @humanix-awareness-catalog-v1.yaml

curl -X POST "https://ciso.entreprise.example/api/stored-libraries/upload/" \
  -H "Authorization: Token $TOKEN" \
  -H "Content-Disposition: attachment; filename=mapping-humanix-awareness-to-iso27001-2022.yaml" \
  --data-binary @mapping-humanix-awareness-to-iso27001-2022.yaml
```

L'envoi charge la bibliothèque : il n'y a pas d'étape d'import à part.

### Proposer ces bibliothèques en amont

Les bibliothèques de CISO Assistant vivent dans le dépôt
`intuitem/ciso-assistant-community`, dossier `backend/library/libraries` :
c'est là qu'une contribution se propose. Aucune n'a été proposée à ce
jour. D'ici là, ce dossier est la source de ces fichiers.

## Relations utilisées dans les mappings

Selon le standard CISO Assistant :

- **`equal`** : le module Humanix couvre intégralement et littéralement
  l'exigence du framework cible (cas A.6.3 Sensibilisation où Humanix
  est le cœur de métier).
- **`intersect`** : le module Humanix couvre **une dimension** de
  l'exigence (typiquement la dimension humaine). Le contrôle technique
  associé reste à mettre en place par ailleurs (cas A.8.7 Anti-malware
  où Humanix sensibilise mais l'EDR fait le reste).
- **`subset`** : le module est inclus dans l'exigence (plus restrictif).
- **`superset`** : le module dépasse l'exigence (plus large).

Ces fichiers n'emploient que `equal` et `intersect`.

## Versioning

Chaque YAML porte un champ `version: <int>`, incrémenté à chaque
changement (nouveau module, correspondance corrigée). CISO Assistant
garde la version chargée tant que vous n'en envoyez pas une plus
récente ; une version supérieure est alors proposée en mise à jour, et
cette mise à jour **modifie en place** les objets déjà créés à partir de
la bibliothèque. Faites-la en connaissance de cause.

Les trois correspondances ISO 27001, RGPD et NIS2 sont en version 2
depuis le 1er décembre 2026 : la version 1 visait des identifiants que
CISO Assistant ne connaît pas ou qui désignent autre chose.

Cf. `publication_date` pour la date de publication exacte.

## Licence

**CC BY-SA 4.0** (Creative Commons Attribution-ShareAlike 4.0
International). Reuse autorisé avec :

- attribution claire à Humanix-Cybersecurity SASU,
- partage des éventuelles modifications sous la même licence.

Cette licence permissive vise à encourager :

- les **contributions** (ajouts de modules, correspondances vers
  d'autres référentiels),
- la **réutilisation** par d'autres outils : le format est celui des
  bibliothèques de CISO Assistant, lisible comme tout fichier YAML.

Le **contenu pédagogique** des modules (épisodes MDX, quiz, scénarios)
reste sous AGPLv3 (cf. `LICENSE` à la racine du repo).

## Contact

`contact@humanix-cybersecurity.fr` - Humanix-Cybersecurity SASU
