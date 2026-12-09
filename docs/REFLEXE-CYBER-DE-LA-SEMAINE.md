# Le réflexe cyber de la semaine

Plan d'une expérience de 30 jours autour des missions publiques (`/jouer`).
Ce document décrit ce qu'on compte faire et comment on le mesurera. Rien de ce
qui suit le premier cas n'est encore écrit ni livré.

## L'idée

Faire jouer avant de faire choisir une offre. Un scénario de 90 secondes, sans
compte, depuis l'accueil, LinkedIn, la veille ou la librairie. Une semaine plus
tard, un deuxième cas. Si deux cas donnent envie d'en jouer un troisième à
plusieurs, la personne crée un espace d'équipe.

## Ce qui existe

| Élément                                          | Adresse                            | État                   |
| ------------------------------------------------ | ---------------------------------- | ---------------------- |
| Premier cas, « Ton fournisseur a changé de RIB » | `/jouer/rib-fournisseur`           | livré avec ce document |
| Sa fiche des trois gestes                        | `/jouer/rib-fournisseur/fiche`     | livré                  |
| Sa fiche d'animation de 15 minutes               | `/jouer/rib-fournisseur/animation` | livré                  |
| Adresse courte, vers le cas du moment            | `/jouer`                           | livré                  |

Un cas est une entrée de `lib/missions/catalogue.ts`. L'interface n'en connaît
aucun en particulier, et `lib/missions/catalogue.test.ts` vérifie qu'un nouveau
cas tient dans le format.

## Calendrier

| Jour       | Ce qui se passe                                                                               | Reste à faire             |
| ---------- | --------------------------------------------------------------------------------------------- | ------------------------- |
| J          | Publication du premier cas, bouton principal de l'accueil                                     | rien                      |
| J+7        | Publication du deuxième cas ; « Rejouer avec un autre cas » apparaît de lui-même sur la fiche | écrire le cas             |
| J+7        | Rappel facultatif aux personnes qui l'ont demandé                                             | tout : voir « Le rappel » |
| J+14, J+21 | Troisième et quatrième cas                                                                    | écrire les cas            |
| J+30       | Lecture des trois mesures, décision de poursuivre ou non                                      | rien à construire         |

Cas prévus, dans l'ordre : faux conseiller bancaire, faux QR code de
stationnement, invitation inattendue à partager un fichier.

## Le rappel

Facultatif, et seulement sur inscription volontaire : une case à cocher et une
adresse, proposées après le débrief, jamais avant. Il n'existe pas aujourd'hui.

Ce qu'il demande, et qui n'est pas dans ce lot :

- une table pour l'adresse, la date de la demande et le texte accepté, donc un
  changement de schéma ;
- une confirmation par un lien, pour ne pas écrire à une adresse saisie par un
  tiers ;
- un lien de désinscription dans chaque message, et la purge de l'adresse à la
  fin de l'expérience ;
- une tâche planifiée pour l'envoi.

La liste « Anecdotes » existante (`lib/anecdotes`) a déjà la table, le lien
de désinscription en un clic et l'envoi planifié du lundi. Elle n'a ni
confirmation de l'adresse, ni purge. La piste la moins coûteuse est de partir
d'elle, avec un consentement propre à ce rappel et ces deux ajouts, plutôt que
d'en construire une seconde.

## Les trois mesures

Chaque étape d'une mission a sa propre adresse. La mesure d'audience déjà en
place (Plausible ou Matomo, selon l'instance) compte donc les pages vues sans
qu'on ajoute ni événement, ni traceur, ni identifiant.

### 1. Part des visites qui terminent un scénario

- **Numérateur** : visites qui voient `/jouer/<cas>/fiche?suite=1`, c'est-à-dire
  la fiche ouverte depuis le débrief.
- **Dénominateur** : visites qui voient `/jouer/<cas>`.
- **Fenêtre** : par semaine, du lundi au dimanche, et sur les 30 jours.
- **Lecture** : l'entonnoir de l'outil de mesure, en trois marches :
  `/jouer/<cas>`, `/jouer/<cas>/decision/*`, `/jouer/<cas>/fiche`.
- **Limites** :
  - Plausible, dans sa configuration par défaut, ignore les paramètres
    d'adresse : la marche « fiche » compte alors aussi les arrivées par un
    lien partagé. Tant que ce n'est pas réglé dans l'outil, la marche
    « décision » est la plus fiable pour dire qu'un scénario a été joué.
  - Avec Plausible hébergé par son éditeur, la mesure ne se charge qu'après
    accord dans le bandeau (`components/PlausibleLoader.tsx`). On mesure donc
    les visites qui ont accepté, pas toutes les visites. Le rapport entre
    marches reste lisible ; les volumes sont sous-estimés.

### 2. Part des joueurs qui terminent un deuxième cas à J+7

- **Numérateur** : personnes qui ont terminé le premier cas, puis un deuxième
  entre 5 et 10 jours plus tard.
- **Dénominateur** : personnes qui ont terminé le premier cas.
- **Fenêtre** : cohorte de la première semaine, retour observé jusqu'à J+10.
- **Limite, et elle est de fond** : cette mesure n'est pas calculable
  proprement aujourd'hui. Reconnaître la même personne à sept jours d'écart
  demande un identifiant : un cookie, une empreinte du navigateur ou un
  compte. Les missions n'en posent aucun, exprès, et la mesure d'audience sans
  cookie ne relie pas deux visites séparées de plus d'une journée.

  On n'ajoute pas de traceur pour l'obtenir. Deux mesures approchées, sans
  identifiant :

  - **Par le rappel** : parmi les personnes inscrites au rappel, part de celles
    qui ouvrent le deuxième cas depuis le lien du message (un lien propre au
    rappel, le même pour tout le monde, pas un lien par personne). Dénominateur :
    rappels envoyés. C'est une part des inscrits, pas des joueurs.
  - **Par le volume** : visites du deuxième cas pendant sa première semaine,
    rapportées aux scénarios terminés la semaine précédente. C'est un rapport
    de volumes, pas un taux de retour : des personnes nouvelles y entrent.

  Dire laquelle des deux on lit, à chaque fois qu'on cite un chiffre.

### 3. Part des espaces créés où deux personnes distinctes jouent

- **Numérateur** : espaces créés pendant la fenêtre où au moins deux comptes
  distincts ont chacun terminé au moins un épisode dans les 14 jours qui
  suivent la création.
- **Dénominateur** : espaces créés pendant la fenêtre (offre Starter comprise).
- **Fenêtre** : espaces créés de J à J+30, observés jusqu'à J+44.
- **Source** : la base du produit, tables `Tenant` et `Progress`
  (`status = COMPLETED`, comptes distincts par espace). Un décompte agrégé,
  sans nom ni adresse ; aucun outil à ajouter.
- **Limite** : la mesure ne sait pas si l'espace a été créé après une mission.
  Pour le savoir sans suivre personne, le lien « Créer un espace Starter » de
  la fiche peut porter une origine (`?origine=mission`) enregistrée à la
  création de l'espace : une colonne de plus, donc un changement de schéma, à
  décider à part.

## Ce qu'on ne fera pas

- Poser un cookie ou calculer une empreinte pour suivre un joueur anonyme.
- Demander une adresse avant le débrief.
- Écrire à quelqu'un qui n'a pas demandé le rappel.
- Publier un classement, nominatif ou non, des décisions prises.
