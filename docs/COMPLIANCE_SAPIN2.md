# Loi Sapin II, article 17

> Humanix Académie couvre **une** des huit mesures de l'article 17 : la
> formation (mesure 6), par la saison « Anti-corruption (Sapin II) ». Les sept
> autres relèvent de l'entreprise.

## Ce que la loi impose

L'article 17 de la loi n° 2016-1691 du 9 décembre 2016 s'applique aux
entreprises d'**au moins 500 salariés ET de plus de 100 M€ de chiffre
d'affaires**, seules ou dans un groupe dont la société mère a son siège en
France. Depuis la loi du 13 juin 2025 contre le narcotrafic, il s'applique aussi,
**quelle que soit leur taille**, aux exploitants d'installations portuaires qui
traitent des conteneurs.

Il impose huit mesures contre la corruption et le trafic d'influence :

| #   | Mesure                                                      | Humanix                                                                                      |
| --- | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Code de conduite, intégré au règlement intérieur            | Non                                                                                          |
| 2   | Dispositif d'alerte interne                                 | Non                                                                                          |
| 3   | Cartographie des risques                                    | Non. Elle est propre à l'entreprise, et sert à choisir les groupes à former                  |
| 4   | Évaluation des clients, fournisseurs et intermédiaires      | Non                                                                                          |
| 5   | Contrôles comptables                                        | Non                                                                                          |
| 6   | **Formation des cadres et des personnels les plus exposés** | **Oui**                                                                                      |
| 7   | Régime disciplinaire                                        | Non. Humanix n'enregistre ni le code de conduite de l'entreprise ni l'acceptation de ce code |
| 8   | Contrôle et évaluation interne de ces mesures               | Non. Humanix n'y apporte que le suivi de la formation                                        |

L'Agence française anticorruption (AFA) contrôle le respect de ces mesures, sur
documents et sur place. En cas de manquement, elle peut adresser un
avertissement ou saisir sa commission des sanctions. Celle-ci peut imposer des
corrections, infliger **jusqu'à 200 000 €** à une personne physique et **1 M€** à
une personne morale, et ordonner la publication de sa décision.

## Ce que l'AFA attend de la formation

Ses recommandations ne créent pas d'obligation juridique (paragraphe 8), mais
elles disent comment l'agence lit la loi :

- former l'ensemble des cadres et les personnes les plus exposées, identifiées à
  partir de la cartographie des risques (180 et 189) ;
- mettre au programme le code de conduite et le dispositif d'alerte **de
  l'entreprise** (193) : Humanix ne les connaît pas, c'est à elle de les
  présenter ;
- former à l'arrivée, puis régulièrement (195) ;
- suivre le taux de couverture du public visé et le nombre d'heures de formation
  (199).

## La saison « Anti-corruption (Sapin II) »

Six modules : cadeaux et invitations, conflits d'intérêts, paiements de
facilitation, évaluation des tiers, dispositif d'alerte, corruption visant les
accès et les données.

Elle fait partie du catalogue commercial. Une instance qui n'a pas ce catalogue
n'a pas cette saison : la mesure 6 y est « non évaluée ».

La saison « Fraude au président » n'entre pas dans le calcul. Elle apprend à
reconnaître une escroquerie dont l'entreprise est victime, ce que l'article 17
ne vise pas. Elle reste utile aux mêmes équipes.

## Comment la mesure 6 est évaluée

Le taux est le nombre de modules de cette saison terminés, rapporté au nombre de
modules attendus. Le reste du catalogue n'y change rien.

- **Qui compte** : les comptes actifs d'apprenant et d'encadrement des groupes à
  qui la saison est prescrite. Sans groupe, toute l'organisation.
- **Statut** : conforme à partir de 80 %, partiel à partir de 50 %. Ces seuils
  sont ceux de Humanix : ni la loi ni l'AFA n'en fixent.
- **Non évaluée** : si la saison est absente ou désactivée, ou s'il n'y a
  personne à former.

Les mesures 3, 7 et 8 figurent dans la grille, « non évaluées », avec la raison.
Elles ne comptent jamais comme couvertes : le référentiel Sapin II affiche donc
au mieux une mesure sur quatre.

## Mise en place

1. **Groupes** (`/admin/groupes`) : réunir les cadres et les personnes exposées
   d'après la cartographie des risques.
2. **Modules** (`/admin/modules`) : sur la saison Anti-corruption, cocher ces
   groupes dans « Pour qui ».
3. **Heatmap métier** (`/admin/analytics/heatmap`) : suivre chaque groupe. Une
   case donne la liste nominative en CSV, avec les modules terminés par
   personne.
4. **Référentiels** (`/admin/conformite`) : lire le statut, et la note qui dit
   sur qui porte le taux.

Les preuves partent vers CISO Assistant par le connecteur
(`/admin/integrations/ciso-assistant`), ou se lisent par l'API :

```bash
# Format par défaut : CISO Assistant
GET /api/v1/evidence-export?framework=SAPIN2

# Document OSCAL, valide au schéma officiel du NIST
GET /api/v1/evidence-export?framework=SAPIN2&format=oscal-v1
```

La correspondance est dans `lib/mapping-grc.ts` (constante `SAPIN2`), le calcul
dans `lib/conformite/saison-prescrite.ts`.

## Comment en parler

- Dire que Humanix couvre la formation de l'article 17. Ne pas dire qu'il rend
  conforme à la loi Sapin II.
- Ne pas présenter le plafond de 1 M€ comme l'amende d'un défaut de formation :
  il vaut pour l'ensemble des huit mesures.

## Sources

- [Loi n° 2016-1691 du 9 décembre 2016](https://www.legifrance.gouv.fr/loda/id/JORFTEXT000033558528/)
  sur Légifrance. L'article 17 a été relu le 17 décembre 2026 dans le
  [texte voté par le Parlement](https://www.assemblee-nationale.fr/14/ta/ta0830.asp).
- Loi n° 2025-532 du 13 juin 2025, article 54, III, qui ajoute les exploitants
  portuaires à l'article 17. Lue le même jour dans le
  [texte définitif](https://www.assemblee-nationale.fr/dyn/17/textes/l17t0102_texte-adopte-seance.pdf).
- [Recommandations de l'AFA](https://www.agence-francaise-anticorruption.gouv.fr/acteurs-economiques/les-recommandations-de-lafa-acteurs-economiques),
  version du 4 décembre 2020, avis NOR ECOZ2035293V.
