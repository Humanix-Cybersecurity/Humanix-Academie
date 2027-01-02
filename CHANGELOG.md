# Changelog - Humanix Académie

Toutes les évolutions notables du produit, classées par version. Conforme
[Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) +
[SemVer](https://semver.org/lang/fr/).

---

## [1.23.0] - 2027-01-02 🔐 Connexion et consoles renforcées, second facteur à toute connexion, grilles de conformité plus justes

Quarante-trois commits depuis la 1.22.2 (PR 1134 à 1136, 1143, 1146, 1150 à
1166 et 1170 à 1190). Le premier motif de cette version est la sécurité de la
connexion et des consoles : chaque preuve signée ne vaut plus que pour son
usage, chaque page de `/admin` et de `/superadmin` contrôle son accès
elle-même, comme les actions et les routes de la console de la plateforme, et
la session d'un compte suspendu se ferme partout. **Toute instance est
concernée depuis la 1.0.0 : mise à jour recommandée sans attendre.** Un compte
qui change d'adresse ou d'espace repart d'un lien de connexion. Un compte
protégé par un code TOTP le saisit désormais aussi après un lien de connexion
ou un compte externe, « Forcer la 2FA » s'applique dès la connexion, et le
second facteur attendu ferme aussi les routes et les actions. Les routes SCIM
répondent par un refus là où elles levaient une erreur, et un compte anonymisé
n'existe plus pour l'annuaire. Trois lots remettent les grilles de conformité
d'accord avec leurs libellés : **le statut de plusieurs contrôles change à la
mise à jour, dans la console puis dans CISO Assistant.** Un achat encaissé ne
reste plus sans espace ni alerte, l'enregistrement d'une marque aboutit, une
connexion faite sur le sous-domaine d'un espace arrive dans cet espace, le
mode sombre retrouve les couleurs que sa feuille de style lui prévoyait, et la
page de sécurité a une place pour remercier les personnes qui signalent une
faille. `next` passe en 16.5.3, avec sa version de sécurité du 15 décembre
2026, et l'image publiée lit son adresse dans le conteneur. **Aucun changement
de schéma.**

### Security

- **Chaque preuve signée de la connexion ne vaut que pour son usage.** Quatre
  cookies portent une preuve signée à partir de `AUTH_SECRET` : le défi
  d'enrôlement d'une clé de sécurité, le défi de connexion par clé, la preuve
  qu'une clé vient d'être présentée et la preuve qu'un second facteur vient
  d'être vérifié. Chacun a maintenant sa propre clé de signature, dérivée de
  `AUTH_SECRET`, et son enveloppe porte le nom de son usage : une preuve n'est
  acceptée que là où elle est attendue. Les noms des cookies, leurs durées et
  `AUTH_SECRET` ne changent pas. (#1164)
- **Chaque page des consoles contrôle son accès elle-même.** Les 70 pages de
  `/admin` et de `/superadmin` vérifient en première instruction, avant toute
  lecture, la session, le rôle et l'espace actif, et pour la console de la
  plateforme la clé de sécurité et sa preuve récente. Ce contrôle vivait dans
  le gabarit de chaque console, que Next ne rejoue pas à chaque navigation. Un
  test lit les sources et refuse une page de console qui ne commence pas par
  sa garde. L'action d'inscription en libre-service respecte aussi la coupure
  d'urgence `SIGNUP_BLOCK_SELF_SERVICE`. Rien ne change à l'écran. (#1165)
- **Les actions et les routes de la console de la plateforme contrôlent leur
  accès.** La règle des pages vaut maintenant pour ce que la console exécute
  sans rendre de page : ses 18 actions serveur et ses deux routes commencent
  par la même garde, qui demande une session de la plateforme, une clé de
  sécurité enregistrée et une preuve de clé récente. Un refus répond comme une
  page, sans rien lire ni écrire. Un test lit les sources et refuse une action
  ou une route de la console qui ne commence pas par sa garde. La console d'un
  espace n'est pas modifiée. (#1177)
- **La session d'un compte suspendu ou supprimé se ferme partout.** Dès la
  requête suivante, les pages renvoient vers la connexion, les routes
  répondent par un refus (401), et le cookie de session est retiré. (#1166)
- **Un compte qui change d'adresse ou d'espace repart d'un lien de
  connexion.** Les moyens de connexion d'un compte valent pour l'adresse et
  l'espace où ils ont été posés. Quand le compte est rattaché à un autre
  espace, ou que l'annuaire change son adresse (SCIM, `PUT` et `PATCH`), il ne
  garde que son adresse : mot de passe, second facteur, codes de secours, clés
  d'accès, jetons de réinitialisation et identités externes liées sont retirés
  dans la même écriture que le changement, et les sessions ouvertes se
  ferment. L'adresse n'est plus réputée vérifiée tant que personne n'a reçu de
  lien à la nouvelle adresse. Un compte qui détient un accès à un autre espace
  ne change pas d'adresse par SCIM : la demande reçoit une erreur 403. À
  l'inscription en libre-service, l'adresse devient vérifiée à la première
  connexion par lien, comme pour un compte invité ou provisionné. (#1175)
- **Le second facteur est demandé quel que soit le moyen de connexion.** Un
  compte qui a activé le code TOTP le saisit aussi après un lien de connexion
  reçu par e-mail ou un compte externe, sur la page `/connexion/2fa`, par un
  code de son application ou un code de secours. « Forcer la 2FA » s'applique
  à la connexion : un compte à qui elle est imposée, et qui ne l'a pas encore
  configurée, le fait avant d'entrer. Rien ne change pour une connexion par mot
  de passe et code, ni par clé d'accès : le second facteur y est déjà vérifié.
  La preuve vaut douze heures, la durée d'une session. Les essais sont limités
  à dix par quart d'heure et par compte, et inscrits au journal d'audit.
  (#1136)
- **Le second facteur attendu ferme aussi les routes et les actions.** Tant
  que le code n'est pas prouvé, la lecture de session ne rend pas de session :
  les routes d'API et les actions serveur sont couvertes comme les pages, sans
  garde à ajouter dans chacune. Quand le second facteur est imposé, la session
  ne s'ouvre qu'après un code vérifié. Un second facteur actif ne se remplace
  pas par un nouvel enrôlement : il se désactive d'abord, ou se fait
  réinitialiser par une personne qui administre l'espace. À la déconnexion,
  les preuves du second facteur et de la clé sont effacées avec la session,
  sur l'hôte principal comme sur le sous-domaine d'un espace. (#1176)
- **La destination après le second facteur reste sur le site.** Une fois le
  code vérifié, l'écran du second facteur renvoie vers une destination. Elle
  est désormais lue comme le navigateur la lira, avec l'analyse d'adresse de
  la norme URL, et rendue sous sa forme normalisée : seule une adresse de ce
  site est gardée, et toute autre valeur mène à la page d'orientation, comme
  une destination absente. Une destination ordinaire du site est suivie comme
  avant. (#1174)
- **`js-yaml` 3.15.3 et 4.3.3.** L'avis GHSA-2xrw-5p2q-h55j
  (CVE-2026-162278), de gravité haute, vise les versions précédentes.
  L'analyse planifiée le signalait depuis le 31 décembre 2026. Le produit ne
  lit du YAML que dans l'en-tête de ses propres fichiers de contenu, par
  `gray-matter` ; l'autre copie sert à ESLint. (#1172)
- **`next` 16.5.3.** Elle apporte la version de sécurité 16.5.2 du 15 décembre
  2026, que la 1.22.2 annonçait : huit avis, cinq de gravité haute et trois de
  gravité moyenne (CVE-2026-154798 à CVE-2026-154801 et CVE-2026-154807 à
  CVE-2026-154810). Trois étaient parés depuis la 1.22.1 : les routes à flux
  répondent elles-mêmes à `HEAD`, et l'optimiseur d'images ne lit que les
  images statiques du produit. Un ne vise que les applications hébergées chez
  Vercel. Trois demandent une configuration que le produit n'a pas : un
  dossier de sortie déplacé dans un dossier servi, des polices téléchargées à
  la construction, un proxy qui décide sur des paramètres de requête. Le
  dernier, GHSA-v7pf-f7p7-pj9g, de gravité moyenne, vise un lien dont la cible
  suivrait une saisie : la montée le ferme. `eslint-config-next` suit en
  16.5.3. (#1143)

### Added

- **Une place pour remercier qui signale une faille.** `SECURITY.md` promet à
  qui signale une faille son nom au Hall of Fame, et la page
  `/securite/rapport-audit` un crédit : aucune des deux n'avait de place pour
  un nom. Une seule liste alimente désormais une section « Signalements et
  remerciements » sur `/securite`, un bloc « Personnes remerciées » sur
  `/securite/rapport-audit`, le tableau de `SECURITY.md` et le journal de la
  version corrigée. Première entrée : Ahmad Mubarak Alanazi, pour le
  signalement corrigé dans la 1.22.2 (avis GHSA-3w49-4mmv-h797). Son nom mène à
  la page qu'il a choisie. Un test tient ces textes ensemble, et refuse une
  adresse enrobée par une messagerie. (#1150, #1156)
- **Une alerte quand l'archive du journal d'audit ne passe plus.** Le script
  d'archive passe chaque nuit, et rien ne lisait son journal : une archive en
  échec, ou qui n'est plus lancée, ne prévenait personne pendant que la purge
  continuait. La règle 19 de `infra/grafana/provisionner-alertes.py`, décrite
  dans `docs/ALERTES-GRAFANA.md`, alerte quand aucune réussite n'est vue
  depuis 26 heures. Le script refuse aussi un numéro de règle inconnu, au
  lieu d'imprimer un script sans règle. (#1170)

### Changed

- **Sapin II : seule la formation est jugée, sur la saison Anti-corruption.**
  La grille jugeait quatre mesures de l'article 17 avec des données de
  cybersécurité : une organisation pouvait afficher et exporter des mesures
  couvertes sans un seul module anti-corruption terminé. La mesure de
  formation est maintenant jugée sur la saison Anti-corruption et sur les
  personnes à qui elle est prescrite ; les trois autres sont « non évaluées »,
  avec la raison. La carte Sapin II affiche au mieux 25 %. Le document Sapin II
  et le manifeste, qui promettaient plus que le produit, sont repris d'après la
  loi et les recommandations de l'Agence française anticorruption. (#1134)
- **Dix-sept contrôles sont jugés sur leur propre saison.** Dans les grilles
  ANSSI, RGPD, NIST et NIS2, ils annonçaient une saison ou un public précis et
  affichaient tous le taux du catalogue entier. Chacun est maintenant jugé sur
  la saison, ou les modules, qui en traitent : toute l'organisation s'il vise
  tout le monde, les seules personnes à qui la saison est prescrite s'il vise
  un public précis. Sans la saison au catalogue, ou si elle est désactivée, la
  mesure est « non évaluée ». La note de la preuve nomme la saison et dit sur
  qui porte le taux. Références, noms et seuils ne changent pas. (#1155)
- **Douze indicateurs mesurent ce qu'ils annoncent.** Neuf contrôles des
  grilles ISO 27001, ANSSI et SOC 2 cherchaient un module de la marketplace
  qui n'existe pas et affichaient 0 % pour tout le monde ; trois autres
  affichaient le score de maturité sous un autre libellé. Sept sont maintenant
  jugés sur la saison ou le module qui en traite. L'authentification forte
  (ANSSI M16, SOC 2 CC6.1) compte les comptes actifs qui ont un mot de passe et
  un code TOTP, ou une clé d'accès qui vérifie la personne. Un code TOTP sans
  mot de passe n'est pas compté : il vient après un lien reçu par e-mail ou un
  compte externe, et le lien comme le code sont des choses que l'on possède,
  pas deux facteurs différents. M11 et M12 deviennent « non évalués », M20
  rejoint les mesures hors périmètre. La page `/admin/utilisateurs` compte
  avec la même règle, pour que le chiffre s'y vérifie. (#1159)
- **La démo sort des moteurs de recherche.** Elle sert les mêmes pages que la
  production et se déclarait indexable. Une instance en `DEMO_MODE=true`
  répond maintenant avec l'en-tête `X-Robots-Tag: noindex`, images et PDF
  compris, et son plan du site n'annonce plus rien. La balise robots de ses
  pages dit le même mot que l'en-tête ; les pages construites avec l'image
  gardent la balise de la construction, et l'en-tête les couvre. `robots.txt`
  laisse toujours lire les pages, sans quoi cette consigne resterait
  invisible. Rien ne change en production. (#1135, #1185)
- **Le complément Outlook n'est plus annoncé livré.** Son volet ne peut pas se
  charger dans Outlook : la politique de sécurité de l'instance refuse son
  affichage dans un cadre et ses scripts. Le hub des connecteurs, la page du
  complément, `/presse`, `/comparatif` et le README le disent « pas encore
  utilisable », et le hub compte 7 connecteurs livrés au lieu de 8. Un test
  garde ce statut tant que la cause est là. Aucun en-tête de sécurité n'est
  modifié. (#1187)
- **87 formulations deviennent épicènes.** Elles accordaient au masculin la
  personne à qui l'interface s'adresse : « Vous êtes connecté avec un autre
  compte » devient « Votre session est ouverte avec un autre compte », « Vous
  serez notifié de sa réponse » devient « Sa réponse vous sera notifiée ».
  Pages publiques, console, composants, parcours des enfants, test NIS2,
  exercices de crise et courriels sont repris. Le sens, le tutoiement ou le
  vouvoiement de chaque écran ne changent pas. (#1183, #1184)

### Fixed

- **Un achat encaissé ne reste plus sans espace ni alerte.** Le paiement d'un
  achat en ligne pouvait être encaissé alors que l'ouverture de l'espace était
  refusée ensuite : offre Starter, adresse qui a déjà un compte dans un
  espace, nom d'organisation sans lettre latine ni chiffre. Ces trois cas sont
  refusés avant tout paiement, avec leur message, et `/souscrire` renvoie
  l'offre Starter vers `/signup`. Si un premier paiement encaissé ne peut pas
  être appliqué, l'abonnement est arrêté chez Mollie et la plateforme reçoit
  un courrier qui dit quoi vérifier. Le remboursement reste un geste humain.
  (#1171)
- **L'enregistrement d'une marque aboutit.** Enregistrer la marque blanche
  d'un espace, sur `/admin/marque-blanche`, ou celle d'un client du portail
  revendeur échouait à chaque fois depuis la création des deux écrans, le
  13 juin 2026 : la page laissait place à l'écran d'erreur, et rien n'était
  écrit. L'enregistrement aboutit, avec sa confirmation et son entrée au
  journal d'audit, et l'envoi d'un logo et d'un favicon fonctionne. Dans le
  portail revendeur, le lien « Fiche » ouvre de nouveau la fiche du client, et
  la gestion déléguée revient sur cette fiche avec sa confirmation. Un test
  lit chaque écriture en base du dépôt et refuse un nom de colonne inconnu.
  (#1173)
- **La connexion par mot de passe demande le code du second facteur.** Un
  compte qui a un mot de passe et un code TOTP ne pouvait pas se connecter par
  mot de passe : après un mot de passe juste, l'écran affichait une erreur de
  configuration au lieu de demander le code. Il fallait passer par un lien de
  connexion ou une clé d'accès. Le champ du code s'affiche désormais, et trois
  autres messages retrouvent leur texte : code invalide, compte verrouillé,
  trop de tentatives. Rien ne change à ce qui est vérifié. (#1163)
- **Une connexion faite sur le sous-domaine d'un espace arrive dans cet
  espace.** Sur une instance où `AUTH_URL` désigne l'adresse racine, ce que
  règle toujours le compose, une connexion par mot de passe faite sur le
  sous-domaine d'un espace arrivait sur l'accueil public de la racine, session
  ouverte ; une connexion par lien aussi. Les cinq connexions de la page (mot
  de passe, clé, lien, Microsoft, Google) confient maintenant un chemin,
  `/post-login`, la page qui renvoie déjà chaque compte vers son espace.
  Aucune adresse de retour n'est élargie. (#1178)
- **Un compte supprimé quitte les listes de destinataires.** Une liste de
  destinataires de simulation garde en clair l'adresse, le nom et le service
  lus dans le fichier importé. Quand le compte d'une personne était supprimé,
  ses lignes étaient détachées, pas retirées. La suppression d'un compte, par
  la console de l'espace, par la personne depuis son profil ou par l'annuaire,
  retire maintenant ses lignes dans la même écriture. Aucune campagne ne
  visait ces lignes. Celles que des suppressions antérieures ont laissées ne
  sont pas reprises : rien ne les distingue d'un destinataire importé sans
  compte. (#1179)
- **SCIM : un compte anonymisé n'existe plus pour l'annuaire.** La purge de
  rétention anonymise un compte resté inactif et garde sa ligne, que les
  routes SCIM traitaient comme un compte ordinaire. Comme le prévoit la RFC
  7644 (section 3.6) pour une ressource supprimée que le service conserve,
  toute opération qui la vise répond 404, et elle ne figure plus dans la liste
  des comptes ni parmi les membres d'un groupe. La page `/integrations/scim`
  dit ce que l'annuaire reçoit et le geste à faire si la personne revient.
  (#1180)
- **SCIM : un filtre que le serveur ne sait pas évaluer répond 400.**
  Plusieurs familles de filtres bien formés faisaient répondre la liste des
  comptes par une erreur du serveur : une valeur d'un autre type que
  l'attribut, `null` ou le test de présence `pr` face à un attribut toujours
  renseigné, un texte que la base ne range pas. Ils répondent 400
  `invalidFilter`, comme le demande la RFC 7644 (section 3.4.2.2), ou 200 pour
  `pr`. Les recherches `co`, `sw` et `ew` se font à la lettre : `%` et `_` n'y
  sont plus des jokers. (#1181)
- **SCIM : un texte que la base ne sait pas ranger est refusé.** Un
  identifiant ou un texte à écrire qui porte l'octet nul, ou une moitié de
  paire UTF-16 sans l'autre, faisait répondre les routes par une erreur du
  serveur. Un tel identifiant répond 404, comme un identifiant inconnu ; une
  création, un remplacement ou une modification répond 400 `invalidValue`, et
  rien n'est écrit. Tout texte que la base range est écrit tel quel, accents
  et émojis compris. (#1182)
- **Les compléments Outlook et Gmail désignent le produit.** Ils nommaient le
  domaine de la vitrine de la société, qui ne sert ni le produit ni son API :
  le signalement partait vers une adresse qui répond 404. Le volet Outlook
  poste maintenant sur l'instance qui le sert, et le manifeste comme le module
  Gmail nomment le domaine du produit. Quatre pages du produit écrites sous le
  domaine de la vitrine, dans `/famille`, une affiche et deux documents, sont
  corrigées. (#1186)
- **L'adresse de l'instance ne retombe plus sur la vitrine.** Treize lectures
  de `NEXT_PUBLIC_APP_URL` prenaient pour valeur par défaut le domaine de la
  vitrine de la société, qui ne sert aucune page du produit. Une instance qui
  ne règle pas la variable écrivait sous ce domaine son plan du site, ses
  données structurées, les liens de ses webhooks, le QR code de ses affiches
  de quishing et le lien de ses invitations « famille ». Ces lectures passent
  par la fonction qui donnait déjà son adresse au webhook de paiement et à
  SCIM : `NEXT_PUBLIC_APP_URL`, puis `NEXT_PUBLIC_BASE_URL`, puis `AUTH_URL`,
  une variable vide valant absente, puis le domaine du produit. Un test
  interdit qu'une adresse de la vitrine revienne en valeur de repli. (#1188)
- **L'adresse de l'instance se lit à un seul endroit.** Vingt-quatre lectures
  directes de `NEXT_PUBLIC_APP_URL` portaient chacune sa valeur de repli : le
  domaine du produit, `http://localhost:3000` ou une chaîne vide. Dans l'image
  que publie le dépôt, construite avec la variable vide, une instance écrivait
  des liens vers `http://localhost:3000` dans les courriels de rappel,
  l'annonce du certificat et la notification de la boucle fermée, et des liens
  relatifs, donc morts dans un courriel, dans la lettre des anecdotes, les
  invitations envoyées depuis `/superadmin`, le lien suivi d'une simulation de
  phishing et l'export DPO. Elle répondait par une erreur 500 après un
  désabonnement de la lettre des anecdotes, et n'envoyait aucun rapport
  mensuel au comité de direction. Ces lectures passent par la fonction
  partagée : `NEXT_PUBLIC_APP_URL`, puis `NEXT_PUBLIC_BASE_URL`, puis
  `AUTH_URL`, une variable vide valant absente, puis le domaine du produit. Un
  test tient la liste des endroits où la variable se lit encore, avec leur
  nombre de lectures, et refuse qu'un module qui la lit parte dans le code
  envoyé au navigateur. (#1190)
- **L'image publiée lit son adresse dans le conteneur.** `NEXT_PUBLIC_APP_URL`
  et `NEXT_PUBLIC_BASE_URL` étaient figées vides à la construction de
  l'image : les régler dans le conteneur ne changeait rien. Elles y sont
  maintenant lues par le serveur en service. Une valeur non vide passée à la
  construction, celle des fichiers compose, reste écrite dans le code comme
  avant. (#1189)
- **Le mode sombre retrouve ses couleurs par défaut.** Depuis le passage à
  Tailwind 4, les couleurs de remplacement prévues par la feuille de style ne
  s'appliquaient plus : titres bleu marine sur fond sombre, cartes blanches
  dans une page sombre. Elles s'appliquent de nouveau, survols compris, et
  vingt-sept fichiers d'écrans sont repris un à un. Mesuré sur 152 pages
  servies en local, sous le seuil AA de contraste : 1 290 textes avant et 313
  après en mode sombre, 1 011 avant et 778 après en mode clair. Aucun texte ne
  passe sous le seuil à cause du changement. (#1154)
- **Les titres du rapport d'audit et une étiquette du certificat se lisent en
  mode sombre.** Sur `/securite/rapport-audit`, vingt textes restaient en bleu
  marine sur le fond sombre, à un contraste de 1,4 à 1,7 pour 1 : ils passent
  de 7 à 8 pour 1. Sur `/certificat`, l'étiquette de la section NIS2 passe de
  1,3 à 8,2 pour 1. Un test relit les écrans : un texte dans la couleur
  primaire que la feuille ne remplace pas dit sa couleur de mode sombre.
  (#1153, #1158)
- **Le fil d'Ariane de la console suit le menu et ne mène qu'à des pages.**
  Trois maillons menaient à une page absente, et 23 des 38 pages du menu
  s'affichaient sous un autre nom que dans le menu, le plus souvent un morceau
  d'adresse. Le fil ne garde qu'un maillon par page, et une page n'a plus
  qu'un nom, lu par la barre latérale et par le fil. Un test compare ces noms
  aux pages présentes. Sur le tableau de bord, deux maillons de même adresse
  ne partagent plus la même clé. (#1152, #1157)
- **Le formulaire des clés d'API garde « 90 jours » par défaut.** Quand on
  arrivait sur la page par le menu, la liste d'expiration retombait sur « Sans
  expiration » après chaque création : la clé suivante pouvait ne jamais
  expirer sans qu'on l'ait choisi. (#1151)
- **Un seul client de base de données par processus.** Next compile le code du
  serveur en plusieurs ensembles, et chacun recevait sa propre copie des
  modules : une version de production ouvrait deux réserves de connexions à la
  base au lieu d'une, et autant pour le client de lecture seule quand il a sa
  propre adresse. Le client, le résolveur de secrets, le compteur des exports
  et le regroupement des synchronisations vers CISO Assistant sont maintenant
  uniques par processus. (#1162)
- **Les tests de la licence ne dépendent plus de la date du jour.** Deux tests
  lisaient l'horloge de la machine et échouaient depuis le 1er janvier 2027.
  Le code de la licence ne change pas. (#1172)

### Exploitation

- **Aucun changement de schéma**, aucune variable d'environnement nouvelle.
- **Clés de sécurité : la preuve se représente une fois.** Après la mise à
  jour, les preuves signées en cours ne sont plus relues : une connexion par
  clé commencée juste avant se recommence, et la console de la plateforme
  redemande la clé une fois. `AUTH_SECRET` ne change pas.
- **Second facteur : prévenir les personnes concernées.** À sa première
  connexion après la mise à jour par lien ou par compte externe, un compte qui
  a activé le code TOTP le saisit, et un compte à qui il est imposé le
  configure. Les sessions ouvertes ne sont pas interrompues : elles durent
  douze heures au plus. Une personne qui n'a plus son application ni ses codes
  de secours passe par l'administration de son espace, qui réinitialise son
  second facteur dans la liste des utilisateurs.
- **Comptes rattachés ou renommés par l'annuaire : une reconnexion par lien.**
  Après un rattachement à un autre espace, ou un changement d'adresse fait par
  l'annuaire, la personne se reconnecte par un lien envoyé à son adresse, puis
  remet en place son mot de passe, ses clés d'accès et son second facteur.
  L'obligation de second facteur posée par l'administration reste. Rien ne
  change en base à la mise à jour, et les sessions en cours restent ouvertes
  tant que le compte n'a changé ni d'adresse ni d'espace depuis leur
  ouverture.
- **Console de la plateforme : la preuve de clé vaut trente minutes, aussi
  pour les gestes.** Passé ce délai, le geste suivant dans la console (clic,
  liste déroulante, formulaire) mène à la présentation de la clé. Il n'est pas
  exécuté, et la saisie en cours est à refaire une fois la clé présentée.
- **Grilles de conformité : des statuts changent.** Dans la console dès la
  mise à jour, puis dans CISO Assistant à la synchronisation suivante. Si la
  création de constats est activée dans le connecteur, une mesure qui devient
  partielle ou insuffisante en ouvre un ; un constat qui n'a plus lieu d'être
  reste à fermer à la main, comme avant. Les preuves Sapin II des mesures 3, 7
  et 8 repassent en brouillon.
- **M16 devient « insuffisant » sous 30 % de comptes actifs à authentification
  forte**, « partiel » sous 60 %. Une organisation dont les comptes entrent
  par un lien reçu par e-mail et un code TOTP le reste tant qu'ils n'ont ni
  mot de passe, ni clé d'accès qui vérifie la personne.
- Le format `raw` de `/api/v1/evidence-export` gagne `metrics.prescribedSeasons`
  et `metrics.strongAuth`. Rien n'est retiré.
- **Base de données : une réserve de connexions par conteneur au lieu de
  deux**, à réglage égal. `connection_limit`, dans `DATABASE_URL`, la relève
  si besoin.
- Une instance de démonstration n'a rien à faire : l'en-tête suit `DEMO_MODE`.
- **Achat en ligne : renseigner `FOUNDER_NOTIFICATION_EMAIL`.** Une instance
  qui encaisse par Mollie y reçoit l'alerte d'un paiement encaissé que
  l'application n'a pas pu appliquer. Vide, la variable retombe sur l'adresse
  de contact du projet. L'offre Starter ne s'achète plus sur `/souscrire` :
  elle passe par `/signup`, qui n'ouvre un espace que si
  `SIGNUP_ALLOW_SELF_SERVICE=true`.
- **Alerte d'archive : à poser une fois dans Grafana.**
  `python3 infra/grafana/provisionner-alertes.py --console --seulement 19`
  imprime le script à coller dans la console. Tant qu'elle n'est pas posée,
  rien ne change.
- **SCIM : ce qu'un annuaire reçoit désormais.** 404 pour un compte
  anonymisé : d'après leurs documentations, Microsoft Entra ID le signale par
  l'erreur `InvalidAnchor` et Okta par `No user returned for user`, et elles
  ne décrivent aucune recréation automatique du compte. 403 pour le changement
  d'adresse d'un compte qui détient un accès à un autre espace, tant que cet
  accès n'a pas été retiré par l'administration de la plateforme. 400
  `invalidFilter` pour un filtre que le serveur ne sait pas évaluer : `active`
  se compare à un booléen, `active eq true`, et non à un texte entre
  guillemets. 400 `invalidValue` pour un texte que la base ne range pas. Un
  annuaire qui se servait de `%` ou de `_` comme jokers obtient une recherche
  littérale.
- **Adresse de l'instance : `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_BASE_URL` et
  `AUTH_URL` à la même valeur.** Une instance réglée ainsi, ce que demande
  `.env.example`, n'a rien à faire. Sinon, tous les liens suivent désormais le
  même ordre : `NEXT_PUBLIC_APP_URL`, puis `NEXT_PUBLIC_BASE_URL`, puis
  `AUTH_URL`. Le paiement et le courriel de bienvenue suivaient `AUTH_URL` en
  premier, les invitations `NEXT_PUBLIC_BASE_URL`. Une valeur qui porte un
  chemin ou une barre finale est ramenée à son origine. Quand rien n'est
  réglé, le repli est le domaine du produit, et non plus `localhost`.
- **Image publiée : `NEXT_PUBLIC_APP_URL` prend effet dans le conteneur.** Si
  elle y est déjà réglée, vérifier qu'elle vaut l'adresse publique de
  l'instance, la même qu'`AUTH_URL`, avec son `https://`. Les cookies
  d'authentification prennent alors le domaine de l'instance et changent de
  nom : chaque personne se reconnecte une fois. Une instance construite depuis
  les sources avec le compose du dépôt n'est pas concernée.
- Le succès « Anti-ransomware master » a sa description recopiée en base : le
  nouveau texte y arrive au prochain réimport du catalogue depuis la console
  de supervision.

### Dépendances

- `js-yaml` 3.15.3 et 4.3.3, par les surcharges de `package.json` (#1172).
- `next` et `eslint-config-next` 16.5.3, `@types/react` 19.3.4 (#1143).
- `@simplewebauthn/server` 14.2.1, `nodemailer` 10.6.8 et `papaparse` 5.7.2
  (#1160).
- `vite` 8.4.4, outil de développement (#1161).
- Connecteur MCP : `hono` 4.13.28 dans le verrou, avec les correctifs de
  sécurité des versions 4.13.18 à 4.13.28, dont celui de l'avis
  GHSA-fchq-xxfc-3c5m que signalait la 1.22.2. Le connecteur n'importe pas
  `hono` : le paquet ne sert qu'au transport HTTP du SDK, et le connecteur ne
  parle qu'en stdio (#1146).

### Connu

- D'autres contrôles des grilles restent à revoir. Le taux de signalement de
  phishing (ISO 27001 A.6.8) ne compte pas les signalements réels et reste à
  zéro, et des notes de la grille ANSSI sont datées ou inexactes. Les
  correctifs suivront.
- `security.txt` reste un fichier statique : une instance auto-hébergée sert
  celui du projet, avec le contact d'Humanix Cybersecurity et un `Canonical`
  qui nomme le service en ligne.
- Dans l'image publiée, `robots.txt` et six pages rendues à la construction
  (`/nis2`, `/nis2/comprendre`, `/nis2/concerne`, `/diagnostic-nis2`,
  `/exposition`, `/maitrise-ia`) gardent le domaine du produit dans leurs
  adresses. Une instance qui veut que tout porte son adresse construit l'image
  depuis les sources.
- Dans la démo et l'édition communautaire, qui n'ont que cinq saisons, les
  contrôles jugés sur une autre saison sont « non évalués ».

## [1.22.2] - 2026-12-24 🔒 Le rôle d'un compte rattaché se décide dans l'espace qui l'accueille

Trois commits depuis la 1.22.1 (PR 1145, 1147 et 1148), aucune fonctionnalité.
Le premier motif de cette version est un correctif de sécurité : quand un
compte existant est rattaché à un autre espace, la demande porte désormais le
rôle choisi à l'invitation, et l'acceptation l'applique. **Les instances qui
hébergent plusieurs espaces sont concernées depuis la 1.0.0 : mise à jour
recommandée sans attendre.** La version embarque aussi la version corrigée
d'`es-toolkit`, pour un avis que l'analyse planifiée signale depuis le
23 décembre, et répare les liens de `security.txt` et de la documentation, qui
nommaient le mauvais domaine. **Le schéma gagne une colonne.**

### Security

- **Le rôle choisi à l'invitation s'applique au rattachement.** Quand
  l'adresse invitée a déjà un compte dans un autre espace de l'instance, la
  personne reçoit une demande de rattachement. Cette demande enregistre
  désormais le rôle choisi dans le formulaire d'invitation, soumis à la
  hiérarchie habituelle, et l'acceptation l'écrit en même temps que le
  changement d'espace. La règle est celle d'un compte créé par invitation : le
  rôle d'un compte se décide dans l'espace qui l'accueille, et ce qu'il tenait
  de l'espace quitté, rôle et groupes, ne suit pas. Une demande créée avant la
  mise à jour s'applique avec le rôle `LEARNER`. Signalé par Ahmad Mubarak
  Alanazi, avis GHSA-3w49-4mmv-h797. (#1147)
- **La règle de l'invitation est rejouée à l'acceptation.** Si le compte qui a
  lancé la demande a été suspendu, rétrogradé ou a quitté l'espace entre-temps,
  la demande est annulée et le compte invité ne change pas. Une demande
  annulée pendant que sa page de confirmation est ouverte ne s'applique plus,
  et deux acceptations simultanées n'en font qu'une. Un compte `SUPERADMIN` ne
  se rattache pas par invitation. (#1147)
- **Le journal d'audit dit le rôle.** L'entrée de création d'une demande porte
  le rôle demandé, l'entrée d'acceptation le rôle appliqué. La page de
  confirmation et le courriel d'invitation le nomment aussi, et préviennent
  que les rôles et les groupes de l'espace quitté ne sont pas conservés.
  (#1147)
- **`es-toolkit` 1.54.0.** L'analyse planifiée signale depuis le 23 décembre
  l'avis GHSA-mc5p-3gj7-h877 (CVE-2026-144776, gravité haute) : la fonction
  `template` d'`es-toolkit/compat` compile en code des options venues de
  l'appelant. Le produit n'importe pas `es-toolkit` lui-même, et `recharts`,
  seul paquet à le demander, n'en charge pas `template`. L'avis est corrigé
  depuis la 1.53.1 ; la 1.54.0 est la plus récente qui ait plus de sept jours.
  (#1145)

### Fixed

- **`security.txt` mène à des pages qui existent.** `Canonical` et `Policy`
  nommaient le domaine de la vitrine, qui ne sert aucune page du produit : ils
  passent sous `humanix-academie.fr`. `Acknowledgments` mène au tableau des
  remerciements de `SECURITY.md`. `Encryption` disparaît, puisqu'aucune clé
  PGP n'est publiée ; `SECURITY.md`, `CGU_SELFHOST.md` et la page
  `/securite/audits-externes` ne la présentent plus comme disponible. (#1148)
- **Dix-sept liens de la documentation portaient la même erreur de domaine**,
  dans `README.md`, `SECURITY.md`, `CGU_SELFHOST.md`, `docs/SECURITY_AUDIT.md`,
  `docs/faq.md`, `docs/installation.md` et `public/static/audits/README.md`.
  Le test des liens internes compare désormais aussi les adresses complètes de
  `security.txt` et de la documentation aux routes et aux fichiers du produit.
  (#1148)

### Exploitation

- **Changement de schéma : une colonne.** `TenantTransferRequest.role`,
  `LEARNER` par défaut. La mise à jour l'ajoute comme tout changement de
  schéma, sans perte de données : les demandes existantes prennent la valeur
  par défaut.
- **Instance à plusieurs espaces : revoir les comptes déjà rattachés.** La
  mise à jour ne modifie pas les comptes qui ont accepté un rattachement avant
  elle. L'avis de sécurité publié avec cette version donne la requête de
  contrôle.
- Une instance qui n'héberge qu'un seul espace n'a rien d'autre à faire que
  la mise à jour.

### Connu

- `next` reste en 16.5.0. La 16.5.2, version de sécurité du 15 décembre 2026,
  a passé le 22 décembre les sept jours que le projet s'impose avant
  d'installer une version : elle entrera dans la prochaine.
- Le verrou du connecteur MCP garde `hono` 4.13.17. Un avis de gravité basse
  (GHSA-fchq-xxfc-3c5m) touche ses adaptateurs AWS Lambda, que le connecteur
  n'utilise pas : il ne parle qu'en stdio. La montée suivra.
- `security.txt` reste un fichier statique : une instance auto-hébergée sert
  celui du projet, avec le contact d'Humanix Cybersecurity et un `Canonical`
  qui nomme le service en ligne.
- La grille Sapin II des exports de conformité cite encore la saison « Fraude
  au Président » pour la mesure de formation, jugée sur la complétion de tout
  le catalogue.

## [1.22.1] - 2026-12-21 🔒 BusyBox à jour dans l'image, deux durcissements côté serveur, et quatorze liens internes réparés

Huit commits depuis la 1.22.0 (PR 1131 à 1133 et 1138 à 1142). L'analyse
planifiée de l'image est rouge depuis le 19 décembre : Alpine a corrigé
BusyBox le jour même de la 1.22.0, après la construction de son image, et
l'image publiée ne change qu'au tag d'une version. Cette version lui donne le
correctif. Elle renforce aussi les routes qui diffusent un flux et
l'optimiseur d'images, embarque la version de sécurité de `nodemailer`, et
corrige sur les pages publiques des liens morts et des affirmations fausses.
**Aucun changement de schéma.**

### Security

- **BusyBox 1.37.0-r35 dans l'image.** L'analyse planifiée signale depuis le
  19 décembre CVE-2026-124747 sur l'image de la 1.22.0 : un débordement de tas
  dans la reprise d'un téléchargement FTP par `wget`. La nouvelle version le
  corrige, ainsi que CVE-2026-38755 et CVE-2025-60876. Dans l'image de
  l'application, `wget` ne sert qu'au contrôle de santé du conteneur, en HTTP
  sur l'adresse locale : rien n'y reprend un téléchargement FTP. (#1141)
- **Les routes qui diffusent un flux répondent elles-mêmes à `HEAD`.** Le
  fichier audio d'un segment, le journal en direct de l'administration et le
  suivi d'une synchronisation CISO Assistant appliquent à `HEAD` les mêmes
  règles d'accès, les mêmes statuts et les mêmes en-têtes qu'à `GET`, sans
  corps : aucun fichier n'est ouvert, aucun minuteur ni aucune lecture en base
  ne démarre. Le journal en direct s'arrête aussi quand son lecteur l'annule.
  Un test refuse toute route `GET` à flux qui n'exporte pas `HEAD`. (#1142)
- **L'optimiseur d'images ne lit plus que les images statiques du produit.**
  `/_next/image` n'accepte que les logos de `public/`, déclarés dans
  `images.localPatterns` ; toute autre adresse du site est refusée avant
  d'être lue. Le logo d'un espace en marque blanche n'est pas concerné, il est
  rendu par une balise `img`. (#1142)
- **`nodemailer` 10.6.7.** Version de sécurité du 13 décembre 2026 : deux avis
  sur l'analyse des adresses, GHSA-2rr7-3r8j-j22f, de gravité haute, et
  GHSA-7j7x-qp4q-rwj3, de gravité moyenne. Une adresse mal formée pouvait être
  remise à une autre boîte que celle qu'un contrôle y lisait. Le produit
  n'envoie par `nodemailer` que ce qui part par le serveur SMTP propre à un
  espace ; le lien de connexion emprunte un autre canal. (#1139)

### Fixed

- **Quatorze liens internes menaient à une page absente.** Neuf visaient
  `/demo`, qui n'existe que sur l'instance de démonstration : ailleurs, ils
  ouvrent maintenant la démo publique dans un nouvel onglet, et disparaissent
  sur une instance auto-hébergée qui n'a pas de démo. Le bouton
  « Se déconnecter » des écrans de rattachement et d'accès délégué ferme
  vraiment la session, puis rouvre la même demande. `/cgu`, `/presse` et
  `/pour-les-daf` pointent vers des pages qui existent. Un test compare les
  liens écrits dans le code aux routes et aux fichiers publics. (#1132)
- **Le plan du site annonce les articles et les anecdotes.** Figé à la
  construction de l'image, où la base n'est pas joignable, `/sitemap.xml`
  n'annonçait aucun article de la librairie. Il est calculé à la demande, sans
  les brouillons, et ne donne plus que des dates vraies. Sur la démo, il
  n'annonce que `/demo`. (#1133)
- **Sapin II : les deux seuils de l'article 17 se cumulent.** La page des DAF
  écrivait « >500 salariés ou >100 M€ de CA ». Elle cite les deux seuils, la
  sanction maximale et la saison « Anti-corruption (Sapin II) », et ne promet
  plus d'import OSCAL dans CISO Assistant. (#1133)
- **Trois annonces publiques ne correspondaient à rien.** Le Discord promis
  pour mai 2026 disparaît des pages, des guides et des conditions
  d'auto-hébergement : `/communaute` présente GitHub Discussions et GitHub
  Issues. La phrase de `/maitrise-ia` sur trois « articles dédiés », dont les
  adresses ne menaient à aucune page, est retirée. `/communaute` cite
  Next.js 16 et non plus 14, et promet partout une réponse sous trois jours
  ouvrés. (#1131, #1133)

### Exploitation

- **Auto-hébergement : reconstruire l'image.** La date `PAQUETS_SYSTEME`
  change : l'étape des paquets système est refaite à la prochaine construction
  et prend BusyBox r35.
- **Une instance modifiée qui confie d'autres images à `next/image`** doit les
  déclarer dans `images.localPatterns`, dans `next.config.mjs` : sans cela,
  `/_next/image` les refuse. Le produit n'y confie que ses propres logos.
- Aucun changement de schéma, rien à faire côté hôte.

### Dépendances

- `@simplewebauthn/browser` et `@simplewebauthn/server` 14.2.0,
  `@fontsource-variable/inter` 5.3.2 (#1139).
- Dépendances de développement : `prettier` 3.10.3, `vite` 8.4.2,
  `tsx` 4.23.16, `@types/node` 22.20.8 et `@types/papaparse` 5.5.3 (#1140),
  `postcss` 8.5.35 (#1138).

### Connu

- `next` reste en 16.5.0. La 16.5.2, version de sécurité publiée le
  15 décembre 2026, entrera dans une prochaine version, une fois passés les
  sept jours que le projet s'impose avant d'installer une version.
- La grille Sapin II des exports de conformité cite encore la saison « Fraude
  au Président » pour la mesure de formation, jugée sur la complétion de tout
  le catalogue. La page des DAF, elle, est corrigée.

## [1.22.0] - 2026-12-17 🔎 L'enquête se joue sur la pièce

Dix-huit commits depuis la 1.21.0 (PR 1069, 1101 et 1114 à 1129). Le Mode
Enquêteur n'affiche plus une liste de cases : on cherche les indices sur le
mail, le SMS, le profil ou la scène. Les chiffres cités par les enquêtes et
par les pages publiques ont été relus sur leurs sources, et la cyber-météo ne
compte plus que les alertes du CERT-FR. L'image embarque Node.js 24.24.0 et
BusyBox 1.37.0-r34, deux mises à jour de sécurité : une instance
auto-hébergée les reçoit en reconstruisant son image. **Aucun changement de
schéma.**

### Added

- **Le Mode Enquêteur se joue sur la pièce.** Dans un mail, un SMS, une
  publication ou un profil, chaque passage se marque à la souris, au clavier
  ou au toucher, et rien ne distingue un indice d'un passage anodin. Le nombre
  de marqueurs est compté, pour qu'on ne puisse pas tout marquer. Deux outils
  aident à chercher : la cible réelle d'un lien, et un panneau de détails
  fermé par défaut. Une décision finale clôt l'enquête ; le débrief en raconte
  la suite, puis remontre la pièce avec les indices trouvés et manqués. Le
  calcul du score, les rangs et le classement ne changent pas. Un scénario
  sans ancrages garde la liste de cases. (#1115, #1116, #1117, #1118)
- **Les scènes d'enquête sont dessinées.** Bureau, salle de réunion, sas,
  parking, poubelle et hall de conférence : chaque objet est un bouton qui
  montre son état et porte un nom neutre, là où l'ancien libellé donnait
  souvent la réponse. Les vingt-sept enquêtes du catalogue et les trois de la
  démo se jouent maintenant sur leur pièce. (#1119, #1120)
- **Un chiffre cité dans un débrief mène à sa source.** Il s'affiche surligné
  et ouvre, dans un nouvel onglet, le document où il a été lu. Dans dix-sept
  scénarios, des chiffres introuvables ont été remplacés par des chiffres
  relus. Un test refuse toute surbrillance sans lien vers un organisme dont le
  document a été lu. (#1121, #1122)

### Changed

- **Cyber-météo : le niveau ne compte que les alertes du CERT-FR.** Il
  additionnait les alertes et les avis, que le CERT-FR publie séparément, et
  restait donc presque toujours au plus haut. Aucune alerte en sept jours
  donne « Calme », une seule « Vigilance », deux ou trois « Élevée », quatre
  en sept jours ou deux en vingt-quatre heures « Très élevée ». Les avis sont
  affichés à part, pour information. La page dit que c'est un indicateur
  Humanix et non un niveau d'alerte officiel, et ne demande plus d'activer une
  cellule de crise. (#1126, #1127)
- **`deploy.sh` mesure la place là où vont les images, puis fait le ménage.**
  Avant de construire, il mesure le dossier de la pile et celui du moteur de
  conteneurs, en octets et en inodes. Sous 5 Go ou 500 000 inodes libres, il
  refuse avec le code 7, avant d'avoir rien touché. `HUMANIX_STOCKAGE_MIN_KO`
  et `HUMANIX_STOCKAGE_MIN_INODES` règlent ces seuils. Après une livraison
  réussie, il retire les images sans étiquette dont aucun conteneur ne se
  sert. **Une copie de `deploy.sh` hors du dépôt doit maintenant être
  accompagnée de `scripts/deploy-stockage.sh`.** (#1128)

### Fixed

- **Les chiffres des pages publiques sont relus sur leurs sources.** Dix-neuf
  chiffres des pages, des affiches et de deux écrans d'administration ne
  figuraient pas tels quels dans les documents cités. Ils sont remplacés par
  un chiffre relu, avec sa vraie source, ou retirés, comme les barèmes de
  réduction de prime d'assurance. (#1114)
- **La barre colorée du haut du site suit le niveau de la cyber-météo.** Elle
  restait verte à tous les niveaux, sauf à « Élevée ». (#1127)
- **Deux éléments d'enquête invisibles s'affichent.** La fiche de profil de
  l'auteur d'un message privé était écrite dans les scénarios sans jamais
  apparaître, alors que des indices portaient dessus. La légende d'une photo
  disparaissait dès que la photo portait un lieu. (#1117)

### Security

- **Node.js 24.24.0 dans l'image.** Version de sécurité du 9 décembre 2026 :
  seize CVE corrigées sur la branche 24, dont quatre de gravité haute. D'après
  la lecture du code, aucune de ces quatre n'atteint l'application. (#1129)
- **BusyBox 1.37.0-r34 dans l'image.** L'analyse planifiée passée le
  17 décembre a signalé CVE-2026-38754 sur l'image de la 1.21.0 : un
  débordement de tas dans le shell de BusyBox. La nouvelle version le corrige,
  ainsi que CVE-2026-38753, dans `awk`. L'application ne transmet aucune
  donnée reçue à un shell ni à `awk`. (#1129)

### Dépendances

- `next` et `eslint-config-next` 16.5.0 (#1123).
- `undici` 8.14.1, `nodemailer` 10.6.4, `isomorphic-dompurify` 4.10.0,
  `recharts` 3.11.3, `@mollie/api-client` 4.7.0, `@react-pdf/renderer` 4.9.2,
  et les deux polices `@fontsource` en 5.3.1 (#1124). Les PDF essayés sont
  identiques, à une exception : une ligne peut se couper après un trait
  d'union.
- Image du serveur vocal : base `python:3.11-slim` rafraîchie (#1069).
- Dépendances de développement : `minimatch` (#1101), `vite` et `prettier`
  (#1125).

## [1.21.0] - 2026-12-10 🎯 Jouer avant de choisir une offre

Dix commits depuis la 1.20.0, plus trois montées de dépendances de
développement (PR 1103 à 1112). Le produit se découvre maintenant par une situation : un
scénario gratuit de 90 secondes sans compte, une démo qui commence par jouer,
un Audit Flash qui affiche son diagnostic sans demander d'adresse. Quatre
corrections accompagnent ces entrées : la démo n'envoie plus rien par le SMTP
d'un espace, l'exercice de crise est réservé à l'offre Pro comme la console
l'annonçait, et l'impact business ne cite plus que des documents relus.
**Aucun changement de schéma.**

### Added

- **Un scénario gratuit de 90 secondes, sans compte.** Depuis l'accueil et
  sous `/jouer`, une situation, un message, trois décisions, puis le débrief de
  Hex et une fiche de trois gestes à garder, imprimer ou partager. Ni compte,
  ni adresse, ni cookie, ni écriture en base : chaque étape est une page, qui
  fonctionne au clavier et sans JavaScript. Premier cas : le changement de RIB
  d'un fournisseur. Une fiche d'animation de quinze minutes permet de le faire
  jouer à une équipe. Un cas est une donnée : en ajouter un ne demande aucune
  interface. (#1103)
- **La démo apprenant commence par une situation.** Sur `/demo`, la carte
  « Apprenant » ouvre un épisode qui s'ouvre sur un email et trois décisions,
  au lieu du tableau de bord d'un compte partagé. « Explorer librement le
  parcours » reste dessous. (#1106)
- **La démo direction commence par un exercice d'équipe.** La carte
  « Dirigeant » ouvre trois pages sous `/demo/direction` : l'exercice, le
  résultat d'une équipe fictive, un exemple de rapport à imprimer. Le résultat
  donne des comptes avec leur dénominateur, sans nom ni classement. Rien n'est
  lu ni écrit en base, rien n'est envoyé. L'entrée directe dans la console
  reste sous la carte. (#1107)
- **Proposer un scénario par email.** `/communaute` montre le scénario gratuit
  avec son crédit, puis un bouton qui ouvre la messagerie de la personne avec
  une trame à remplir. C'est un email, pas un formulaire : rien n'est envoyé
  par la plateforme, rien n'est publié sans relecture. Un scénario retenu est
  publié sous licence CC BY-SA 4.0 et crédité comme son auteur l'indique.
  (#1111)
- **Le plan de l'expérience « réflexe cyber de la semaine ».**
  `docs/REFLEXE-CYBER-DE-LA-SEMAINE.md` décrit trente jours d'essai, trois
  mesures avec leur dénominateur et leurs limites, et ce qu'un rappel par
  email demanderait. Rien n'en est construit. (#1103)

### Changed

- **L'Audit Flash affiche son diagnostic sans email.** Le parcours ne demande
  plus que l'effectif et le secteur. Le score, le verdict et les trois risques
  prioritaires se calculent dans le navigateur et s'affichent aussitôt, sans
  rien enregistrer. Le rapport PDF reste possible, par une étape facultative
  qui demande alors l'organisation et l'adresse, avec un consentement aux
  conseils séparé et décoché. Les pages ne promettent plus un envoi par email
  qui n'existait pas. (#1105)
- **L'exercice de crise en direct est réservé à l'offre Pro.** La console
  l'étiquetait « Pro+ » sans qu'aucun contrôle ne le vérifie. Lancer une
  nouvelle session demande maintenant l'offre Pro : `POST /api/drill` répond
  402 `plan_too_low` en dessous, et la page propose de changer d'offre.
  Rejoindre une session, la piloter et télécharger son attestation restent
  ouverts, et les sessions déjà jouées restent listées. **Un espace Starter
  qui lançait des exercices ne peut plus en créer.** (#1110)

### Fixed

- **Impact business : un seul calcul, et un rapport qui se recalcule.** Le
  multiplicateur affiché ne correspondait pas aux montants de la même page.
  Les trois écrans lisent maintenant une seule simulation : pertes évitées,
  coût au tarif public, gain net, rapport des deux premiers. Le coût est lu
  dans la grille des prix, plus recopié. (#1104)
- **Impact business : des sources relues, des hypothèses dites.** La
  méthodologie citait neuf chiffres attribués à l'ANSSI, Tracfin, Hiscox, IBM,
  Generali et ISO 27001 ; aucun ne figure tel quel dans les documents
  d'origine. Les barèmes de la simulation sont maintenant présentés comme des
  hypothèses, et les repères publics sont six documents relus, avec leur
  chiffre, leur année, leur périmètre et leur lien. Sur `/tarifs`, le coût
  d'une attaque cité est la médiane du rapport Hiscox 2023, 15 000 €. Les
  formules et les montants affichés ne changent pas. (#1112)
- **Le bouton de démo du diagnostic de l'Audit Flash ne mène plus à une page
  introuvable.** Hors de l'instance de démo, il ouvre la démo publique dans un
  nouvel onglet, ou disparaît si aucune n'est déclarée. (#1108)
- **La connexion d'un compte de démo n'affiche plus « Failed to fetch ».**
  La page demande une réponse JSON au lieu de suivre une redirection, puis
  recharge l'application sous le nouveau compte. (#1106)

### Security

- **L'instance de démo n'envoie rien par le SMTP d'un espace.** La couche
  d'envoi de la plateforme s'arrêtait déjà en mode démo ; le SMTP propre à un
  espace, qui sert aux simulations de phishing, reçoit la même garde. En mode
  démo, l'envoi et l'essai de connexion sont refusés, l'envoi d'une simulation
  est simulé, et le réglage SMTP ne s'enregistre ni ne se supprime. Hors de la
  démo, rien ne change. (#1109)

### Dépendances

- Dépendances de développement : `@types/react` (#1097), `postcss` (#1098),
  groupe `development-others`, quatre paquets (#1100).

## [1.20.0] - 2026-12-06 📜 Le contrat de sous-traitance laisse une trace, et l'image reçoit tous les correctifs d'Alpine

Trois commits depuis la 1.19.1. Le premier donne à chaque organisation le
moyen de laisser la trace de son contrat de sous-traitance, celle que l'export
de conformité exige depuis la 1.19.0. Les deux autres ferment des avis de
sécurité : BusyBox dans l'image, `cross-spawn` dans les verrous. **Le schéma
gagne quatre colonnes facultatives.**

### Added

- **Accepter les conditions générales en vigueur depuis la facturation.** Sur
  `/admin/billing`, une carte « Conditions générales de vente » dit ce qui est
  enregistré pour l'organisation. Si elle est abonnée en ligne et n'a pas
  accepté la version en vigueur, son compte ADMIN peut le faire, par une case
  à cocher qui nomme l'organisation, la version des conditions et le contrat
  de sous-traitance qui en fait partie. Ni un compte RSSI ni l'opérateur de la
  plateforme ne peuvent accepter à sa place. Une version déjà acceptée n'est
  jamais réécrite : sa date fait foi. (#1091)
- **Noter un contrat signé hors du produit.** Sur la fiche d'une organisation,
  l'opérateur de la plateforme note la date de signature du contrat de
  sous-traitance d'une offre Enterprise ou d'un revendeur, avec une référence
  qui dit où la pièce est conservée. Une note erronée se retire. La pièce
  signée reste chez Humanix : le produit n'en garde que la trace. (#1091)
- **Les trois écritures vont au journal d'audit.** L'acceptation y garde la
  phrase acceptée, la personne et la date. (#1091)

### Changed

- **Ce qui prouve le contrat de sous-traitance dans l'export de conformité.**
  Le contrat est prouvé par des conditions générales acceptées en ligne en
  version 1.1 ou suivante, ou par une signature notée par l'opérateur. Des
  conditions d'une version antérieure, ou sans version enregistrée, ne le
  prouvent plus : avant la 1.1, elles prévoyaient un contrat signé à part. La
  note de portée de l'export dit laquelle des deux traces fonde le statut, ou
  pourquoi il n'y en a pas. Trois contrôles en dépendent : RGPD article 28,
  ISO 27001 A.6.6, SOC 2 CC9.2. La spécification de l'API dit les deux
  traces. (#1091)

### Security

- **BusyBox 1.37.0-r32 dans l'image.** L'analyse planifiée signalait depuis
  le 3 décembre un avis de gravité haute, CVE-2026-140044, sur `busybox`,
  `busybox-binsh` et `ssl_client` en 1.37.0-r31. Alpine le corrigeait depuis
  le 1er décembre. (#1094)
- **`cross-spawn` 7.1.2 dans les deux verrous**, la racine et le connecteur
  MCP. Trois avis de la même famille (GHSA-ghv9-86vm-4v8m,
  GHSA-w3gc-668g-rf8f, GHSA-m6qr-m48x-3xhh), qui ne concernent que Windows,
  sont corrigés. Les deux acceptations datées de la 1.19.0 sont levées : le
  dépôt n'en porte plus aucune. `cross-spawn` n'entre pas dans l'image.
  (#1095)

### Fixed

- **L'étape des paquets système ne mettait à jour que ceux qu'elle nommait.**
  Celle de la 1.19.1 mettait à jour OpenSSL et ses deux bibliothèques, et
  laissait les autres paquets à la version de l'image de base : le correctif
  de BusyBox, publié avant la 1.19.1, n'y est pas entré. L'étape met
  désormais à jour tous les paquets de l'image de base, puis installe les
  nôtres. Un correctif d'Alpine n'a plus besoin d'être nommé pour entrer dans
  l'image. (#1094)

### Exploitation

- **Schéma : quatre colonnes facultatives sur `Tenant`** (`dpaSignedAt`,
  `dpaReference`, `dpaRecordedAt`, `dpaRecordedBy`). Rien n'est retiré, et
  l'ancienne version tourne sur le nouveau schéma. Au retour arrière vers la
  1.19.1, les notes de l'opérateur sont perdues ; les organisations restent.
- **Rien ne change à la livraison pour une organisation sans acceptation ni
  signature enregistrée** : ses trois contrôles restent « non évalué » tant
  qu'une des deux traces n'existe pas.
- **Auto-hébergement : reconstruire l'image.** La date `PAQUETS_SYSTEME`
  passe au 5 décembre, ce qui fait refaire l'étape à la prochaine
  construction.

### Dépendances

`cross-spawn` passe de 7.0.6 à 7.1.2 (dépendance de développement à la racine,
dépendance du SDK MCP dans le connecteur). Paquets système d'Alpine :
`busybox`, `busybox-binsh` et `ssl_client` passent de 1.37.0-r31 à 1.37.0-r32,
`zlib` de 1.3.2-r1 à 1.4-r0, `apk-tools` et `libapk` de 3.0.9-r0 à 3.0.11-r0.
C'est ce que le journal de construction de l'image a relevé ; son analyse ne
signale plus rien, toutes gravités confondues.

### Connu

- **Les deux écrans du contrat de sous-traitance n'ont pas été ouverts dans
  un navigateur avant cette version** : la carte et la section sont rendues
  et lues par leurs tests.
- **Une acceptation en ligne d'avant le 27 septembre 2026 ne se reconstitue
  pas** : les conditions d'alors prévoyaient un contrat signé à part. Elle se
  note par l'opérateur, pièce à l'appui.
- Ce que la 1.19.0 range sous « Connu » reste vrai, sauf la ligne sur
  `cross-spawn`.

## [1.19.1] - 2026-12-02 🔒 OpenSSL à jour dans l'image, et ses paquets système suivent enfin Alpine

Un commit depuis la 1.19.0, publiée le même jour. L'analyse de son image a
signalé deux avis sur OpenSSL, entrés le matin même dans la base de
l'analyseur, qu'Alpine corrigeait depuis la veille. L'image ne recevait pas ce
correctif. Cette version le lui donne, et corrige ce qui l'en privait. Rien
d'autre ne change : ni le code, ni le schéma, ni les dépendances.

### Security

- **OpenSSL 3.5.10-r0 dans l'image.** Deux avis de déni de service dans la
  pile QUIC d'OpenSSL, de gravité haute (CVE-2026-107494, CVE-2026-124709),
  touchaient `openssl`, `libssl3` et `libcrypto3` en 3.5.9-r1. Le produit
  n'active ni QUIC ni HTTP/3 : d'après son code et sa configuration, ces deux
  avis ne l'exposent pas. La mise à jour est faite pour que l'image porte les
  paquets corrigés, et que son analyse dise vrai. (#1092)

### Fixed

- **Les paquets système de l'image ne suivaient pas Alpine.** L'image de base
  est épinglée par son empreinte, et l'étape qui installe les paquets sortait
  du cache de construction tant que ni l'empreinte ni la ligne ne changeaient :
  un correctif publié par Alpine n'entrait dans l'image qu'au changement
  d'image de base. Une date, `PAQUETS_SYSTEME`, en tête du `Dockerfile`, fait
  refaire l'étape quand on la change, et l'étape met désormais à jour ce que
  l'image de base porte déjà. (#1092)

### Exploitation

- **Auto-hébergement : reconstruire l'image.** Une instance qui construit son
  image garde ses paquets système dans son propre cache. Le changement de date
  suffit à faire refaire l'étape à la prochaine construction.
- **Quand l'analyse de l'image signale un paquet système** dont le correctif
  existe chez Alpine : changer la date `PAQUETS_SYSTEME`, rien d'autre.

### Dépendances

Aucune montée de dépendance npm. Paquets système d'Alpine : `openssl`,
`libssl3` et `libcrypto3` passent de 3.5.9-r1 à 3.5.10-r0.

### Connu

Ce que la 1.19.0 range sous « Connu » reste vrai.

## [1.19.0] - 2026-12-02 🔌 Chaque connecteur a été relu contre la documentation de son éditeur, et l'API contre sa spécification

Vingt commits depuis la 1.18.0, presque tous de la même méthode : chaque
connecteur a été confronté à la documentation de son éditeur, chaque route de
l'API à ce que sa spécification annonce, chaque affirmation d'une page à ce
que le code fait. Aucun connecteur relu n'en sort intact, et huit sont
désormais dits en bêta, faute d'avoir été essayés sur un système réel.
**Quatre changements demandent un geste après la mise à jour :**

- **CISO Assistant** : toute connexion enregistrée s'arrête jusqu'à la saisie
  d'un jeton d'accès personnel dans `/admin/integrations/ciso-assistant`. La
  connexion par compte et mot de passe n'existe plus chez l'éditeur.
- **SCIM** : une clé d'API existante ne fait plus que lire. Un annuaire déjà
  branché doit recevoir une nouvelle clé, créée par un compte ADMIN avec la
  case « Autoriser l'écriture SCIM ».
- **Connecteur MCP** : `HUMANIX_BASE_URL` est obligatoire, et deux outils
  sont retirés.
- **Ponts HarfangLab et Mailinblack / Vade** : le pont exige un jeton
  (`BRIDGE_TOKEN`), le connecteur HarfangLab une table « compte ; adresse »,
  et la tâche planifiée « push » est à retirer.

Les chiffres bougent aussi : un score de conformité gonflé par des comptes
hors sièges baisse, et jusqu'à dix contrôles cessent d'être « conformes » dans
les exports quand rien ne les prouve.

### Security

- **SCIM : écrire demande une clé créée pour cela.** Créer, modifier,
  suspendre ou supprimer un compte par SCIM demande une clé d'API qui porte
  la portée `scim`, que seul un compte ADMIN peut créer, par une case de la
  console. Une clé ordinaire lit, et reçoit 403 sur toute écriture. Un compte
  SUPERADMIN ne se gère pas par SCIM. Chaque écriture sensible par
  l'annuaire, et chaque création, révocation ou suppression de clé, s'écrit
  au journal d'audit. **Mise à jour recommandée pour toute instance où des
  clés d'API ont été créées** ; le détail fait l'objet d'un avis de sécurité
  du dépôt, publié après la livraison du service hébergé. (#1088)
- **Pont GLPI : ce qui vient d'un message signalé est échappé.** Le sujet et
  l'expéditeur d'un message signalé sont ceux du courriel d'un attaquant, et
  GLPI lit le contenu d'un ticket comme du HTML : le pont les y écrivait tels
  quels. Le corps reçu est aussi borné à 256 Kio avant lecture. (#1085)
- **Pont Mailinblack / Vade : un jeton, et l'écoute locale.** Il écoutait
  toutes les interfaces, sans authentification. Il exige un jeton et n'écoute
  que la machine par défaut. (#1079)
- **Connecteur MCP : plus d'URL par défaut.** La clé d'API part en en-tête
  vers `HUMANIX_BASE_URL`, dont le défaut était un nom qui ne résout pas. La
  variable devient obligatoire, et le guide ne renvoie plus vers un paquet
  npm qui n'était pas publié : le nom est réservé depuis par un paquet sans
  code. (#1071)
- **Une faille se signalait à une adresse d'un domaine tiers.**
  `docs/MARKETPLACE_SECURITY.md` donnait une adresse d'un domaine qui n'est
  pas le nôtre. Le document donne le contact de `SECURITY.md`. Les autres
  noms de tiers cités par le dépôt et par le contenu sont retirés avec lui :
  un lien public, des expéditeurs de repli, des exemples. (#1072, #1073,
  #1074)

### Changed

- **CISO Assistant : connexion par jeton d'accès personnel.** La route de
  connexion par mot de passe a disparu chez l'éditeur à sa version 3.18.3 :
  le client, la console et les scripts envoient le jeton, qui ne sort jamais
  du client, journaux compris. Le responsable d'un objet est désormais un
  acteur, comme l'éditeur l'attend depuis sa version 3.10.0. L'envoi des
  campagnes est retiré : chacune créait une évaluation de conformité par
  référentiel chargé. (#1083)
- **Export de conformité : une pièce ne vaut preuve que si elle laisse une
  trace.** Tout contrôle dont les preuves sont des documents était tenu pour
  conforme, sans rien vérifier, y compris cinq contrôles sans aucune pièce.
  Le contrat de sous-traitance vaut preuve si l'organisation a accepté les
  CGV en ligne, le registre selon l'étape du parcours RGPD ; sans trace, le
  contrôle est « non évalué ». Deux preuves renvoyaient vers des pages qui
  n'existent pas. (#1080)
- **Score de conformité : une seule population.** Les sièges étaient les
  comptes d'apprenant actifs, les épisodes comptés ceux de tous les comptes :
  le score pouvait dépasser 100. La même règle sert maintenant à la route, au
  rapport PDF, à la console et aux métriques de l'export. Le paramètre
  `since` de `/api/v1/evidence-export`, qui ne filtrait rien, est retiré, et
  le document OSCAL est valide au schéma officiel du NIST. (#1078)
- **Connecteur MCP : quatre outils au lieu de six.** Trois outils appelaient
  des routes que le produit n'a jamais servies. Deux sont retirés, le
  troisième appelle la bonne route, et un argument non déclaré est refusé au
  lieu d'être ignoré. (#1075)
- **Huit connecteurs en bêta.** SCIM v2, Microsoft Sentinel, Splunk, Lucca,
  GLPI, Sekoia.io, HarfangLab et le pont pour les filtres de messagerie
  n'ont été essayés contre aucun système réel : leurs pages, le hub et la
  page presse le disent. Le hub compte 8 connecteurs livrés et 8 en bêta.
  SCIM est ouvert dès l'offre Pro, comme le code le faisait déjà. (#1079,
  #1087)
- **Les annonces sur les connecteurs disent ce qui est vrai.** Vade, racheté
  par l'allemand Hornetsecurity, lui-même racheté par l'américain Proofpoint,
  n'est plus dit souverain ; aucune compatibilité du format OSCAL n'est
  promise avec un outil nommé ; quatre liens vers des dépôts qui n'existent
  pas sont corrigés. (#1081)

### Fixed

- **SCIM : PATCH fonctionne.** La route cherchait le tableau des opérations
  sous une clé accentuée depuis mai 2026 : tout PATCH standard recevait 400,
  de la 1.0.0 à la 1.18.0, et un annuaire ne pouvait pas désactiver un compte
  par ce moyen. Derrière, `"False"` en chaîne, que Microsoft Entra ID envoie,
  laissait le compte actif. Une suspension par l'annuaire s'écrit au journal
  d'audit. La même passe d'accents avait cassé six ancres de sommaire des
  pages légales et deux entrées du fil d'Ariane de la console. (#1084)
- **Sekoia et GLPI envoient ce que leurs API attendent.** Le connecteur
  Sekoia postait un corps que l'API d'ingestion ne documente pas, et comptait
  un lot comme reçu sur un simple code 200. Le pont GLPI inversait l'échelle
  d'urgence : un signalement partait en urgence basse. (#1085)
- **Lucca : un départ est enfin vu.** Le connecteur lisait un champ que l'API
  de Lucca n'a pas, et ne demandait pas les personnes parties : aucun compte
  n'était désactivé. Il lit les dates du contrat, toutes les pages, et ne
  crée plus de compte à une adresse inventée. (#1089)
- **Splunk et Sentinel ne lisent que ce que l'export contient.** Des seuils
  de 40, 60 et 80 sur un score exporté entre 0 et 1, un champ absent de
  l'export, un classeur dont la période ne s'appliquait à aucune requête.
  (#1082)
- **Correspondances pour CISO Assistant.** Deux fichiers sur cinq visaient
  des identifiants que CISO Assistant ne connaît pas ou n'évalue pas : il les
  chargeait sans rien dire, et la ligne restait sans effet. ISO 27001, RGPD
  et NIS2 passent en version 2. (#1086)
- **Ponts HarfangLab et Mailinblack / Vade.** Ils appelaient la boucle fermée
  avec une saison qui n'a jamais existé et des comptes de session là où la
  route attend des adresses : rien n'était assigné. Aucun des deux éditeurs
  de filtres ne documente de webhook sortant : le pont est annoncé comme un
  récepteur générique. (#1079)
- **La table des menaces comprend le français.** « Fraude au président » ou
  « hameçonnage » ne rendaient rien, et la correspondance par morceaux de
  mots assignait le module des développeurs sur « devez ». Les accents sont
  repliés, les expressions comprises, et une clé ne répond plus qu'à des mots
  entiers. (#1076)
- **La spécification OpenAPI décrit ce que les routes rendent.** Elle
  annonçait des champs, des paramètres et des enveloppes qui n'existent pas,
  et taisait trois routes servies. Un test valide désormais la réponse de
  chaque route contre son schéma. (#1077)

### Exploitation

- **Schéma : une colonne ajoutée**, `tokenEnc`, sur la connexion CISO
  Assistant. Rien n'est retiré ni assoupli : la version précédente repose son
  schéma sans échec, ce qui a été essayé sur un PostgreSQL jetable. (#1083)
- **`.env.example`** : `CISO_TOKEN` remplace `CISO_USERNAME` et
  `CISO_PASSWORD`, qui ne servent qu'à un script de contrôle en
  développement. (#1083)
- **Les tests Python des connecteurs ne tournent pas dans la CI.** Ils se
  lancent à la main, sans dépendance ni réseau. Des tests du produit lisent
  les scripts et partagent leurs exemples, mais ne voient pas tout : pour
  les deux ponts de la boucle fermée, 17 des 29 défauts corrigés ne sont vus
  que par les tests Python.

### Dépendances

Aucune montée dans cette version.

### Connu

- **`cross-spawn` 7.0.6** : deux avis (GHSA-ghv9-86vm-4v8m,
  GHSA-w3gc-668g-rf8f) qui ne concernent que Windows. Il vient d'ESLint à la
  racine, et du SDK MCP dans le connecteur, dont le serveur ne le charge
  pas. Le correctif 7.1.2 est trop jeune pour la garde des sept jours ;
  l'acceptation est datée jusqu'au 10 décembre 2026. (#1070)
- **Aucun des huit connecteurs en bêta n'a été essayé contre un système
  réel**, ni le connecteur CISO Assistant depuis son passage au jeton : les
  tests emploient des doublures et les corps que documentent les éditeurs.
- **`/api/v1/progress` rend au plus 500 lignes**, sans moyen de demander la
  suite.

## [1.18.0] - 2026-11-30 🔎 Ce que le produit affirme a été vérifié sur sources, et la veille de sécurité ne dit plus vert sans avoir regardé

Trente et un commits depuis la 1.17.0. Le premier motif de cette version est
la justesse de ce que le produit écrit. NIS2 n'est pas transposée en France
et le site disait le contraire ; des contacts d'urgence étaient faux ou
morts ; la saison sur l'IA citait des études introuvables ; une partie de
l'interface s'affichait sans accents. Tout a été relu sur les sources, texte
par texte. Avec cela : le compose d'auto-hébergement passe à HAProxy 3.2,
comme la 1.17.0 l'annonçait, les saisons de démonstration sont servies
rédigées partout, et trois contrôles de sécurité du dépôt, qui pouvaient
finir verts sans avoir rien analysé, échouent désormais franchement.

### Security

- **HAProxy 3.2 pour l'auto-hébergement.** Le `docker-compose.yml` du dépôt
  livrait `haproxy:2.9-alpine`, une branche que son éditeur ne maintient plus
  depuis le premier trimestre 2025 : sa dernière version date du
  21 mars 2025. Il passe à la branche 3.2, maintenue jusqu'au deuxième
  trimestre 2030, par un tag de branche que chaque `docker compose pull` met
  à jour. La configuration ne change pas. La FAQ et le guide d'installation
  décrivaient un proxy Caddy que ce compose ne contient pas : ils disent
  maintenant ce qui s'y trouve, et que le certificat est à fournir. Le
  service hébergé n'est pas concerné, il passe par le HAProxy de son hôte.
  (#1065)
- **nodemailer 10.6.1.** La 10.4.1 corrige deux avis de gravité moyenne sur
  l'analyse des adresses de destinataires (GHSA-2g53-87p2-4qq8,
  GHSA-3q53-mvfw-q9v8). Ici nodemailer n'envoie que par le SMTP d'un client,
  vers les adresses que son administration a saisies, sans liste de domaines
  autorisés à contourner. (#1057)
- **DOMPurify 3.5.0**, par `isomorphic-dompurify` 4.8.0 : deux avis, de
  gravité moyenne et basse, sur l'option `SAFE_FOR_TEMPLATES`
  (GHSA-qm7q-q8h9-jg8q, GHSA-hrxw-jjj6-2g2j), que le produit n'active pas.
  (#1057)
- **vite 8.3.8, à la racine et dans le connecteur MCP** : plus aucune version
  dans la plage de l'avis GHSA-p4f5-76q4-ffq7, que la 1.17.0 rangeait dans
  « Connu ». vite ne sert ici qu'aux tests. (#1056, #1067)
- **typescript-eslint 8.73.0**, dont l'analyseur accepte enfin minimatch 11 :
  l'avis GHSA-g3hv-75wg-m249, de gravité moyenne et limité à l'outillage de
  développement, est fermé. (#1061)

### Added

- **Les neuf modules manquants de la saison « Maîtrise de l'IA » sont
  écrits.** Neuf des douze modules de cette saison de démonstration
  s'affichaient en contenu générique. Chacun a maintenant son scénario, ses
  quatre choix commentés, son débrief et son quiz, avec des sources réelles.
  (#1042)

### Changed

- **Les saisons de démonstration sont servies rédigées hors mode démo.** Le
  service hébergé propose aussi les cinq saisons de démonstration, et le
  produit y renvoie de lui-même après une simulation de phishing ou une
  exposition détectée. Leurs 28 modules sortaient pourtant en contenu
  générique dès que le catalogue commercial était présent. Le chargeur
  cherche maintenant chaque module dans le catalogue commercial, puis dans
  les saisons de démonstration, et une reprise n'est proposée que si le
  contenu servi permet de la reprendre. (#1040)
- **Le lecteur rend une puce repliée comme une puce, et une citation comme un
  bloc.** Les contenus sont écrits avec des lignes repliées : une puce sur
  deux lignes était coupée, une liste numérotée repartait de 1, et chaque
  ligne d'une citation donnait son propre encadré. Sur les 476 débriefs du
  catalogue, 3 288 suites de puce sortaient en paragraphe : plus aucune.
  (#1036, #1037)
- **Les textes du produit sont accentués.** Modèles RGPD, questionnaire
  d'éligibilité NIS2, attestation d'exercice de crise, pages publiques,
  écrans d'administration, fiches d'urgence, catalogue et modules de
  démonstration : une partie de l'interface s'affichait sans accents. Les
  libellés des référentiels envoyés à CISO Assistant le sont aussi, sans
  créer de doublons chez les clients déjà synchronisés. (#1046, #1047,
  #1048, #1049, #1058)

### Fixed

- **NIS2 n'est pas transposée en France, et le site disait le contraire.**
  Des pages publiques, le README, le Pack NIS2 et des PDF que des clients
  signent affirmaient que la directive s'applique en France « depuis octobre
  2024 », ou citaient une loi de transposition qui n'existe pas. Le 17
  octobre 2024 était l'échéance donnée aux États ; au 30 novembre 2026, le
  projet de loi attend encore sa commission mixte paritaire. Chaque passage
  dit maintenant ce que la directive prévoit, et que ces obligations ne
  s'appliqueront en France qu'une fois la loi en vigueur. Le contenu des
  saisons est corrigé de la même façon, occurrence par occurrence, contre le
  texte de la directive. (#1034, #1035, #1039, #1050)
- **Des contacts et des liens d'urgence étaient faux ou morts.** Le Pack NIS2
  et les pages d'urgence donnaient pour le CERT-FR une adresse sans entrée
  DNS, pour Cybermalveillance.gouv.fr le numéro d'Info Escroqueries, et
  trois liens vers des pages d'erreur. Le bouton « Appeler maintenant » de
  `/urgence-cyber` composait un numéro factice, sous une note interne
  affichée en production. Chaque coordonnée a été relue sur la page de
  l'organisme : le CERT-FR au 3218 ou au 09 70 83 32 18, l'assistance de
  Cybermalveillance sur 17cyber.gouv.fr, le 3018 de 9 h à 23 h. (#1045,
  #1051)
- **La saison « Maîtrise de l'IA » citait des études introuvables.** Ses
  trois modules d'origine et la page `/maitrise-ia` prêtaient des chiffres à
  des études que rien ne retrouve. Ils sont retirés, ou remplacés par des
  sources vérifiées. L'outil Maturité IA de la console se comparait à une
  « médiane des PME » écrite en dur dans le code : la comparaison disparaît.
  (#1043, #1044)
- **Le contenu sur le règlement européen sur l'IA suit son calendrier réel**,
  celui du règlement (UE) 2026/1744 de juillet 2026, et le marquage CE n'y
  est plus demandé au déployeur. Trois bonnes réponses de quiz étaient
  fausses ou sans source : elles sont corrigées. (#1050, #1051)
- **`/comparatif` annonçait 503 épisodes rédigés pour 476 modules** : le
  compteur prenait les enquêtes pour des modules. (#1041)
- **Trois contrôles de sécurité du dépôt pouvaient finir verts sans avoir
  rien analysé.** La veille planifiée prenait tout échec du tirage de l'image
  pour un tag absent, et sautait l'analyse. La garde d'audit npm lisait le
  message d'erreur de npm comme un rapport vide : c'est arrivé une fois, le 4
  septembre. Et le résumé d'un échec annonçait une faille même quand l'audit
  n'avait pas eu lieu. Les trois échouent désormais franchement, en disant
  pourquoi. (#1060, #1063, #1064)

### Exploitation

Aucun changement de schéma.

**Instances auto-hébergées** : `docker compose pull` puis
`docker compose up -d` suffisent pour passer à HAProxy 3.2. La configuration
et l'emplacement du certificat ne changent pas.

Côté service hébergé : en production, le semis ne réécrit pas les titres et
descriptions des cinq saisons de démonstration. Ils sont alignés par une mise
à jour ciblée, après la livraison.

### Dépendances

- next et `eslint-config-next` 16.4.6 : les réponses des routes d'API sont
  désormais compressées. (#1052)
- `isomorphic-dompurify` 4.8.0, qui amène jsdom 31.0.1, `papaparse` 5.7.1,
  `recharts` 3.11.0 et `undici` 8.13.1. (#1057)
- Outils de développement : vitest 5.1.1, prettier 3.10.1, postcss 8.5.33.
  (#1053, #1056)
- Intégration continue : `codeql-action` v4, la v3 n'étant plus mise à jour à
  partir de décembre, puis `actions/checkout` et `actions/setup-node` v7.
  (#1059, #1066)

### Connu

- **L'avis picomatch de la 1.17.0 n'en était pas un** : GitHub l'a retiré le
  18 novembre, et l'acceptation datée qui le couvrait est supprimée. (#1062)
- **zlib dans l'image** : CVE-2026-4738, de gravité moyenne, corrigée par
  Alpine mais pas encore dans l'image de base `node:24-alpine`. Elle partira
  avec la prochaine image de base.
- **Le guide d'installation** promet encore un mode Kubernetes, un tableau de
  bord Grafana et Node 20, qui ne correspondent pas au dépôt.

## [1.17.0] - 2026-11-20 🔒 Le compose d'auto-hébergement ne porte plus de secret, et une image n'est taguée qu'après avoir démarré

Seize commits depuis la 1.16.2. Le premier motif de cette version est un
correctif de sécurité pour les instances auto-hébergées : le
`docker-compose.yml` du dépôt imposait au conteneur un secret de session
public, quel que soit le contenu du `.env`. **C'est aussi une rupture pour
ces instances : il leur faut un `.env` avec `AUTH_SECRET` et
`POSTGRES_PASSWORD` avant de relancer, et la marche à suivre est dans
[docs/upgrade.md](docs/upgrade.md).** Le service hébergé n'est pas concerné.
Avec lui : l'abonnement annuel n'est plus prélevé plus cher qu'affiché,
PostgreSQL se renouvelle enfin, Node passe en 24.22.3, et l'image publiée est
démarrée pour de bon avant de recevoir ses tags.

### Security

#### 🔒 Le compose d'auto-hébergement imposait un secret de session public

Le `docker-compose.yml` du dépôt écrivait en dur `AUTH_SECRET`, `CRON_SECRET`
et le mot de passe de la base, avec des valeurs de démonstration, et son
service `app` ne lisait pas le `.env`. Ce que le guide d'installation faisait
poser dans ce fichier n'arrivait donc pas dans le conteneur : une instance
signait ses sessions avec la valeur de démonstration, lisible par tout le
monde dans ce dépôt, alors que son `.env` en contenait une bonne. Rien ne s'y
opposait au démarrage.

Toute personne connaissant cette valeur pouvait se fabriquer une session sur
une telle instance, y compris d'administration, sans mot de passe. Le
`CRON_SECRET` de démonstration permettait, lui, de déclencher de l'extérieur
les tâches planifiées. Sont concernées les instances lancées avec le compose
du dépôt, ou avec un compose qui en garde ces valeurs, **depuis la 1.0.0**.
La démo et la production du service hébergé ont leurs propres secrets et ne
passent pas par ce fichier.

Ce qui change :

- **Le compose lit le `.env`** et ne contient plus aucune valeur pour
  `AUTH_SECRET`, `CRON_SECRET` ni le mot de passe de la base. `docker compose`
  refuse de lancer la pile tant que `AUTH_SECRET` et `POSTGRES_PASSWORD`
  manquent, avec un message qui dit quoi faire.
- **Le conteneur refuse de démarrer avec un secret d'exemple**, quelle que
  soit la façon de le lancer : `AUTH_SECRET` vide, de moins de 16 caractères
  ou égal à une valeur publiée dans ce dépôt, `CRON_SECRET` égal à celle de
  l'ancien compose. Comparaison exacte, aucune exception pour le mode
  démonstration, et la valeur d'un secret n'est jamais affichée.
- **La documentation dit ce qui se passe vraiment** : l'étape 2 du guide
  d'installation, `docs/configuration.md`, et une section de
  `docs/upgrade.md` qui explique comment savoir si une instance tournait avec
  le secret de démonstration, comment mettre à jour, ce que change un nouvel
  `AUTH_SECRET`, et quoi vérifier ensuite.

Une instance qui a tourné avec le secret de démonstration doit en générer un
nouveau, ce qui déconnecte tout le monde, puis passer en revue son journal
d'audit. 19 tests lancent le vrai point d'entrée, et l'essai de l'image
publiée passe avec la garde. (#1026)

#### Autres correctifs de sécurité

- **Node 24.22.3 dans l'image.** La version de sécurité du 11 novembre
  corrige seize CVE, dont sept de gravité haute, et met à jour l'analyseur
  HTTP (llhttp 9.4.4) et le client `fetch` embarqué (undici 7.30.2). Aucune
  des sept failles hautes n'est atteignable ici : elles visent un serveur
  HTTP/2 ou TLS tenu par Node, et l'application sert en HTTP/1.1 en clair
  derrière HAProxy. Rien ne signalait cette version, ni Dependabot, ni Trivy,
  ni `npm audit`. (#1025)
- **`effect` 3.22.4, par override.** GHSA-7589-6fvf-x4pw (CVE-2026-121707,
  gravité haute) : un déni de service par expression régulière dans
  `Schema.TemplateLiteral`. `effect` n'arrive que par Prisma, qui l'épingle à
  une version exacte et ne s'en sert que pour valider notre propre
  `prisma.config.ts`, sans appeler la fonction en cause. Ni la ligne 6 de
  Prisma ni sa dernière 7 ne sortent de la plage de l'avis : d'où
  l'override. (#1028)
- **Connecteur MCP : `hono` 4.13.17 et `@hono/node-server` 2.1.6.** Sept
  avis, six de gravité moyenne et un de gravité basse. Les deux paquets ne
  servent qu'au transport HTTP du SDK, et le connecteur ne parle qu'en
  stdio : il n'était pas concerné. (#1018)
- **PostgreSQL 16.16 pour l'image d'auto-hébergement**, qui épinglait encore
  la 16.15. (#1021)

### Added

- **Renouveler PostgreSQL.** La base suivait le tag mouvant
  `postgres:16-alpine`, que rien ne retirait : ni la livraison, ni une tâche
  planifiée, ni un redémarrage de l'hôte. Constaté le 15 novembre : la démo et
  la production en 16.13, avec trois versions de sécurité de retard.
  `scripts/update-postgres.sh` renouvelle l'image d'une pile et recrée la
  pile entière, parce que sous podman-compose la base ne se remplace pas
  seule. Ses garde-fous passent tous avant le premier arrêt, il refuse un
  changement de version majeure, prend un instantané chiffré en production,
  puis vérifie l'image, le volume, la version du serveur et `/api/health`.
  44 scénarios lancent le vrai script. (#1019)

### Changed

- **L'image publiée est essayée pour de bon, puis taguée.** Le job d'essai du
  workflow de publication était vert depuis sa création, le 23 mai, sans que
  le conteneur ait répondu une seule fois : une base factice, une variable
  que rien ne lisait, et une boucle d'attente sans branche d'échec. Il
  démarre maintenant l'image sur une base vierge, dans un réseau sans sortie,
  et exige `/api/health` à 200, une préparation sans étape en échec et une
  page d'accueil qui répond. Et les tags ne partent plus avant lui : l'image
  est poussée sous sa seule empreinte, essayée, et un job dédié pose ensuite
  `edge`, `latest` et les tags de version sur cette empreinte, puis les
  relit. Une image qui ne démarre pas reste au registre sans tag. (#1027,
  #1031, #1032)

### Fixed

- **L'abonnement annuel était prélevé plus cher qu'affiché, et le site disait
  HT.** La grille, le simulateur de `/tarifs` et la page de souscription
  annoncent l'annuel Pro à 2,50 € par utilisateur et par mois (-17 %), et
  l'annuel Starter à 15 € par mois (-21 %). Le montant transmis au
  prestataire de paiement appliquait une remise de 10 % : 2 592 € au lieu de
  2 400 € pour 80 sièges en Pro, 228 € au lieu de 180 € en Starter. Les prix
  sont TTC depuis le 20 août, mais le simulateur, le configurateur et
  `/admin/billing` écrivaient encore « HT ». Les prix viennent désormais
  d'une seule table (`lib/prix.ts`), qu'affichage et prélèvement lisent tous
  les deux, et un test compare siège par siège ce que la grille affiche à ce
  qui est prélevé. Le mensuel ne change pas. Non vérifié : un paiement réel,
  le montant transmis est tenu par les tests. (#1030)
- **Le serveur vocal Piper répondait 500 à toute synthèse**, depuis son
  premier commit : il passait le mauvais objet à la bibliothèque. Rien ne le
  signalait, son contrôle de santé ne fait que répondre, et l'application
  passe par Voxtral dès qu'une clé Mistral existe. Seul le mode
  `TTS_PROVIDER=piper`, l'option d'auto-hébergement, était touché. (#1020)
- **L'image PostgreSQL d'auto-hébergement démarre quel que soit l'umask de
  la machine qui la construit.** Son script d'initialisation reprenait les
  droits du checkout : construit depuis un dépôt cloné avec un umask qui
  retire la lecture aux autres, il devenait illisible pour l'utilisateur
  `postgres`, et la base s'arrêtait avant d'être créée. Trouvé par le premier
  vrai passage de l'essai de l'image publiée. (#1029)

### Exploitation

Aucun changement de schéma. **Instances auto-hébergées : lire
[docs/upgrade.md](docs/upgrade.md) avant de mettre à jour**, section
« Novembre 2026 ». Sans `AUTH_SECRET` ni `POSTGRES_PASSWORD` dans le `.env`,
la pile ne se lance plus, et `POSTGRES_PASSWORD` doit reprendre le mot de
passe actuel de la base, pas un nouveau.

Côté service hébergé, rien à changer sur l'hôte : la démo et la production
ont des secrets propres, que la garde laisse passer, et PostgreSQL y est en
16.16 depuis le 15 novembre. Les tags `latest` et de version de l'image
n'apparaissent désormais qu'une fois l'essai passé.

### Dépendances

- `@simplewebauthn/server` 14.1.0, `isomorphic-dompurify` 4.7.0, qui amène
  jsdom 31, et nodemailer 10.4.0. (#1023)
- Outils de développement : Tailwind et `@tailwindcss/postcss` 4.3.5.
  (#1022)
- Image de base Python du serveur vocal. (#1015)

### Connu

- **picomatch** : l'avis GHSA-fc5q-39xc-vjpf (CVE-2026-112366, gravité
  haute) couvre toutes les versions publiées, sans correctif amont. picomatch
  n'est ici qu'une dépendance de développement, absente de l'image, qui ne
  reçoit que les motifs de nos fichiers de configuration. Acceptation datée
  dans `.trivyignore.yaml`, qui expire le 15 décembre. (#1024)
- **vite 8.3.6** reste dans la plage de l'avis GHSA-p4f5-76q4-ffq7, comme en
  1.16.2 : le produit n'utilise vite que par vitest, sans serveur exposé, et
  vite ne fait pas partie de l'image.
- **Le compose d'auto-hébergement livre encore HAProxy 2.9**, une branche que
  son éditeur ne maintient plus. Le passage à la 3.2 est prêt et suivra dans
  la prochaine version.

## [1.16.2] - 2026-11-12 📦 Deux montées de sécurité, et un Dependabot qui attend sept jours

Quatre commits depuis la 1.16.1, aucun changement de code applicatif. Next et
undici ont chacun publié une version de sécurité la semaine dernière : treize
avis à eux deux, dont un seul peut concerner le produit. Elles entrent ici,
une fois passés les sept jours que le projet s'impose avant d'installer une
version. La configuration de Dependabot, elle, ne se comportait pas comme sa
documentation le décrit : elle est corrigée, preuve lue dans son journal.

### Security

- **next 16.4.5** : sept avis de gravité moyenne. Un seul peut concerner le
  produit : GHSA-7qx7-33qx-rqx2 (CVE-2026-119347), l'optimiseur d'images
  `/_next/image` pouvait traiter un SVG malgré le refus par défaut, alors que
  les espaces en marque blanche téléversent leur logo, SVG compris. Les six
  autres visent des fonctions que le produit n'utilise pas : la directive
  `use cache` et les Cache Components (GHSA-mfr8-8qww-v76h,
  GHSA-vc7v-qv4w-wrv8, GHSA-vvgp-ww4w-46vf, GHSA-rhh4-g77r-r9qj), le renvoi
  tel quel d'une réponse amont (GHSA-pc58-hwjq-p385) et le runtime Edge
  (GHSA-f3mh-rxg3-f5g2). (#1007)
- **undici 8.12.4** : six avis, dont un de gravité haute
  (GHSA-mqg3-3v4r-cm32, CVE-2026-116592), sur le cache HTTP, les
  intercepteurs et la vérification d'intégrité de `fetch`
  (GHSA-7xg3-fphp-28hg, GHSA-5rm8-gv32-r954, GHSA-9v6h-8rgp-m69f,
  GHSA-3g9m-rv3r-w5w2, GHSA-r4pc-4jcp-7pqc). Le produit n'utilise aucune de
  ces fonctions, et depuis la 1.16.1 ses appels par undici ne suivent plus
  aucune redirection. La montée a été essayée contre ce code avant sa
  fusion. (#1009)
- **Avis de sécurité de la 1.16.1** : le correctif des redirections sur les
  appels sortants est décrit dans GHSA-rvm2-qq96-q54q, publié le 9 novembre.

### Changed

- **Dependabot range ses PR par pile, et attend sept jours.** Le lundi
  9 novembre, Tailwind est arrivé coupé en deux PR : fusionnées ensemble,
  elles auraient donné un verrou invalide, sans conflit ni contrôle rouge.
  Cause lue dans le code de Dependabot : une dépendance va au groupe le plus
  spécifique qui la contient, pas au premier de la liste comme le dit sa
  documentation, et un groupe sans `patterns` passe pour plus spécifique
  qu'un motif à joker. Les deux groupes fourre-tout portent désormais
  `patterns: ["*"]`, le motif le moins spécifique, `eslint-config-next`
  rejoint la pile de `next`, et un délai de sept jours (`cooldown`) écarte
  les versions trop jeunes, au lieu de les proposer pour qu'on les fasse
  attendre à la main. Vérifié dans le journal du passage suivant : douze
  paquets rangés dans leur pile, aucun cédé à un groupe fourre-tout, et les
  versions de moins de sept jours écartées. (#1012)

### Exploitation

Aucun changement de schéma, rien à faire côté hôte. La garde des sept jours a
été tenue pour chaque version montée : âge relu à la seconde, empreintes du
verrou comparées au registre, aucun script d'installation nouveau. Les
instances auto-hébergées reçoivent les deux montées de sécurité par l'image
de cette version.

### Dépendances

- Outils de développement : vitest et @vitest/coverage-v8 5.1.0, vite 8.3.6,
  eslint-config-next 16.4.5, @tailwindcss/postcss 4.3.4, qui amène Tailwind
  4.3.4 dans tout l'arbre. (#1010)

### Connu

- vite 8.3.6 reste dans la plage de l'avis GHSA-p4f5-76q4-ffq7, publié le
  10 novembre : exécution de code par une requête au serveur de
  développement de vite, quand il est exposé au réseau. Le produit n'utilise
  vite que par vitest, sans serveur exposé, et vite ne fait pas partie de
  l'image. Le correctif, vite 8.3.7, suivra une fois ses sept jours passés.

## [1.16.1] - 2026-11-09 🔒 Les appels sortants ne suivent plus les redirections, et un lancement coupé est repris

Cinq commits depuis la 1.16.0, aucune fonctionnalité. Le premier motif de
cette version est un correctif de sécurité : les webhooks et le client CISO
Assistant validaient l'adresse de leur cible, puis suivaient ses redirections
vers des adresses que cette validation interdit. **Les instances
auto-hébergées sont concernées depuis la 1.0.0 : la mise à jour suffit, sans
réglage à changer.** Avec lui, trois corrections livrées la semaine
dernière : un lancement de simulation coupé est repris au lieu d'être
relancé sur tout l'espace, les saisons sectorielles ont leur section, et la
remise à zéro de la démo attend sur le bon port.

### Security

#### 🔒 Un appel épinglé ne suit plus aucune redirection

Les webhooks sortants et le client CISO Assistant appellent une adresse
saisie par l'administration d'un espace. Ils la valident (ni loopback, ni
lien-local, ni métadonnées cloud, et aucune plage privée pour les webhooks),
puis épinglent la connexion sur l'adresse validée, pour qu'une seconde
résolution DNS ne la déplace pas. Deux trous restaient. Aucun des trois
appels ne fixait l'option `redirect`, donc `fetch` suivait les redirections.
Et l'épinglage passe par `lookup`, que Node n'appelle que pour un nom
d'hôte : une adresse IP littérale ouvre le socket sans lui.

Une cible validée pouvait donc répondre par une redirection 307 vers
`http://127.0.0.1:port/` et faire rejouer la requête, méthode et corps
compris, sur une adresse interne au serveur. Reproduit de bout en bout sur le
client CISO Assistant : le service interne recevait le POST du login, et le
début de sa réponse revenait dans le message d'erreur du test de connexion.
Côté webhooks, seul le statut HTTP revenait. Une redirection vers un nom
d'hôte restait épinglée. Il faut un compte habilité à configurer ces
intégrations dans un espace : ADMIN ou MANAGER pour les webhooks, ADMIN ou
RSSI pour CISO Assistant. Toutes les versions depuis la 1.0.0 sont
concernées ; l'épinglage ajouté en 1.3.0 ne fermait pas ce chemin.

Deux verrous, chacun suffisant seul et vérifié séparément :

- **Le connecteur de l'agent épinglé** (`lib/net/pinned-agent.ts`) refuse
  toute adresse littérale absente de la liste validée
  (`ERR_PINNED_ADDRESS_REFUSED`). Nom ou littéral, le socket ne sort plus que
  vers une adresse validée ; la comparaison est numérique, donc insensible à
  l'écriture de l'adresse.
- **Les trois appels** partent en `redirect: "manual"`, et un statut 301,
  302, 303, 307 ou 308 devient un échec explicite : `redirect_refused` dans
  la dernière erreur d'un webhook, « Redirection refusée » côté CISO
  Assistant, avec un message qui dit quoi corriger.

33 tests nouveaux, dont six sur de vraies connexions locales ; chaque verrou
retiré fait échouer les siens. `SECURITY.md`, le rapport d'audit et la page
publique des webhooks disent désormais que les redirections ne sont pas
suivies. Le connecteur Python autonome n'est pas concerné : il tourne dans
l'organisation qui l'exploite, avec une URL qu'elle seule configure. (#1011)

### Fixed

- **Un lancement de simulation coupé est repris, plus relancé.** Une campagne
  de phishing lancée depuis l'interface garde sa date d'envoi vide tant que
  sa boucle d'envoi tourne, et pour de bon si le processus est coupé au
  milieu : livraison, redémarrage de l'hôte, plantage. Le cron horaire
  `phishing-launch` la prenait pour une campagne programmée jamais démarrée :
  il ajoutait à la cohorte chaque compte apprenant ou manager de l'espace,
  puis écrivait à tout le monde, personnes déjà servies comprises, avec le
  modèle codé en dur, sans le modèle de l'espace ni le pixel de suivi. Un
  lancement ciblé sur un groupe devenait un envoi à tout l'espace. L'envoi
  passe désormais par un seul point, `lib/phishing/dispatch.ts`, qui réserve
  chaque message avant de l'envoyer : de deux traitements concurrents un seul
  envoie, et la réservation laissée par un processus mort expire au bout de
  dix minutes. Le cron termine la cohorte d'un lancement sans y ajouter
  personne, et la campagne naît avec ses destinataires, en une seule
  écriture. Limite assumée : si la coupure tombe entre l'acceptation d'un
  message par le serveur SMTP et sa trace en base, cette personne, et elle
  seule, le reçoit deux fois. 56 tests, sur une base en mémoire qui rejoue
  coupures et concurrence. (#1005)
- **Les saisons sectorielles ont leur section.** Dix-sept saisons portent
  `famille:sectoriel` depuis juin : les dix saisons « Cyber » par secteur et
  les sept saisons « Mairie ». La page `/apprendre` et le tableau
  `/admin/modules` gardaient chacun leur liste de quatre familles : ces
  saisons tombaient dans « Autres parcours » côté apprentissage et, sans un
  mot, dans « Tout public » côté administration. Un revendeur ne retrouvait
  pas dans son administration le groupe affiché à ses équipes. Une seule
  liste désormais, `lib/catalogue/familles.ts`, une section « Sectoriel »
  côté administration et « Par secteur d'activité » côté apprentissage, et
  des tests de garde : aucune saison sans famille connue, un libellé pour
  chaque famille des deux côtés. (#1004)
- **La remise à zéro de la démo attend sur le port que podman publie.**
  `scripts/reset-demo.sh` lisait son port d'attente dans la trace de la
  dernière bascule, qui ne décrit pas ce qui tourne : après un redémarrage de
  l'hôte, une pile revient en couleur a sans réécrire cette trace. Une démo
  dans cet état aurait été remise à zéro correctement, puis attendue
  180 secondes sur un port où rien n'écoute, sans vérification des comptes de
  démonstration. Le script demande désormais son port à podman pour chaque
  conteneur qu'il va arrêter, avant de l'arrêter, et s'arrête sans rien
  toucher si podman ne sait pas répondre. Premier test d'un script shell du
  dépôt : 14 scénarios dans un bac à sable, dont 12 échouent sur l'ancien
  script. Vérifié par la remise à zéro du dimanche 8 novembre. (#1006)

### Exploitation

Une colonne nouvelle, `PhishingResult.mailAttemptedAt`, vide sur les lignes
existantes, posée par le `db push` de la livraison ; aucune migration de
données. Un webhook ou une connexion CISO Assistant dont l'adresse répondait
par une redirection échoue désormais avec un message explicite : il faut
saisir l'adresse finale. Rien de fiable n'en dépendait, un 301 ou un 302
suivi transformait déjà le POST en GET sans corps ; le cas réel, une « URL de
base » en `http://` devant un serveur qui force `https`, échouait déjà en
« Login echec 405 ». Après un redémarrage de l'hôte, la couleur en service se
lit avec `podman ps`, pas dans la trace de la dernière bascule.

### Dépendances

- nodemailer 10.3.1. (#995)

## [1.16.0] - 2026-11-03 🤝 Le revendeur administre ses clients, et le lien magique passe les antispams

Le lendemain de la 1.15.0, pour le premier revendeur : il administre lui-même
les groupes et les modules de chacun de ses espaces clients, et il se connecte
depuis sa boîte Microsoft 365, dont l'antispam consommait le lien magique
avant lui. Au passage, l'administration agit enfin dans l'espace qu'elle
affiche, et les dates s'écrivent pareil sur le serveur et dans le navigateur.

### Added

#### 🤝 Gestion déléguée des espaces enfants

Un revendeur, ou le siège d'une organisation multi-établissements, peut
administrer les espaces qu'il a créés : personnes, groupes, modules prescrits.
Un indicateur par espace enfant, `Tenant.parentManaged`, posé par le parent
et révocable par le parent comme par Humanix ; la règle tient en une ligne
dans `lib/tenant-membership.ts` : les ADMIN et RSSI du parent ont leur rôle
dans l'enfant qui porte l'indicateur, MANAGER exclu, et un accès externe
accordé explicitement garde la main. Aucune ligne d'accès à synchroniser.
Administrer un enfant, c'est ouvrir `/admin` sur son hôte, sous-domaine de
marque ou slug : jamais de sélecteur d'espace.

Portail revendeur : case « Gestion déléguée » à la création d'un client,
colonne Gestion et lien « Administrer ↗ » dans la liste, interrupteur sur la
fiche. Multi-établissements : un établissement naît administré depuis le
siège, « Gérer depuis le siège » pour ceux créés avant. L'espace géré voit un
bandeau « Gestion déléguée : cet espace est aussi administré par X », pendant
du bandeau inter-espaces que voit le parent. Côté Humanix : état et
interrupteur sur la fiche super-admin, section « Admins délégués du parent »,
source « délégué » dans l'inventaire ANSSI des comptes à privilèges, qui
reste exhaustif. Chaque bascule est journalisée (`TENANT_UPDATED`). (#999)

### Fixed

- **L'administration agit dans l'espace affiché, plus dans l'espace
  d'origine.** Depuis le 23 mai, un compte peut recevoir un accès à un autre
  espace et y naviguer par son sous-domaine, mais la migration des pages
  s'était arrêtée à trois fichiers : quarante autres, dont Groupes et
  Modules, lisaient encore l'espace de la session. Sur le sous-domaine d'un
  client, le bandeau annonçait le client et les actions touchaient l'espace
  d'origine. Aucun accès externe n'ayant été accordé, personne n'était
  exposé. Cent fichiers passent par l'espace actif et le rôle effectif ; un
  sous-domaine sans accès n'est plus remplacé en silence par l'espace
  d'origine ; le sous-domaine de marque est reconnu comme hôte ; un test de
  garde interdit toute lecture de l'espace de session dans `app/admin`,
  `app/api/admin` et `lib/impersonation`. La suite d'isolation des actions
  admin, sautée en silence depuis des mois, tourne de nouveau. (#997)
- **Le lien magique survit aux antispams.** Le jeton était consommé au
  premier GET du callback ; Microsoft 365 ouvre les liens reçus pour les
  analyser, avant la personne, qui tombait sur « lien invalide ou expiré ».
  Le mail pointe désormais sur `/connexion/lien`, une page sans effet dont
  le bouton « Me connecter » confirme en POST ; un robot qui suit le lien ne
  soumet pas le formulaire. Même parade pour les invitations. Les liens
  envoyés avant la livraison restent valables. Vérifié en production. (#1000)
- **Les dates des composants client s'écrivent à l'heure de Paris.** La page
  Sécurité du profil levait une erreur d'hydratation React à chaque
  ouverture : le serveur en UTC et le navigateur à Paris ne formataient pas
  la même heure. Neuf composants client passent par `lib/date-paris.ts`,
  fuseau fixe, et une règle du dépôt interdit aux fichiers client de
  formater une date selon le fuseau du processus (147 fichiers parcourus).
  Les dates s'affichent à l'heure de Paris quel que soit le fuseau du
  navigateur, comme sur les factures et les exports. (#1001, #1002)

### Exploitation

Deux colonnes nouvelles sur `Tenant`, `parentManaged` et `parentManagedAt`,
avec valeur par défaut, posées par le `db push` de la livraison ; aucune
migration de données, et rien ne change pour les clients existants tant que
le parent n'active pas la délégation. Les établissements créés à partir de
maintenant naissent administrés depuis le siège. La démo ne permet pas
d'essayer le lien magique, son mode n'a pas de fournisseur e-mail : le
contrôle se fait en production. Avant d'activer la délégation chez un client
réel, les modèles de contrat de revente et de DPA restent à compléter.

### Dépendances

- postcss 8.5.32. (#994)

## [1.15.0] - 2026-11-02 🎯 Des saisons prescrites par groupe, et des textes pour tout le monde

Dix jours après la 1.14.0 : l'administration choisit enfin quelles saisons
s'adressent à quels groupes, l'interface et les courriels ne présupposent plus
le genre de la personne qui lit, le rapport mensuel au comité de direction part
pour la première fois depuis sa création, et la CI ne dépend plus du cache de
GitHub.

### Added

#### 🎯 Prescrire une saison à des groupes

Jusqu'ici « obligatoire » valait pour tout l'espace, et le ciblage d'un
épisode ne faisait que surligner. Une saison peut désormais être **prescrite**
à un ou plusieurs groupes : en tête des recommandées pour eux (« prescrite à
ton groupe »), obligatoire pour eux seulement quand elle l'est dans l'espace,
et toujours consultable par tout le monde. Prescrite, pas dédiée : rien n'est
retiré du catalogue de personne. La règle est écrite une seule fois dans
`lib/catalogue/prescription.ts`, et tous les lecteurs passent par elle :
`/apprendre`, le parcours d'arrivée, les relances d'obligatoire, le score de
risque, l'API v1 qui expose les groupes visés par saison. Nouvelle table
`TenantSaisonGroupe`, à clé étrangère vers le groupe plutôt qu'un CSV de
slugs ; sans affectation, rien ne change pour personne. (#988)

Côté administration : sur `/admin/modules`, un bouton « Pour qui » par saison
(« Tout l'espace » ou la liste des groupes cochés), un badge dans la ligne, un
filtre « Prescrites à des groupes » et une action en lot « Prescrire à… » ;
sur `/admin/groupes`, la colonne « Modules prescrits ». L'import CSV accepte
une colonne `groupes` (slugs ou noms, rapprochés sans accents ni casse ; sans
cette colonne, le `service` est rapproché d'un groupe du même nom). **Aucun
groupe n'est créé depuis le fichier** : un libellé inconnu sort en erreur, et
une personne déjà présente est ajoutée aux groupes indiqués, jamais retirée
des autres. Chaque changement est audité (`SAISON_GROUPS_CHANGED`). (#989)

### Changed

#### ✍️ Des textes qui ne présupposent pas le genre

Plus aucun point médian dans l'interface ni dans les courriels. Les vingt-six
« prêt·e », « seul·e », « invité·e », « abonné·e », « employé·es »,
« Dirigeant·e » sont remplacés par des formulations épicènes de même sens :
« on se lance pour 5 minutes ? », « apprendre en solo », « votre adresse est
abonnée », « les salariés et les particuliers », « Direction ». Les rôles sont
nommés par leur fonction, et les personas du repli d'épisode ne parlent plus
au masculin générique (« Vous êtes membre du personnel », « Vous travaillez
dans une organisation française »). Dix-huit fichiers ; les tests et le
contenu des saisons ne sont pas touchés. (#990)

### Fixed

- **Le rapport mensuel au comité de direction n'était jamais parti.** La
  crontab appelle chaque job en POST ; la route, créée le 14 août, n'exposait
  que GET et répondait 405 avant même de lire le secret, le 1er septembre, le
  1er octobre et le 1er novembre. POST ajouté, et un test parcourt désormais
  toutes les routes de `app/api/cron` pour exiger le verbe que l'ordonnanceur
  utilise. (#993)
- **La CI ne dépend plus du cache GitHub Actions.** Le quota de sortie du
  compte était dépassé (« Egress is over the account limit ») : chaque run
  restaurait 10 à 15 Go et les jobs restaient bloqués dix minutes sur Setup
  Node.js, cause réelle des délais relevés dans la 1.14.0. Les exécuteurs
  sont des machines persistantes : `npm ci` à chaque job sur leur cache npm
  local, cache buildx local avec rotation, et les 12 Go de caches GitHub
  supprimés. Un run complet tient en sept minutes. (#987)

### Security

- **Connecteur MCP** : zod 4.6.7 (GHSA-mrhx-c7xc-m3w5, HIGH, épuisement
  mémoire), body-parser 2.4.0 (GHSA-27r3-jxmh-p828, HIGH, déni de service),
  fast-uri 3.1.9 (quatre avis), @hono/node-server 2.1.5
  (GHSA-rmxm-3fg6-px4f, `serveStatic`), @vitest/mocker 4.1.12 (deux avis),
  ip-address 10.7.4. L'acceptation datée posée le 25 octobre sur body-parser,
  le temps que la 2.4.0 ait ses sept jours, est levée : `.trivyignore.yaml`
  est de nouveau vide. (#978, #980, #985, #986)
- **nodemailer 10.2.1** : trois avis MEDIUM sur `addressparser`
  (GHSA-85x2-q946-cp5h, GHSA-8c8m-p3m8-cjg8, GHSA-m943-m63m-w62w), un
  destinataire pouvait sortir d'une adresse mal fermée. (#979, #984)

### Exploitation

Une table nouvelle, `TenantSaisonGroupe`, créée par le `db push` de la
livraison, sans migration de données. Rien à faire côté hôte. Le rapport
d'octobre au comité de direction a été rejoué à la main le 1er novembre ; le
rejeu envoie le rapport du mois précédent, ne pas le relancer deux fois. Toutes
les montées de dépendances ont respecté la garde des sept jours.

### Dépendances

- Next et eslint-config-next 16.4.3, isomorphic-dompurify 4.6.0, undici
  8.12.3, postcss 8.5.31, vite 8.3.5 ; connecteur : vitest 4.1.12. Images de
  base node 24-alpine et postgres 16-alpine ré-épinglées sur leurs digests du
  1er novembre. (#981, #983, #984, #991, #992)

## [1.14.0] - 2026-10-23 🧠 L'IA au quotidien, et une démo qui se remet à zéro

Deux semaines de petites choses qui comptent : une saison entière sur l'IA
telle qu'elle entre vraiment dans une équipe, une démo qui redevient propre
chaque dimanche, un bug signalé par un revendeur corrigé le jour même, et une
série de correctifs de sécurité dont deux avis DOMPurify publiés la veille de
cette version.

### Added

#### 🧠 Saison « IA au quotidien : les dangers et les bons réflexes »

Six épisodes tout public, ordre 80, en complément des trois saisons existantes
sur l'IA (IA générative au bureau, Deepfakes, AI Act) sans les recouvrir :
l'IA que personne n'a validée, l'IA qui se trompe avec aplomb, l'assistant qui
a les clés et l'injection indirecte, le mail sans faute qui n'est plus un
indice, les personnes derrière les données, et le réflexe IA, la règle
d'équipe en cinq lignes transposée à la maison. Vouvoiement, accents, aucun
genre présupposé, scénario à quatre choix, débrief, trois questions. Le
catalogue passe à **80 saisons et 476 modules**, chiffres mis à jour partout
où ils s'affichent. (#972)

#### 🔄 La démo se remet à zéro le dimanche

`scripts/reset-demo.sh`, planifié le dimanche à 03h30 dans la crontab
versionnée : arrêt de la couleur qui sert, schéma de la base de la démo vidé
sans toucher au volume, rejeu de la préparation de l'image livrée exactement
comme une livraison, redémarrage, vérification des comptes de démonstration et
du catalogue. Il refuse tout `.env` qui ne dit pas `STACK=demo` et
`DEMO_MODE=true`, donc jamais la production. Synthèse dans `cron.log` au
format des crons, visible sur le tableau d'exploitation et par la règle 15.
Remplace un cron système et un script de mai 2026, jamais versionnés, écrits
pour l'ancienne pile et qui échouaient chaque nuit. (#971)

#### 📣 Règles d'alerte sans jeton

`provisionner-alertes.py --console` imprime un script à exécuter dans l'onglet
Grafana connecté : Cockpit n'offre pas de compte de service, la session du
navigateur est la seule voie. C'est ainsi que les règles 8 à 18 ont été
créées. Le guide des alertes décrit l'acheminement réel, Telegram et une route
`warning` à rappel quotidien. (#957, #958)

### Fixed

- **L'emoji « technicien » ne casse plus la création d'un groupe.** Signalé
  par un revendeur : choisir 🧑‍🔧 renvoyait une erreur React 441. Les actions
  tronquaient l'emoji à quatre unités UTF-16 ; cette séquence en fait cinq,
  coupée elle finissait par une demi-paire de substitution que Prisma refuse.
  `premierGrapheme()` garde le premier caractère tel que l'œil le voit, sur
  les groupes et les modèles de phishing. (#969)
- **Le seed de démonstration ne tournait plus à la livraison** : depuis le
  passage de la commande de seed dans `prisma.config.ts`, le fichier n'était
  pas copié dans l'image et `prisma db seed` sortait en silence. Les comptes
  survivaient parce que la base n'était jamais vidée. L'image copie le
  fichier, l'entrypoint lance le seed compilé et s'arrête s'il échoue. (#971)
- **Le réglage des intervalles de groupes d'alerte** envoyait une durée en
  texte et aurait, format corrigé, effacé les règles du groupe : le script
  relit le groupe et le renvoie complet. (#957)
- Des contrôles de CI de dix secondes rougissaient parce que la restauration
  du cache de 1 Go dépassait leur délai de cinq minutes : délais à 8 et 10
  minutes. (#970)

### Security

- **dompurify 3.4.17** : deux avis publiés le 22 octobre sur la 3.4.16,
  GHSA-cg2g-xh64-v4q7 (CRITICAL, contournement de `SAFE_FOR_TEMPLATES`) et
  GHSA-mrv2-3pqr-j5jr (HIGH, `IN_PLACE`). Ce tag republie l'image `latest`
  corrigée.
- **Connecteur MCP** : @modelcontextprotocol/sdk 1.32.1 (quatre avis HIGH,
  dont des jetons d'un autre serveur acceptés), vite 8.3.4 (trois avis sur
  launch-editor), hono 4.13.13 (GHSA-5r4p-p66f-jhc7). (#973, #974)
- Next 16.4.2, React et React DOM 19.3.1, nodemailer 10.1.1, undici 8.12.2,
  zod 4.6.7, isomorphic-dompurify 4.5.0. (#959, #961, #964, #966)

### Exploitation

Aucune migration. Côté hôte, déjà en place sur humanix-prod-01 depuis le
20 octobre : crontab réinstallée avec la ligne du dimanche, ancien cron
système de remise à zéro retiré. Toutes les montées de dépendances ont
respecté la garde des sept jours, vérifiée sur le lockfile et à l'heure près.

### Dépendances

- vitest 5.0.5, @vitest/coverage-v8 5.0.5, prettier 3.9.10, eslint-config-next
  16.4.2, postcss 8.5.30, vite 8.3.4. (#960, #962, #965, #967)

## [1.13.0] - 2026-10-08 🔭 Voir enfin ce qui se passe sur la machine

Une semaine d'exploitation après la veille du salon. Rien ne surveillait la
machine ni la crontab, et c'est en construisant les tableaux de bord qu'on a
découvert que la moitié des crons de production échouaient depuis six
semaines. Côté produit, Hex a des quotas et un modèle par plan, parce que les
jetons Mistral sont désormais payants, et la console se déplie enfin sur
iPad.

### Added

#### 🔭 Observabilité : quatre tableaux de bord, dix-huit règles

- **Le journal HAProxy dans Loki**, structuré par Vector : adresse IP,
  méthode, chemin sans paramètres, statut, octets, durée, terminaison. Qui
  nous scanne, qui martèle l'authentification, ce que HAProxy refuse, les
  échecs TLS. Tableau de bord « Trafic HAProxy & attaques », règles 8 à 11.
  Décision RGPD documentée dans `infra/vector/vector.yaml` : finalité
  sécurité, rétention 7 jours, paramètres de requête retirés avant envoi. (#939)
- **Le tableau de bord d'exploitation** : CPU, charge, mémoire, disques par
  système de fichiers, CPU et mémoire par conteneur via les cgroups podman,
  jours restants des certificats, sauvegardes, crons réussis et échoués par
  job, taille, connexions, cache et tuples morts de PostgreSQL.
  `scripts/host-stats.py` mesure chaque minute depuis la crontab, Vector
  convertit en jauges ; les journaux de `/var/log/humanix` partent dans Loki
  avec leur résultat. Règles 12 à 16 et 18. (#941, #945, #947)
- **Le tableau de bord « Produit & Hex »** : connexions, comptes, espaces,
  épisodes terminés, règles lues, campagnes et courriels, messages Hex par
  résultat, plan et modèle, refus de quota, erreurs fournisseur et **coût
  Mistral estimé** avec la grille du 1er octobre. Quatre compteurs ajoutés
  au registre : `humanix_hex_messages_total`, `humanix_hex_caracteres_total`,
  `humanix_courriels_total`, `humanix_episodes_termines_total`. Règle 17. (#943)
- **Les règles 8 à 18 se créent par l'API** avec
  `infra/grafana/provisionner-alertes.py`, idempotent, au lieu d'une heure de
  clics. (#946)

#### 🤖 Hex : quotas, modèle par plan, plafond d'instance

- Plafonds par personne et par jour (40 / 200 / 500), par espace et par jour
  (120 / 800 / 2 500), en plus de l'heure ; plafond quotidien de l'instance
  `HEX_DAILY_CAP`, 500 par défaut avec Mistral. Le palier gratuit reçoit
  `mistral-small-latest` (`HEX_AI_MODEL_STARTER`), les plans payants le
  modèle configuré. Un message par portée, sans genre présupposé. (#937)
- Plus aucune IA facturée en démo, quelle que soit la clé : les comptes de
  démonstration sont partagés par tous les visiteurs. Le bouton de Hex
  n'apparaît qu'avec une session. (#936)

### Fixed

- **La moitié des crons de production échouaient depuis le 19 août** :
  `cron-host.sh` visait toujours le port 3000 alors que la bascule bleu/vert
  alterne entre 3000 et 3010. La cible suit désormais la couleur active,
  lue dans la trace de livraison puis sondée. 1 468 échecs silencieux en six
  semaines : campagnes non lancées, purges sautées. (#940)
- **La barre latérale de la console sur iPad** : Tailwind v4 n'applique
  `hover:` que sous `@media (hover: hover)`, la barre ne se dépliait jamais au
  toucher. Elle s'épingle d'un toucher, se replie proprement après
  navigation. (#933, #934)
- L'accueil affichait encore « 344 modules », littéral oublié par la
  centralisation des chiffres ; le test de dérive vérifie désormais que
  chaque page publique importe la constante. (#935)
- Plus de bulle « Voir la démo » sur l'accueil. (#936)
- La sonde des certificats n'écrit plus deux lignes d'erreur par minute dans
  HAProxy : HTTP/1.1 seul, fermeture propre, une poignée de main par heure. (#947)
- L'en-tête `Retry-After` de la route de chat annonçait 4 secondes au lieu
  d'une heure. (#937)

### Changed

- **Observatoire des fuites** : plus aucune mention ni lecture d'une source
  retirée avant la première version, à la demande de son éditeur ; la
  description de page ne cite que FrenchBreaches et Bonjour la Fuite, le
  paramètre de filtre n'accepte plus cette source, la veille d'exposition
  ne lit que les sources actives, ni nom ni adresse ne subsistent dans
  l'image. (#938, #944)
- Documentation du monitoring : jamais de `podman-compose up` à la main dans
  `/opt/humanix-prod` (une troisième pile en naît), le montage du fichier
  `haproxy.log` fige son inode à la rotation (`copytruncate` côté hôte),
  sonde externe de disponibilité à ouvrir chez un tiers. (#942, #948, #945)

### Security

- **sharp 0.35.5** (GHSA-wq5f-xc86-pv6w, HIGH, dépendance librsvg) et
  **source-map-js 1.2.2** (CVE-2026-93749, HIGH, déni de service), relevés par
  le scan planifié sur les deux images publiées. (#955)
- **Connecteur MCP** : @modelcontextprotocol/sdk 1.31.0 (GHSA-6qxp-vccf-f47h,
  HIGH), proxy-addr 2.0.8 (GHSA-jqcg-44mw-7w3h, CRITICAL), source-map-js 1.2.2,
  dans son propre lockfile. (#955)
- Next 16.3.8, nodemailer 10.0.13, isomorphic-dompurify 4.4.0,
  @simplewebauthn/server 14.0.3, dompurify 3.4.16. (#932, #949, #950)

### Exploitation

Aucune table nouvelle. Côté hôte, une fois : `infra/logrotate/humanix`
installé, crontab réinstallée (`host-stats.py` chaque minute, acme.sh
journalisé), `copytruncate` pour `/etc/logrotate.d/haproxy`, exclusions AIDE.
Tout est déjà en place sur humanix-prod-01 depuis le 4 octobre. Ce tag
republie l'image `latest` : le scan de sécurité planifié, en échec depuis le
6 octobre sur les deux images, repasse au vert.

## [1.12.0] - 2026-10-01 📜 Les règles de la commune, adoptées en conseil, affichées, lues

Tout le parcours Mairies repose sur le même ressort : des règles qui ne
demandent pas de juger, et l'autorité qui couvre le refus. Le produit
l'enseignait, il ne le produisait pas. Une commune repart désormais avec la
trace qu'elle a décidé. Et deux correctifs de sécurité, dont une exécution de
code à distance dans Next, qui n'avaient pas encore d'image publiée.

### Added

#### 📜 Les règles de l'organisation

- **Cinq règles**, versionnées dans le code (`lib/regles-organisation/regles.ts`),
  écrites une fois avec le vocabulaire du type d'organisation : commune
  (conseil municipal, le maire), intercommunalité (conseil communautaire, la
  présidence), entreprise (la direction). Aucun ordre de paiement par
  téléphone, même du maire ; chaque demande passe par un canal que nous
  détenons ; un compte par personne ; refuser et faire attendre n'est jamais
  une faute ; on déclare, on porte plainte, on n'accuse pas. Plus les
  engagements de l'organisation : attestations, parcours par poste,
  inventaire, restauration testée, exercice sur table annuel, revue annuelle.
- **L'acte d'adoption en PDF** : en-tête, visas (CGCT L2121-29, RGPD art. 32),
  considérants, cinq articles, clôture, signature, annexe avec le texte
  complet ; pointillés pour les champs vides ; mention « modèle à adapter, ne
  constitue pas un conseil juridique ».
- **L'affiche** des cinq règles en A4, pour le secrétariat et l'accueil.
- `/admin/regles` (ADMIN, RSSI) : formulaire, deux téléchargements, tableau des
  attestations par personne ; entrées dans le menu, la recherche et les outils
  du parcours RGPD.
- `/regles` : les règles telles que chaque personne les lit, bouton « j'ai lu
  les règles », une attestation par personne et par version, journalisée ;
  une carte sur `/apprendre` tant que l'attestation manque.
- Modèles `ReglesOrganisation` et `LectureRegles`, additifs, sans enum,
  compatibles bleu/vert. Aucune barrière de plan. (#927)

### Security

- **Next 16.3.6** : exécution de code à distance dans `ImageResponse` de
  `next/og` (GHSA-vcvr-r3jv-pc5j, critique). L'application n'y était pas
  exposée, la seule image générée depuis un paramètre d'URL refuse toute
  valeur hors d'une liste fixe, mais l'image publiée portait la version
  vulnérable. (#921)
- **nodemailer 10.0.10** : quatre avis HIGH, dont un cache DNS global qui
  réutilisait le `servername` TLS entre transports, donc entre tenants, alors
  que nous construisons un transport SMTP par tenant. Les types sont embarqués,
  `@types/nodemailer` est retiré. (#925)
- Avis modérés : brace-expansion (racine, développement), ip-address et
  fast-uri dans le connecteur MCP. (#924, #926, #928)

### Changed

- Images de base par empreinte : node 24-alpine et postgres 16-alpine mises à
  jour. (#929, #930)
- Dépendances : undici 8.11.2, isomorphic-dompurify 4.3.0 ; eslint-config-next
  16.3.6, prettier 3.9.9, vite 8.3.1. (#922, #923)

### Exploitation

Deux tables ajoutées par `db push` au démarrage (`ReglesOrganisation`,
`LectureRegles`), aucune reprise de données. Le tag publie l'image `latest`
corrigée : le scan de sécurité planifié, en échec depuis le 30 septembre sur
cette image, repasse au vert.

## [1.11.0] - 2026-09-27 🏛️ Mairies, revendeurs et mise en conformité

Une collection écrite pour le salon des maires, un premier revendeur qu'on
sait facturer, et un état des lieux légal fait le jour même : trois choses
qui pouvaient nous être reprochées ont été corrigées, et deux qui manquaient
ont été écrites. Le catalogue passe de **72 à 79 saisons** et de **428 à 470
épisodes**.

### Added

#### 🏛️ Collection Mairies : sept saisons par population de la mairie

Écrites pour le salon des maires du 2 octobre 2026, audience `collectivites`,
famille sectorielle, sans aucun chiffre réglementaire affirmé. Chaque saison
se termine par un épisode de synthèse « le réflexe … ».

- `mairie-maire-et-elus` : la voix, le nom et les comptes d'un élu sont
  publics, donc imitables ; aucun ordre de paiement par téléphone, même du
  maire.
- `mairie-secretaire-de-mairie` (« Mairie : le secrétariat de mairie ») : un
  seul poste, tous les circuits d'argent et d'accès ; cinq règles qui ne
  demandent pas de juger, et le soutien du maire pour dire non.
- `mairie-accueil-etat-civil` : le guichet remet des identités ; un canal que
  la mairie détient pour chaque demande, du faux fils au faux agent de la
  préfecture.
- `mairie-services-techniques-eau` : les équipements ouvrent des vannes et
  des portes, pas des fichiers ; la commune tient elle-même ses clés.
- `mairie-enfance-ecoles-ccas` : les données des enfants et des familles
  fragiles ne vivent que dans des outils de la commune.
- `mairie-police-municipale-videoprotection` : des images que tout le monde
  veut voir ; chaque demande, chaque réquisition, chaque appareil s'inscrit
  dans un cadre.
- `mairie-direction-intercommunalite` : cinq questions qu'aucun prestataire ne
  posera à la place de la direction.

Avec « Cyber-Collectivités » en porte d'entrée, le parcours Mairies compte
huit saisons. (#914, #915)

#### 💶 Revendeurs : grille par paliers, facture mensuelle, devis

Le premier revendeur (un prestataire informatique qui ouvre des espaces pour
ses clients) existait depuis la 1.10.0 ; il fallait pouvoir le facturer et
lui chiffrer un devis sans manipulation manuelle. (#913)

- `lib/reseller/tarification.ts` : licence mensuelle de l'espace revendeur
  (40 € HT), puis utilisateurs actifs cumulés des espaces clients par
  tranches progressives (1,80 € jusqu'à 100, 1,50 € jusqu'à 500, 1,20 €
  jusqu'à 2 000, 0,90 € au-delà), plancher de huit utilisateurs facturés par
  espace client. Arithmétique en centimes, monotonie testée.
- Relevé du mois et bouton « Émettre la facture » sur la page superadmin du
  revendeur, référence idempotente `revendeur:<tenant>:<AAAA-MM>` ; le
  revendeur voit la même consommation sur `/admin/revendeur`.
- `/superadmin/devis-revendeur` : devis PDF (react-pdf), paramètres bornés,
  rien n'est stocké.
- CGV, article 15 « Revendeurs et marque blanche », et modèle de contrat de
  revente `docs/CONTRAT-REVENTE-MODELE.md` avec la chaîne de sous-traitance
  des données (client final responsable, revendeur sous-traitant, Humanix
  sous-traitant ultérieur). (#918, #919)

#### 📄 Informer les collaborateurs avant le premier exercice

- `/admin/conformite-rgpd/note-information` : deux notes d'information
  pré-remplies avec le nom de l'organisation, imprimables, l'une pour les
  exercices de simulation, l'autre pour la veille d'exposition (Code du
  travail L1222-4 et L2312-38). Source versionnée dans `docs/modeles/`.
- Le bandeau « cadre éthique et légal » existe en quatre variantes
  (phishing, vishing, smishing, exposition) et couvre enfin les pages qui
  n'en avaient pas ; il renvoie vers la note. (#918)

#### 🧾 Preuve d'acceptation des conditions

- `User.cguVersion` et `User.cguAcceptedAt` à l'inscription ;
  `Tenant.cgvVersion` et `Tenant.cgvAcceptedAt` à la souscription (case
  « j'accepte les CGV » exigée par le formulaire et par la route, version
  transmise dans les métadonnées Mollie) et à la montée de gamme.
- `lib/legal/versions.ts` : version et date fixes de chaque document légal ;
  les pages n'affichent plus la date du jour. (#918)

#### 🔢 Une seule source pour les chiffres publics du catalogue

`lib/catalogue-chiffres.ts` alimente tarifs, comparatif, certificat, pricing,
mapping GRC et les bandeaux de la démo ; un test compare les constantes au
catalogue réel quand content-pro est présent et vérifie que README, manifest
et `docs/OPEN_CORE.md` citent les mêmes nombres. (#916)

#### 📚 Documents

`docs/AIPD-SCORING-COLLABORATEURS.md` et
`docs/exposition-numerique/aipd-trame.md` complétés et datés,
`docs/DPA-MODELE.md` (Mistral AI, cas du revendeur), `docs/COMPLIANCE.md`
(règlement IA, chaîne revendeur, versions), `docs/VENDRE-AUX-COLLECTIVITES.md`
(Chorus Pro, mandat administratif, seuils, pièces à fournir). (#919)

### Changed

#### ✍️ Des textes qui ne présupposent pas le genre des rôles

Les saisons Mairies écrivaient « Tu es seule » au secrétariat et « Tu es
seul » à l'accueil. Réécriture des sept saisons et de quatre saisons de
septembre (hôtellerie, commerce, immobilier, transport), sans point médian :
aucun accord de genre sur l'apprenant, rôles génériques par la fonction ou en
forme épicène (le secrétariat, la direction de l'école, l'équipe d'animation,
la personne en stage, l'agent de police municipale, l'agent du CSU), fonctions
institutionnelles gardées au générique, plus de « monsieur le maire » ni de
« Madame » adressés à l'apprenant. 35 fichiers, 185 remplacements vérifiés un
à un. (#917)

#### ⚖️ Pages légales et allégations publiques

- CGV : l'article formation est requalifié (l'abonnement est un service de
  sensibilisation, pas une action de formation professionnelle ; pas
  d'organisme déclaré, pas de Qualiopi, pas d'OPCO), le placeholder DREETS a
  disparu, la décision citée pour les clauses types est la 2021/915, le DPA
  est accepté à la commande pour les offres en ligne et signé pour Enterprise
  et revendeurs, Mistral AI figure parmi les sous-traitants.
- CGU : section 10 bis « Fonctions d'intelligence artificielle » (règlement
  UE 2024/1689, art. 50). Confidentialité : Mistral AI et Plausible. Trust
  Center : Mistral AI.
- Certificat : la section « reconnaissance » dit qu'aucun label public ne
  couvre ce type de plateforme et qu'aucune démarche formelle n'est engagée ;
  plus de « RGS B ». Manifeste et comparatif : plus de Qualiopi.
- Hex annonce sous chaque réponse et synthèse qu'elle est générée par une IA ;
  le générateur de vishing rappelle que la voix est de synthèse et que le
  débrief doit le dire.
- La page « Utilisateurs vulnérables » devient « Collaborateurs à
  accompagner », comme le recommande l'analyse d'impact. (#918)

#### Divers

- Les pages publiques affichent 79 saisons et 470 modules au lieu de 58 et
  344 ; la démo annonce le vrai nombre de saisons à débloquer. (#916)
- Dépendances de développement : groupe `development-others`. (#909)

### Fixed

- Création d'un espace depuis `/superadmin` quand l'adresse existe déjà comme
  compte Communauté : le compte est rattaché à l'espace au lieu de faire
  échouer la création. (#912)
- La note de transparence du comparatif n'annonce plus une cible passée et
  s'adapte au nombre réel d'épisodes rédigés. (#916)

### Exploitation

Quatre colonnes nullables ajoutées par `db push` au démarrage
(`User.cguVersion`, `User.cguAcceptedAt`, `Tenant.cgvVersion`,
`Tenant.cgvAcceptedAt`), compatibles avec la bascule bleu/vert. Aucune
reprise de données.

## [1.10.0] - 2026-09-24 🔁 La boucle fermée : une menace réelle déclenche la formation dans l'heure

Une fonctionnalité, sept saisons, et un Dependabot enfin débloqué. Dans le
sous-module de contenu, **42 épisodes sur 43 fichiers** ; dans le dépôt
public, la route qui manquait depuis mai.

Le catalogue passe de **65 à 72 saisons** et de **386 à 428 épisodes**.

### Added

#### 🔁 Boucle fermée

Quand un outil de détection du client (filtre de messagerie, EDR, SIEM)
signale qu'une menace **réelle** a atteint des collaborateurs, Humanix leur
pousse l'épisode correspondant dans l'heure. Le pont `connectors/mailinblack-vade`
envoyait depuis mai vers `/api/integrations/edr-trigger`, annoncé « à venir »
dans son README : le récepteur n'avait jamais été construit. Tout le reste
existait, la cartographie menace vers saison, la saison `remediation-flash`
écrite pour le « juste après », les groupes, l'envoi de mail, les webhooks.

- `POST /api/integrations/edr-trigger` : clé API `hxa_` (plan pro), 60 requêtes
  par heure et par clé, validation zod, `?dry_run=1` pour répéter sans effet.
- Idempotence sur (tenant, source, `external_id` ou empreinte SHA-256) : un
  rejeu répond 200 et ne fait rien.
- Plafond par personne : une fois la même saison par sept jours, deux
  déclenchements par sept jours.
- Le mail dit « ceci a circulé », jamais « vous avez cliqué », et ne cite
  jamais l'expéditeur, qui est usurpé. Réponses HTTP et événements ne
  contiennent aucune adresse ; un test l'affirme.
- Base d'abord, mail ensuite : un échec d'envoi ne perd pas l'assignation.
- Webhook sortant `threat.trigger.fired`. Modèles `ThreatTrigger` et
  `ThreatTriggerRecipient` additifs, sans enum, compatibles avec la bascule
  bleu/vert.
- Référence : `docs/BOUCLE-FERMEE.md`.

Effet de bord assumé : la cartographie menace vers saison est désormais
partagée, et `GET /api/v1/recommend-modules?threat=phishing` renvoie
`remediation-flash` en cinquième position.

#### 🗺️ Sept saisons dans les familles les moins fournies

Les familles étaient très inégales : 29 saisons grand public, 12 métiers,
puis 9 avancé, 8 conformité et 7 sectorielles. Sept saisons de six épisodes,
chacune close par un épisode de synthèse « le réflexe … » qui rejoue les
situations précédentes en une seule scène.

- Sectoriel : `secteur-transport-logistique` (le vol de fret se fait au
  clavier et commence au quai), `secteur-immobilier` (l'agence est un passage
  obligé, le dossier de location un kit d'usurpation prêt à l'emploi),
  `secteur-hotellerie-tourisme` (tout converge à la réception, tenue la nuit
  par une personne seule).
- Conformité : `assurance-cyber` (ce que l'assureur paiera se joue avant le
  sinistre ; aucun montant ni délai légal n'est affirmé), `continuite-activite`
  (un plan tient dans un classeur rouge et un exercice sur table),
  `cyber-resilience-act` (un produit connecté engage son fabricant pendant
  toute sa vie).
- Avancé : `journalisation-detection` (on ne répond qu'à ce qu'on peut voir).

Les 42 épisodes sont écrits avec les accents. Tags posés dès l'ajout :
**72 / 72 saisons avec famille**, public 29 · métiers 12 · conformité 11 ·
sectoriel 10 · avancé 10.

#### 🛠️ Créer un tenant depuis /superadmin, sans passer par Mollie

Depuis le retrait de l'essai gratuit, un tenant ne se créait plus que par un
paiement. Le mail de demande d'abonnement renvoyait vers un script qui
n'existe plus, et l'image de production n'embarque pas npm : ouvrir un espace
d'évaluation à un prospect revendeur demandait une manipulation en base. Un
formulaire sur `/superadmin/tenants` crée un tenant Pro ou Enterprise et son
premier ADMIN par la même porte que le webhook Mollie, avec le statut
revendeur d'emblée et le lien de connexion envoyé à l'admin. Le mail de
demande d'abonnement y renvoie, prérempli.

### Changed

- `.nvmrc` passe de 20 à 24, aligné sur la CI, le Dockerfile et `engines`.
- Dépendances : next 16.3.5, react et react-dom 19.3.0, zod 4.6.5,
  @simplewebauthn/server 14.0.2 ; vitest et @vitest/coverage-v8 5.0.1,
  vite 8.3.0, prettier 3.9.8, eslint-config-next 16.3.5, @types/node 22.20.3,
  @types/react 19.3.0.

### Fixed

#### 🔓 Dependabot bloqué depuis #888

Le correctif #888 avait déclaré vite directement (vitest 5 l'a déplacé en
dépendance de pairs) tout en gardant un `override` aligné sur la même
version. Chaque tentative de Dependabot échouait alors en `EOVERRIDE`, sans
qu'aucune alerte ne le dise. L'override est retiré (#902), le lockfile ne
bouge pas, ce qui prouvait sa redondance. Preuve du résultat : la mise à jour
de vite est arrivée le lundi suivant et a été fusionnée.

### Connu

- L'aller-retour complet de la boucle fermée n'a pas encore été rejoué sur
  la démo : il demande une clé API, donc un tenant au plan pro. Restent à
  faire, dans l'ordre : une page d'administration avec l'historique, un mode
  « confirmer avant d'envoyer » pour les MSSP, le regroupement des campagnes
  similaires, l'intégration à l'export de preuves.
- nodemailer 9.1.1 est hors de la plage de pairs de next-auth (`^7 || ^8`),
  ce que `legacy-peer-deps` masque ; l'envoi fonctionne en production.
- 223 des 432 fichiers MDX du catalogue sont écrits sans accents, dont les
  quatre saisons de la v1.9.0. Un nettoyage saison par saison est possible.
- Le validateur ne contrôle toujours pas qu'une saison a une famille, et la
  population `production` / `atelier` n'est servie par aucune saison.

---

## [1.9.0] - 2026-09-13 🗺️ Quatre saisons, et neuf qui sortaient enfin de l'ombre

Trois commits dans le depot public, quarante-quatre lignes. Et dans le
submodule de contenu, **2 974 lignes sur 25 fichiers** : cette version est
presque entierement du contenu, ce que le diff public ne montre pas.

Le catalogue passe de **61 a 65 saisons** et de **362 a 386 episodes**.

### Added

#### ⛓️ Crypto-actifs : ce qui ne se rattrape pas

Aucune des saisons existantes ne couvrait la detention de crypto-actifs.
L'angle retenu n'est pas la crypto mais **l'irreversibilite**, seule propriete
qu'aucune autre saison n'enseigne : toutes les habitudes de securite se sont
construites dans un monde ou l'erreur se repare, opposition, contestation,
retrofacturation, treize mois pour un prelevement SEPA. Ici rien.

Deux episodes portent la jonction avec l'entreprise, faute de quoi le sujet
resterait personnel : le faux recruteur web3 dont le « test technique » exploite
le fait que `npm install` execute les scripts d'installation avant toute
lecture, et la sextorsion au bitcoin en boite professionnelle, dont le levier
reel n'est pas la menace mais la honte.

#### 🏗️ Cyber-BTP & chantiers

Le secteur a une propriete qu'aucune autre saison n'exploite : **sur un
chantier, ne pas connaitre son interlocuteur est normal**. Sous-traitance en
cascade, interim, loueurs, bureaux d'etudes. L'escroc n'a pas besoin d'etre
credible, seulement banal.

S'y ajoute un calendrier public - avis de marches, panneaux de chantier - et des
situations de travaux mensuelles a gros montants. Le faux changement de RIB y
trouve des conditions qu'il ne rencontre nulle part ailleurs.

#### 🚪 Le depart d'un collaborateur

Le seul manque thematique de la cartographie, donc le seul qui s'adresse a tous
les clients plutot qu'a un secteur. Les episodes existaient disperses
(`02-offboarding`, `06-depart-entreprise-donnees`, `05-fuite-credentials`), pas
la saison.

Parti pris : dans les trois cas de l'episode de synthese, **personne n'a mal
agi**. Une saison sur la menace interne qui ne parlerait que de malveillance
raterait l'essentiel du prejudice, qui vient de departs ordinaires mal prepares

- acces oublies, comptes partages impossibles a revoquer, donnees qui n'existent
  qu'a un seul endroit.

#### 🛒 Cyber-Commerce & restauration

Terrain absent d'un catalogue jusqu'ici entierement tertiaire. La contrainte de
conception y est differente de toutes les autres saisons : **celui qui decide
est seul, en public, et presse**. Toute regle qui suppose d'analyser echoue un
samedi a 12h40, d'ou des formules applicables sans juger - « on n'accepte que ce
qu'on a demande », « on ne paie jamais pour encaisser ».

### Fixed

#### 🏷️ Neuf saisons n'apparaissaient nulle part

Neuf saisons etaient **absentes de `SAISON_TAGS`**. Pas « sans famille » : sans
aucun tag. Consequences, toutes deux silencieuses : fallback « autres » dans
l'accordeon de `/apprendre`, et invisibles au filtrage de `/admin/modules`.

Quatre d'entre elles etaient les livraisons **les plus recentes** :
`facturation-electronique`, `site-web-entreprise`,
`identites-machines-agents-ia`, `questionnaire-securite-client`. Le contenu le
plus frais etait le moins trouvable.

Rien ne le signalait, et rien ne pouvait le signaler : une saison sans tag
s'affiche normalement, elle se range juste au mauvais endroit. `validate-mdx`
verifie que chaque MDX a un episode au catalogue, pas que chaque saison a une
famille.

**65 / 65 saisons taguees.** public 29 · metiers 12 · avance 9 · conformite 8 ·
sectoriel 7

### Connu

Le validateur ne controle toujours pas la presence d'une famille : c'est ce qui
a laisse neuf saisons invisibles pendant des mois, et la classe de defaut reste
ouverte.

La population `production` / `atelier` est seedee comme groupe par defaut et
n'est servie par aucune saison. C'est le seul trou que les donnees du depot
designent elles-memes.

---

## [1.8.1] - 2026-09-12 🔍 Des dépendances qu'on croyait surveillées

Neuf commits, six fichiers hors verrous. Aucune fonctionnalité : cette version
ne corrige que des dépendances. Mais les trois défauts qu'elle ferme avaient la
même forme, et ce n'est pas celle qu'on attendait d'un lot de montées de
version : **trois contrôles qui ne regardaient pas ce qu'ils prétendaient
regarder**.

### Security

#### 🔒 Les images de base sont épinglées par digest

Un déploiement a fait apparaître cinq avertissements npm que la veille ne
connaissait pas. Aucun commit ne les explique : le tag `node:24-alpine` avait
glissé, apportant un npm dont la politique d'exécution des scripts
d'installation avait changé. Le même commit, construit à deux dates, ne se
comportait plus pareil.

Les trois `Dockerfile` épinglent désormais `tag@sha256:...`. Le tag reste écrit
à côté du digest, pour dire au lecteur ce qu'il regarde.

Surtout, le bloc `package-ecosystem: docker` de Dependabot **était inerte** :
configuré, assigné, planifié tous les mois, et incapable d'agir puisqu'un tag
mouvant n'a pas de version à monter. On croyait surveiller ces images, on ne
surveillait rien. Le digest lui redonne prise, et sa portée passe de `/` aux
trois dossiers.

Le filet, s'il devait rester muet : le scan quotidien Trivy échoue sur tout
HIGH/CRITICAL corrigeable des paquets système. Une image épinglée qui vieillit
finit donc par faire échouer la CI.

#### 🧩 `isomorphic-dompurify`, `undici`, `@simplewebauthn`

`isomorphic-dompurify` 3.23 → 4.2, `undici` 8.10.1 → 8.10.2,
`@simplewebauthn/browser` et `/server` 13 → 14. Le passage en majeure de
`dompurify` est cosmétique de l'aveu de ses auteurs : « le même code que
3.23.0 », remis sur un numéro correct après un plancher Node relevé sans
majeure.

### Fixed

#### 🧪 `vite` n'était déclaré nulle part

`vitest` 5 a retiré `vite` de ses dépendances pour n'en garder qu'un peer. Or
`.npmrc` porte `legacy-peer-deps=true`, qui n'installe pas les peers : plus
personne ne tirait `vite`, il disparaissait de l'arbre, et vitest ne le trouvait
plus au démarrage.

On dépendait de `vite` sans le dire, et ça a tenu tant qu'un paquet tiers le
déclarait à notre place. Même forme que `3c4a954`, où `undici` portait un
contrôle anti-SSRF sans être déclaré. L'override est passé de `^6.4.2` à
`^6.4.3` parce que npm refuse qu'un override diverge d'une dépendance directe.

#### 🔑 `@simplewebauthn` est resté dépareillé une journée

`browser` est monté en 14 le 11 septembre, sur la foi de notes de version
n'annonçant qu'un plancher Node relevé. Exact pour ce paquet **lu seul** : mais
`browser` et `server` forment un couple, ils échangent des charges WebAuthn.
L'arbre est resté en 14.0.0 / 13.3.3 pendant vingt-quatre heures.

L'écart n'a pas atteint la production, restée sur la v1.8.0. Il serait parti au
déploiement suivant.

Le réalignement demandait un renommage : `AuthenticatorTransportFuture` est
devenu `AuthenticatorTransport` en v14. Le suffixe datait de l'époque où le type
anticipait des transports pas encore normalisés ; ils le sont.

#### 📊 Un job, deux commandes, une nuit en rouge

`main` est resté rouge du 11 au 12 septembre. La cause : `vitest` a été monté en
5 sans son compagnon `@vitest/coverage-v8`, resté en 4.1.11 avec un
`peer vitest: 4.1.11` exact.

Ce qui l'a laissé passer mérite d'être écrit, parce que le piège est réutilisable
ailleurs : le job **`Tests unitaires (Vitest)` porte le même nom des deux côtés
mais lance deux commandes différentes**. `npm test` sur une pull request,
`npm run test:coverage` sur un push vers `main`. Une PR verte ne dit donc rien
de ce qui attend `main`.

### Changed

#### 📧 `nodemailer` est borné à ce que NextAuth supporte

Dependabot proposait la 10. En cherchant à débloquer sa CI, un problème plus
important est apparu : `next-auth` 5.0.0-beta.32 et `@auth/core` 0.41.3, les
**dernières publiées**, déclarent `peer nodemailer: ^7.0.7 || ^8.0.5`. L'arbre
est à 9.1.1, soit une majeure au-delà, et `legacy-peer-deps=true` fait taire
l'avertissement.

La 10 n'apportait qu'une rupture de types. Ses majors sont donc bloquées, avec
la condition de réouverture écrite dans `dependabot.yml` : quand NextAuth
élargira sa plage.

**Reste ouvert** : aligner l'arbre sur `^8.0.5` serait une _descente_ de version
sur le chemin d'authentification. Ça se décide, et ça se vérifie par un envoi
réel.

---

## [1.8.0] - 2026-09-10 🧾 La facturation va jusqu'au bout, et des dépendances remises au vert

La 1.7.0 avait donné au vendeur de quoi **réclamer** des coordonnées et les
transcrire. Il manquait la moitié aval : une fois ces coordonnées obtenues,
personne ne pouvait émettre la facture. Toutes les routes de facture étaient
portées par `session.user.tenantId`, ce qu'un SUPERADMIN n'a pas. Le défaut n'a
pas été trouvé en relisant du code, mais en essayant de s'en servir.

### Added

#### 🧾 Émettre et consulter une facture depuis la console superadmin

`emettreFacturePourTenant` émet à l'unité, en **re-dérivant** le montant depuis
`paiementsAFacturer` plutôt qu'en faisant confiance à ce que l'écran affichait :
entre l'affichage et le clic, un paiement a pu être remboursé. Le superadmin peut
aussi consulter le PDF et le Factur-X d'une facture qui n'est pas la sienne, et
renvoyer la notification au client.

Au passage, un mauvais classement d'audit préexistant est corrigé : l'export
d'une facture était journalisé sous le tenant de la **session**, pas sous celui
de la **facture**. La règle Grafana « débit d'export anormal » regroupe par
`tenantId` ; elle comptait donc les exports du superadmin comme ceux d'un client.

#### 🍁 Une province sur les adresses hors de France

Le premier client hors Union européenne est québécois. Deux conséquences.

La province devient un champ à part entière (`BT-54`) et se sérialise en
`<ram:CountrySubDivisionName>`, qui doit impérativement **suivre**
`<ram:CountryID>`. Placé avant, le document passe le Schematron et **échoue au
XSD** : deux contrôles qui ne disent pas la même chose, et un seul des deux le
signale.

Et la TVA. Une prestation de services B2B hors UE est **hors du champ** de la TVA
française : taux à zéro, mention « TVA non applicable - prestation hors champ,
article 259-1 du CGI », et aucun identifiant de TVA sur le document, ce que
`BR-O-02` interdit formellement.

### Fixed

- **Le formulaire de coordonnées superadmin ne reprenait pas l'existant**
  (#867). Revenir dessus pour compléter une seule information obligeait à tout
  ressaisir, et le champ `pays` retombait sur `FR` en dur : rouvrir la fiche d'un
  client québécois l'aurait rebasculé en TVA française sans que rien ne le
  signale.
- **Le test de facture est retourné à côté de sa route** (#869). Le message de
  #868 affirmait que Vitest ne découvrait pas les tests dans un dossier `[id]`.
  C'était faux : le fichier avait une erreur de chargement, et le motif de
  recherche utilisé pour le « démontrer » masquait la ligne qui le contredisait.
- **Le contrôle Prettier ne pouvait pas échouer** (#865).

### Security

- **`js-yaml` et `sharp`** (#879, #880). Le scan quotidien échouait depuis le
  9 septembre sur `GHSA-2883-xcg3-v3hh` et `GHSA-rgj7-g3m4-5g8c`. Les deux
  copies de `js-yaml` sont traitées séparément : celle imbriquée sous
  `gray-matter`, qui part dans l'image, passe en 3.15.2 par un override
  **imbriqué** ; celle de développement passe en 4.3.2. Un override global
  aurait fait redescendre la seconde vers une branche dont l'API a changé.
- **`hono` et `@vitest/mocker`** dans le connecteur MCP (#878), qui portaient
  les quatre dernières alertes ouvertes.
- **Montées de routine** (#870 à #876) : `next` 16.3.4, `nodemailer` 9.1.1,
  `zod` 4.5.4, `undici` 8.10.1, plus les dépendances de développement.

---

## [1.7.0] - 2026-08-31 🔍 Des contrôles qui vérifient enfin ce qu'ils affirment

Trois défauts ont compté dans cette version, et ils avaient la même forme : un
contrôle qui **affirmait sans vérifier**. Aucun n'a été trouvé en relisant du
code ; tous les trois en exécutant.

### Added

#### 🧾 Relancer, et saisir à la place du client

L'obligation d'émettre une facture pèse sur le **vendeur** (article 289 du CGI).
Or le mécanisme dépendait entièrement de la coopération de l'acheteur : sans
dénomination ni adresse, aucune facture ne sort. Un client qui ne répond pas
bloquait donc une obligation qui n'est pas la sienne.

Deux ajouts. `notifierCoordonneesRequises` envoie aux ADMIN du tenant le message
qui réclame ces mentions — jusque-là, le seul signal était un bandeau sur une
page qu'un client n'a aucune raison d'ouvrir. Et un formulaire SUPERADMIN permet
de **transcrire** des coordonnées obtenues autrement, avec l'origine
obligatoirement renseignée.

La colonne `saisiePar` enregistre la provenance : `NULL` quand le client a saisi
lui-même, une adresse courriel quand Humanix a transcrit. Une adresse recopiée au
téléphone n'a pas la même valeur probante qu'une saisie de l'intéressé, et
personne ne doit prendre l'une pour l'autre en relisant dans six mois.

Le bouton **n'émet pas** la facture, volontairement : un paiement encaissé a pu
être remboursé depuis, et facturer l'argent rendu exigerait aussitôt un avoir.

#### 🔀 Drainer HAProxy avant d'arrêter une couleur

Les backends sont sondés en `check inter 1s fall 2` : HAProxy met **jusqu'à deux
secondes** à constater qu'un conteneur arrêté ne répond plus, et continue d'y
router des requêtes pendant ce temps. `option redispatch` en rejoue la plupart,
mais pas celles déjà transmises. C'est le 502 mesuré le 2026-08-19 — et les
livraisons « sans coupure » précédentes étaient des tirages favorables, pas une
garantie.

Le drain inverse l'ordre : on prévient HAProxy **avant** d'arrêter, et on
n'arrête qu'une fois le compteur de sessions à zéro.

#### 🔍 Savoir quelle révision tourne

Aucun label de revision sur l'image, aucun journal de déploiement, et rien ne
lisait `package.json` au runtime. Répondre à « qu'est-ce qui tourne en
production ? » supposait d'ouvrir une session SSH et de lire le HEAD du clone,
c'est-à-dire de disposer déjà de l'accès que la question cherche à économiser.

`deploy.sh` estampille désormais `HUMANIX_REVISION`, et
`/superadmin/system-health` l'affiche. Une valeur mal formée vaut **absence** :
afficher « inconnue » est honnête, un fragment tronqué donnerait une fausse
assurance à qui compare deux instances.

### Fixed

#### 🎭 Le drain se croyait prêt

`haproxy_pilotable` vérifiait qu'un fichier et un binaire **existent**. Les deux
étaient vrais en production, et le drain ne fonctionnait pourtant pas : `nc -U`
refuse ce socket avec `Permission denied` **y compris en root**, là où Python s'y
connecte sans élévation. Un refus que root ne lève pas n'est pas une question de
droits.

La garde aurait donc annoncé « pilotable », envoyé des commandes échouant en
silence, attendu vingt secondes un compteur illisible, puis arrêté le conteneur
sans avoir rien drainé — produisant exactement le 502 qu'elle devait supprimer.
Elle envoie maintenant une vraie requête et exige la réponse attendue.

#### 🏷️ La bannière annonçait `/demo` en production

La ligne était littérale, quelle que soit la valeur de `DEMO_MODE`. C'est la
première chose qu'on lit dans les journaux d'un conteneur, et un journal de
production qui se présente comme la démo trompe celui qui le lit sous pression.

#### 🔇 Le bouton de relance ne disait pas ce qu'il avait fait

Un bandeau transitoire, et rien d'autre. Une fois disparu, plus rien n'indiquait
si une relance était partie, ni quand, ni à combien de destinataires — on ne
pouvait donc pas distinguer « je viens de l'envoyer » de « elle est partie
hier ». La section affiche désormais l'état en permanence, et les **tentatives
échouées ne comptent pas** : une trace d'audit existe, mais le client n'a rien
reçu.

#### 📄 Le README annonçait une distribution qui n'existait pas

Trois affirmations fausses pour un lecteur extérieur, sur un dépôt public : le
`docker pull` GHCR (paquet privé), le miroir Docker Hub (inexistant, et désactivé
par le workflow lui-même faute de secrets), et un « multi-arch » réduit à
`linux/amd64` depuis le retrait d'arm64.

### 🧪 Tests

**82 tests sur les quatre routes de paiement** qui n'en avaient aucune : `cancel`,
`portal`, `checkout` et `checkout/start`. Le TODO « tests d'intégration
post-launch » datait d'avant qu'il y ait de l'argent réel dessus.

Et **le rendu PDF, que personne n'exécutait**. Quinze routes produisent des PDF —
factures, attestations, rapports NIS2, certificats — et aucun test n'en rendait
un seul. La montée `@react-pdf/renderer` 4.6.1 → 4.9.0 est passée verte sur onze
contrôles sans qu'un octet de PDF soit produit. Le témoin justifie l'assertion de
taille : un `<Document>` vide produit un PDF **parfaitement valide de 1171
octets**, qui passerait un contrôle d'en-tête sans rien contenir.

### 📦 Dépendances

`next` 16.3.3 · `@react-pdf/renderer` 4.9.0 · `isomorphic-dompurify` 3.23.0 ·
`papaparse` 5.7.0 · `nodemailer` 9.0.6 · `@simplewebauthn/server` 13.3.3 ·
`eslint-config-next` 16.3.3

### ⚠️ Connu

Le job **« Prettier check » de la CI ne peut pas échouer** : il porte
`continue-on-error: true`. 442 fichiers ne respectent pas le format pendant que
le voyant reste vert. C'est le motif de cette version, et il reste ouvert.

---

## [1.6.0] - 2026-08-25 🧾 Humanix émet ses factures, et deux saisons redeviennent utilisables

Cette version tient en une phrase : la plateforme **encaissait sans facturer**, et
deux parcours livrés la semaine précédente ne pouvaient pas être terminés. Les deux
défauts ont été trouvés en exécutant, jamais en relisant.

### Added

#### 🧾 Facturation, de bout en bout

La plateforme n'émettait **aucune facture**. La console portait un bouton
« Portail Mollie, télécharger tes factures » qui promettait l'inexistant : Mollie
n'expose pas de portail client, la route n'accepte que `POST`, et le bouton était un
lien. Il répondait **405**, vérifié en production avant d'écrire une ligne de code.

Deux règles gouvernent le modèle :

- Une facture est **immuable**. Vendeur, acheteur, lignes et montants sont figés à
  l'émission ; corriger, c'est émettre un avoir.
- La numérotation est **continue**, d'où une ligne de table verrouillée dans la
  transaction plutôt qu'une `SEQUENCE` Postgres. Une séquence n'est pas
  transactionnelle : chaque rollback laisserait un trou définitif dans la
  numérotation. Un témoin le démontre dans
  `scripts/verifier-numerotation-factures.ts`.

S'y ajoutent la vérification VIES des numéros de TVA intracommunautaire, la collecte
des coordonnées au checkout, la notification **par lien et jamais en pièce jointe**,
et un export ZIP pour la comptabilité.

#### 📐 Factur-X, profil EN 16931

Le XML _Cross Industry Invoice_ est généré pour chaque facture. Les profils MINIMUM
et BASIC ne passent pas les contrôles français, d'où le choix d'EN 16931.

La validation contre le XSD **et** le Schematron de la FNFE-MPE a trouvé trois
défauts invisibles à la relecture : **BR-O-05**, **BR-O-02**, **BR-27**.

Le premier passage annonçait « 0 échec » y compris sur des documents volontairement
faux. Le Schematron officiel est écrit en **XSLT 2.0**, `xsltproc` n'implémente que
la 1.0 : il échouait à compiler et rendait un fichier vide, que le harnais lisait
comme un succès. Corrigé avec Saxon, 436 règles réellement déclenchées.

#### 🎬 Trois saisons

**Questionnaire sécurité client**, **Le site web de l'entreprise** et **La facture
électronique obligatoire**. Cette dernière repose sur le décret du 27 juillet 2026,
vérifié à la source : les « PDP » s'appellent désormais **plateformes agréées**, et
le portail public n'est plus un canal d'échange gratuit.

### Changed

#### 💶 Le prix affiché est le prix prélevé

Les CGV et `/tarifs` annonçaient des montants _hors taxes_ pendant que le code
prélevait exactement ce montant sans y ajouter de TVA. La contradiction est tranchée
dans le sens qui ne change rien pour le client : les prix sont **TTC**.

#### 🛡️ L'Espace DPO scindé en deux

Il mélangeait ce que Humanix conserve des utilisateurs et la mise en conformité de
l'entreprise cliente. Un **nom de rôle**, sous lequel deux sujets sans rapport
s'étaient installés. Ils vivent désormais séparément, et chaque page dit ce qu'elle
**n'est pas**.

#### 🚀 Bascule bleu/vert

Schéma et seeds sortent du démarrage du conteneur et s'appliquent sur l'ancienne
version encore en ligne. **Trois livraisons sur quatre mesurées sans aucune
coupure** ; la quatrième a produit un 502 d'une seconde. Cause identifiée : HAProxy
n'a pas de socket d'administration, on ne peut donc pas drainer l'ancienne couleur
avant de l'arrêter. Les livraisons antérieures sans coupure étaient des tirages
favorables, pas une garantie.

### Fixed

#### 🎧 Trente-six épisodes ne pouvaient pas être terminés

Un utilisateur a signalé que deux parcours « ne marchaient pas ». Leurs épisodes
avaient bien un fichier MDX, mais **aucun n'avait de débrief ni de quiz** : le
lecteur affichait « Question 1 / 0 » puis lisait `quiz[0]`, inexistant.

L'audit a trouvé **36 épisodes** concernés, dont **19 sur la démo publique**. Tous
corrigés. La validation MDX vérifie désormais **le contenu** du frontmatter et non la
seule présence du fichier, **dans les deux racines de contenu** — la seconde n'était
pas regardée, ce qui explique précisément pourquoi la démo est passée à travers.

#### 🔁 Le bouton de ré-import appelait un binaire absent de l'image

`tsx` avait disparu de l'image d'exécution avec le `npm prune --omit=dev`. Le bouton
était donc cassé depuis cette migration, alors que le commentaire du code affirmait
le contraire. La commande retombe désormais sur le script compilé.

### Security

#### 📦 `deepmerge-ts` en 8.0.1 par override

Toutes les versions de Prisma épinglent 7.1.5 exactement : **aucun correctif amont
n'existe**. Le saut majeur a été éprouvé sur toute la chaîne que le conteneur
emprunte au démarrage. Cela ferme le point « Connu » de la 1.5.0.

#### 🧹 Les 23 acceptations Trivy supprimées, non prolongées

Les paquets qu'elles couvraient ne sont plus livrés en production. Démontré par un
scan sans aucune exception, puis confirmé sur l'image publiée :
`Total: 0 (MEDIUM: 0, HIGH: 0, CRITICAL: 0)`.

### Dépendances

`@react-pdf/renderer` 4.6.1 · `papaparse` 5.6.0 · `deepmerge-ts` 8.0.1 (override) ·
`vitest` 4.1.11 · `@vitest/coverage-v8` 4.1.11

---

## [1.5.0] - 2026-08-17 🔍 Détection, conformité, et une CI qui teste enfin la production

Cette version corrige surtout des **contrôles qui rassuraient sans rien garantir**.
C'est le fil qui relie presque tout ce qui suit.

### Added

#### 🔍 Détection, le maillon qui manquait

Les événements d'audit n'atteignaient **jamais** Loki : un `AuditLog` part en base
PostgreSQL, Vector ne collecte que la sortie standard des conteneurs. Les deux ne se
rencontrent nulle part, donc aucune règle d'alerte n'aurait pu les voir, quelle que
soit son écriture.

- `lib/audit.ts` émet désormais sur stdout une liste courte d'actions surveillables.
  **Ni courriel, ni adresse IP** : ces lignes partent chez un tiers, hors de la
  rétention paramétrée par le Client.
- `instrumentation.ts` ajoute un battement de cœur, sans lequel une règle « homme
  mort » ne peut pas distinguer _rien d'anormal_ de _la collecte est morte_.
- `docs/ALERTES-GRAFANA.md` documente sept règles, leurs seuils, et les réglages qui
  les rendent réellement opérantes.

### Changed

#### ⚖️ Deux catégories de prestataires, et non une

La politique de confidentialité rangeait Mollie, Qonto, Dougs et Hiscox parmi les
_sous-traitants_, promettant au lecteur un **droit d'opposition sur des traitements
qui ne le concernent pas**. Reclassés en deux listes distinctes, alignées sur le DPA.

Également : rapport mensuel au comité de direction (par lien, jamais en pièce
jointe), analyse d'appui sur la notation des collaborateurs, procédure de violation
de données et registre associé.

### Fixed

#### ⚙️ Les PR documentaires étaient impossibles à fusionner

Le `paths-ignore` ajouté pour épargner quinze minutes empêchait le workflow de
démarrer sur une PR purement documentaire. Les dix contrôles exigés par le ruleset
n'étaient donc jamais rapportés, et GitHub attendait indéfiniment. La PR restait
bloquée **sans qu'aucun voyant ne soit rouge**.

### Security

#### 🔐 L'épinglage d'IP sortante était rompu

La protection anti-SSRF par re-résolution DNS dépendait d'`undici` sans le déclarer,
et passait son `Agent` au `fetch` **global** de Node : deux moitiés issues de paquets
différents, qui ont cessé d'être compatibles à undici 8. Corrigé, et `undici` est
désormais une dépendance explicite.

#### 🧪 La CI ne testait pas le binaire publié

Elle validait sur **Node 20** pendant que le Dockerfile livrait **Node 25**. Tout est
aligné sur **Node 24**, seule version satisfaisant l'ensemble des dépendances :
`jsdom` exclut la 25, et 24 est une ligne LTS.

#### 🔎 Le dépôt porte deux `package-lock.json`

La CI n'en auditait qu'un. Le second est resté sur une version vulnérable de
`nanoid` pendant que la CI affichait « 0 vulnérabilité ».

### Dépendances

`next` 16.3.1 · `undici` 8.10.0 · `isomorphic-dompurify` 3.22.0 · `nanoid` 3.3.18 ·
`@react-pdf/renderer` 4.6.0 · `nodemailer` 9.0.5

---

## [1.4.0] - 2026-08-13 🔒 Sauvegardes immuables, archivage légal, production sans démon root

Journée entière consacrée à ce qui ne se voit pas tant qu'on n'en a pas besoin :
les sauvegardes, les journaux d'audit, et le socle d'exécution. Trois défauts
majeurs n'ont été trouvés qu'en éprouvant réellement les chemins, jamais en les
relisant.

### Added

#### 💾 Sauvegardes en Object Storage, immuables

`BACKUP_TARGET=s3` dépose les dumps chiffrés dans un bucket Scaleway avec un
verrou **Object Lock COMPLIANCE de 30 jours**. Pendant cette durée, la
suppression est refusée par le stockage lui-même : ni la machine compromise, ni
la clé de dépôt, ni le compte propriétaire ne peuvent l'abréger.

C'est la seule propriété qui distingue une sauvegarde d'une copie, et celle que
le FTP en clair précédent n'offrait pas — un attaquant qui obtenait les
identifiants effaçait les sauvegardes avant de chiffrer la production.

Le verrou a été **éprouvé** : une tentative d'écourter la rétention renvoie
`Access Denied because object protected by object lock`.

#### 🗄️ Archivage des journaux d'audit

`scripts/archive-audit-logs.sh` exporte les mois complets au-delà de 370 jours
en JSONL, les compresse, les chiffre par `age` vers une clé publique, et les
dépose sous verrou **366 jours** — un an plus un jour de rotation, la LCEN
imposant un an pour les journaux de connexion.

La marge de 30 jours avant la purge à 400 jours fait qu'un échec d'archivage
produit un mois d'alertes avant la moindre perte.

#### 🔭 Observabilité des conteneurs Podman

Vector porte une seconde source `docker_logs` sur le socket Podman, sans quoi
les conteneurs rootless sont invisibles.

### Changed

#### 🐳 Production sous Podman rootless

Plus de démon root : les conteneurs sont des processus enfants d'un utilisateur
ordinaire. Pour une entreprise qui vend de la cybersécurité, l'appartenance au
groupe `docker` — équivalent à root, sans mot de passe ni trace `sudo` — était
le point le plus difficile à défendre devant un auditeur.

Éprouvé par un **vrai redémarrage machine** : app, postgres et vector remontés
seuls et sains en 38 secondes.

#### ⏰ Les horaires de cron sont en heure locale, et le disent

`CRON_TZ=UTC` n'existe pas dans la Vixie cron de Debian — c'est une
fonctionnalité de _cronie_. La ligne n'avait aucun effet, et la documentation
affirmait le contraire depuis toujours.

### Fixed

#### 🚨 `restore-db.sh` était cassé pour le seul cas qui compte

Erreur d'arithmétique dès que le répertoire local était vide. Ce cas n'arrive
jamais en production, où `/var/backups/humanix` contient toujours des fichiers.
Il arrive **systématiquement quand on restaure sur une machine propre** —
c'est-à-dire quand la production a disparu.

Trouvé en jouant le premier drill réel. Aucune relecture ne l'aurait attrapé.

#### 📊 L'observatoire des fuites perdait les plus grosses

`DataBreach.recordsExposed` était un `Int`, plafonné à 2 147 483 647, alors que
le parseur est conçu pour extraire des milliards. Une fuite à 3 milliards de
comptes produisait un avertissement en console et **disparaissait** — les seules
fuites qui font la une. La plus grosse enregistrée compte 730 millions
d'enregistrements.

#### 🖼️ Image d'exécution allégée

`esbuild` et son binaire Go retirés du runtime : **38 vulnérabilités → 8**, puis
0 après retrait des dépendances embarquées de npm.

---

## [1.3.0] - 2026-08-12 🕵️ Exposition numérique, hub conformité, durcissements

Cycle post-v1.2.0 : exposition numérique & OSINT souverains, hub conformité
multi-référentiels, certificat au nom réel, et une série de durcissements
sécurité + fixes de catalogue prod. Déjà déployé en production depuis `main`.

### Added

#### 🕵️ Exposition numérique & OSINT (zéro stockage)

Brique « Suis-je exposé ? » pour outiller la personne sans jamais conserver de
donnée personnelle (anti-doxxing par conception).

- **Outil public `/exposition`** : 3 auto-diagnostics - mot de passe (k-anonymity
  Pwned Passwords, le mot de passe ne quitte jamais le navigateur en clair),
  email et téléphone - + **score d'exposition** affiché RGAA. APIs éphémères,
  **aucune PII conservée**, aucun compte requis.
- **Parcours auto-OSINT guidé en 4 phases** : checklist pour rechercher ses
  propres traces (moteurs, réseaux, data brokers/Pappers, métadonnées photo),
  **limiter la casse**, **demander la suppression** et protéger son image.
- **Plan de remédiation** personnalisé + déclenchement de micro-modules + opt-in
  compte (tout optionnel).
- **Saison `osint-particuliers`** (6 épisodes MDX) : empreinte numérique,
  LinkedIn, métadonnées photo, réseaux & famille, data brokers, défense OSINT.
- **Stats communautaires anonymisées** (agrégats, 0 PII individuelle).
- **Veille d'exposition B2B `/admin/exposition`** (Enterprise) : surveillance de
  l'exposition des collaborateurs sur le domaine du tenant - **gardée OFF par
  défaut** (triple garde), activation conditionnée à un DPA + AIPD + notice
  salariés, propriété du domaine prouvée par match sur un email vérifié du
  tenant. Reporting de posture (NIS2 art. 21 / RGPD art. 32) + exports SIEM
  (JSON + CEF), **sans** notification CNIL art. 33 (par design).
  Docs : [`docs/exposition-numerique/`](./docs/exposition-numerique/) (roadmap,
  AIPD, notice salariés, runbook d'activation).

#### 📊 Hub conformité multi-référentiels `/admin/conformite`

- Couverture calculée **par tenant** sur **7 référentiels** : ISO 27001:2022,
  NIS2, RGPD, ANSSI Guide d'hygiène, NIST CSF v2.0, Loi Sapin II Art. 17, SOC 2.
- Repose sur le mapping technique versionné [`lib/mapping-grc.ts`](./lib/mapping-grc.ts)
  (jamais de surcote d'un contrôle) ; preuves exportables vers CISO Assistant.

#### 🛡️ Certificat au nom réel (optionnel)

- Nouveaux champs **optionnels** `User.firstName` / `User.lastName` ; `/profil/infos`
  passe à 3 champs (pseudo, prénom, nom).
- Le certificat PDF utilise « Prénom Nom » **uniquement si les deux sont
  renseignés**, sinon il retombe sur le pseudo (comportement historique
  préservé). Helper `certificateName()` + tests.

#### 🧭 SUPERADMIN - bypass opérateur

- `planHasFeature(plan, feature, role?)` : le rôle SUPERADMIN (opérateur
  plateforme) outrepasse les gates de plan, sans changer le comportement des
  rôles tenant. 21 sites de gating balayés.

### Changed

- **`/apprendre`** : remplacement du carrousel par un **accordéon par catégorie**
  (repliable), suppression du code mort `SaisonsCarousel`.
- **Modules** : la position de la bonne réponse aux quiz est **randomisée**
  (anti « clic sans lire »).

### Fixed

- **Catalogue prod** : seed du catalogue au déploiement (modules en 404 + badges
  manquants car le catalogue n'était jamais seedé en prod) ; seed des templates
  de phishing platform-wide (`tenantId` null).
- **500 SSR** sur les épisodes sans champ `debrief` (TTSButton appelait
  `cleanForTTS(undefined)`).
- **CI Docker Publish** : build `amd64` uniquement (QEMU arm64 cassait
  `prisma generate`).

### Security

- **SSRF** : épinglage de l'IP résolue pour les fetch sortants vers des URL
  tenant/admin (anti DNS-rebinding, ferme le TOCTOU résiduel) - cf.
  `lib/net/pinned-agent`.
- **Sanitisation HTML serveur** des templates de phishing (DOMPurify,
  `lib/sanitize-html.ts`).
- **Crons** : scoping au tenant appelant (plus de traitement cross-tenant).
- Durcissements mineurs (bornes de validation, escalade de privilège).

---

## [1.2.0] - 2026-05-22 🧠 Sprint AI Literacy + Backup self-host + License pubkey prod

Cycle de release post-launch v1.0.0 / v1.1.0. Trois chantiers majeurs + une série de fixes opérationnels.

### Added

#### 🧠 Sprint "AI Literacy" - première position FR sur la maîtrise de l'IA

Suite au feedback Digital 113 Members Day : forte demande des entreprises FR pour comprendre l'IA générative sans alarmisme. Positionnement : _"L'IA ne te remplacera pas. Quelqu'un qui sait l'utiliser, oui."_

- **Landing publique `/maitrise-ia`** : hero soft + 3 études citées (MIT Media Lab _"Your Brain on ChatGPT"_ 2025, Stanford HAI 2025, AI Act EU 2026) + preview 12 épisodes + section dirigeants + section Cyber-Famille. SEO complet (canonical, OG).
- **3 articles Cyber-Famille** (CC BY-SA dans `library-seed-demo.ts`) :
  - 👵 _"Mamie, ChatGPT n'est pas Google"_ - règle santé/argent/papiers
  - 🎓 _"Quand ton ado utilise ChatGPT pour ses devoirs"_ - méthode 3 niveaux d'usage
  - 🎭 _"Mon proche est tombé pour un deepfake"_ - règle "raccrocher + rappeler"
- **Module admin `/admin/maturite-ia`** : questionnaire 8 axes (charte IA, formation, shadow AI, données sensibles, supervision humaine, deepfake, AI Act, audit) → score 0-100 + benchmark sectoriel (médiane PME FR = 42/100) + plan d'action priorisé live + export JSON. Persistance localStorage en V1.
- **Saison "Maîtrise de l'IA générative"** - 12 épisodes au catalogue, 3 MDX rédigés en MVP (E01 hallucinations, E03 atrophie MIT 2025, E04 mes données partent où). Sources MIT/Stanford/ANSSI/AI Act.

#### 💾 Backup/restore self-host avec chiffrement client-side

Postgres tourne en self-host (container Docker non-exposé) sans snapshots managed. La doc `docs/BACKUPS.md` décrivait la cible mais aucun script. Implémentation complète :

- **`scripts/backup-db.sh`** : pg_dump (mode `docker exec` ou host) → chiffrement `age` asymétrique (Curve25519 + ChaCha20-Poly1305) → upload FTP/FTPS via lftp → rotation 30j distant / 7j local. Options `--dry-run`, `--local-only`. Variables `BACKUP_FTP_TLS` (default yes) pour activer/désactiver TLS selon le serveur (FTP-only chez Scaleway Backup Space).
- **`scripts/restore-db.sh`** : interactif, sélection backup local ou distant, déchiffrement avec clé privée, confirmation explicite _"OUI JE CONFIRME"_ avant pg_restore destructif, parallélisme x4.
- **Doc opérationnelle complète** dans `docs/BACKUPS.md` § 10 : génération clé age, setup `/etc/humanix/backup.env`, cron host, procédure restore d'urgence.

#### 🔑 Clé publique licence Ed25519 de prod

- Remplacement du placeholder `REPLACE_BEFORE_PROD_...` dans `lib/license/public-key.ts` par la vraie clé Ed25519 X.509 (validée par `node:crypto`).
- Clé privée stockée hors-bande par Humanix (1Password + papier coffre + USB chiffrée).
- Procédure de rotation documentée pour cas de compromission.

#### 🛡️ Signup avec gating rôle pro (anti-pollution tenants)

- Nouveau radio "Je m'inscris en tant que" sur `/signup?plan=starter` avec 6 options (DSI/RSSI, dirigeant, DRH/DAF, autre cadre, employé, particulier).
- Si l'utilisateur se déclare employé ou particulier → redirect serveur vers `/inscription?via=signup-role` avec bandeau emerald explicatif. Tenant Communauté en LEARNER, pas de tenant fantôme créé.
- Trace `declaredRole` dans `AuditLog.metadata.TENANT_CREATED` pour analytics post-launch.

#### 🎯 Upgrade flow Starter → Pro depuis `/tarifs`

- `/tarifs` détecte la session + plan actuel, passe à PricingCarousel.
- Card du plan actuel → badge `✓ Votre plan actuel` (non-cliquable). Card Pro pour user connecté → "Passer au Pro" qui route vers `/admin/billing#upgrade-title` (qui contient `PlanUpgradeOptions` + API auth-gated `/api/payments/checkout` → checkout Mollie lié au tenant existant, pas de 2e tenant créé).
- `PlanUpgradeOptions` : configurateur Pro (input sièges 16-250, radio billing mensuel/annuel −10 %, calcul total HT live).

#### 📝 Form devis bridge (`/demande-abonnement`)

- 3 nouveaux champs requis : sièges, durée (6/12/24/36 mois), billing (mensuel/annuel).
- Pré-fill via query params + copy adaptive si `?via=payment-pending`.
- Estimation Pro live dans l'email founder (seats × 3 € × durée × 0.9 si annuel).
- Switch UX via `NEXT_PUBLIC_MOLLIE_AVAILABLE=false` : CTA Pro reroute du checkout vers le form devis (fallback si paiement self-service indisponible).

### Changed

- **Hero homepage Option B** : _"Pas un cours d'expert..."_ → _"Reconnaître les arnaques numériques avant de cliquer : phishing, faux SMS, QR codes piégés, faux profils. Un mini-épisode par semaine, en français, pour ton équipe et ta famille. Sans jargon, sans peur, sans expert."_
- **`SIGNUP_ALLOW_SELF_SERVICE`** documenté dans `.env.example` (sortait de la whitelist secrète).
- **Mollie clarifié comme entreprise UE** (Amsterdam, régulé DNB, PSD2) dans CGV, confidentialité, DPO, page DAF, admin billing, form souscrire, COMPLIANCE.md, README. La sed-migration Payplug→Mollie avait laissé "Mollie SA (France 🇫🇷)" - corrigé en "Mollie B.V. (UE 🇪🇺, Amsterdam)".

### Fixed

- **Hex chat 400 "Missing model parameter"** en prod : `process.env.MISTRAL_MODEL ?? fallback` ne fallback pas sur string vide. Remplacé par `|| .trim()` aux 3 occurrences (Mistral provider, Ollama provider, audit-flash narrative).
- **Bordures noires partout (régression Tailwind v4)** : Tailwind v4 a changé `border-color` default de `gray-200` vers `currentColor`. Restauration du comportement v3 via règle CSS one-liner dans `@layer base` qui pointe sur `var(--color-border)`.
- **PopupCoordinator boucle infinie** (hotfix tardif v1.0.1) : déjà documenté mais inclus dans le bilan.
- **3 vulnérabilités Dependabot** corrigées : Vite Path Traversal (`@vitest/coverage-v8`), esbuild dev server (`connectors/mcp-server`), isomorphic-dompurify patch.
- **Test flaky `lib/license/license.test.ts`** : corruption du dernier char base64url ignorait 4 bits → flippe maintenant un char au milieu (déterministe).

### Security

- 0 vulnérabilité Dependabot ouverte au moment du release.
- License privkey stockée hors-bande (3 supports géographiquement séparés).
- Backup BDD chiffré client-side avant transit (age) - credentials FTP peuvent fuiter sans compromettre les données.

### Documentation

- `docs/BACKUPS.md` § 10 : 150 LoC de procédure opérationnelle complète (setup, cron, restore d'urgence).
- `docs/CRON.md` : référence des 10 jobs cron (9 endpoints `/api/cron/*` via Ofelia + 1 backup host).
- README.md : positionnement "Stack souveraine UE" clarifié (Scaleway/Mistral FR 🇫🇷 + Mollie UE 🇪🇺).

---

## [1.1.0] - 2026-05-20 💳 Migration provider de paiement Payplug → Mollie

### Changed

- **Provider de paiement migré de Payplug vers Mollie**. Payplug a refusé notre demande de validation KYC, ce qui rendait le checkout self-service inopérant à 24h du launch. Migration complète vers [Mollie](https://www.mollie.com) (Pays-Bas, régulé DNB, agréé établissement de paiement UE).

#### Côté code

- Nouveau module `lib/mollie.ts` qui remplace `lib/payplug.ts` (548 LoC). Utilise le SDK officiel `@mollie/api-client` (MIT).
- 5 endpoints API refactorés : `/api/payments/{checkout,checkout/start,webhook,portal,cancel}`.
- **Modèle webhook différent** (Mollie = pull-based vs Payplug = push HMAC) : la sécurité repose sur le fait que retrieve d'une ressource requiert la clé API secrète (un attaquant qui spam le webhook ne peut rien lire).
- **Flow recurring différent** : Mollie impose un "First Payment" (sequenceType=first) qui pose un MANDATE, puis on crée la Subscription après webhook payment.paid. Charges suivantes automatiques.
- Webhook unique `/api/payments/webhook` qui dispatch sur les prefixes d'ID (`tr_*` = payment, `sub_*` = subscription).
- DB schema **inchangé** (déjà provider-agnostique : `paymentProvider`, `paymentCustomerId`, `paymentSubscriptionId`). On passe simplement `"mollie"` au lieu de `"payplug"`.

#### Côté env vars

- ❌ Retirés : `PAYPLUG_SECRET_KEY`, `PAYPLUG_WEBHOOK_SECRET`, `PAYPLUG_PLAN_STARTER`, `PAYPLUG_PLAN_PRO`, `NEXT_PUBLIC_PAYPLUG_AVAILABLE`
- ✅ Ajoutés : `MOLLIE_API_KEY` (test_* ou live_*), `NEXT_PUBLIC_MOLLIE_AVAILABLE`
- Note : Mollie n'utilise pas de "plan IDs" - on calcule le montant à la volée depuis seats × prix × billing cycle (cf. `mollieAmountForPlan()`).

#### Méthodes de paiement activables côté Mollie dashboard

- CB / Visa / Mastercard
- SEPA Direct Debit (recommandé Pro/Enterprise pour stabilité recurring)
- PayPal
- Apple Pay / Google Pay

#### CSP

- `proxy.ts` : `connect-src` mis à jour pour autoriser `api.mollie.com` à la place de `api.payplug.com` + `secure.payplug.com`.

#### Compatibilité

- Le form devis (`/demande-abonnement`) introduit en v1.0.1 reste disponible comme fallback si Mollie est temporairement indisponible (flag `NEXT_PUBLIC_MOLLIE_AVAILABLE=false`).

---

## [1.0.1] - 2026-05-17 🔧 Hotfix popup coordinator

### Fixed

- **HOTFIX critique** `PopupCoordinator` : boucle infinie de re-renders qui freezait le main thread du navigateur (clics non-cliquables, navigation impossible, sans erreur console).
  - Cause : objet `value` du Provider non mémoïsé → `ctx` change à chaque render → cascade de `useEffect` cleanup/register → setState → re-render Provider → loop.
  - Fix : `useMemo` pour la value + pattern subscription explicite + split du hook `usePopupSlot` en 3 effects indépendants (subscribe / setSlot / removeSlot).
  - Cooldown 1.5s déclenché uniquement sur transitions réelles `ready` true→false (plus à chaque update).

Aucun changement fonctionnel attendu pour l'utilisateur final - la mécanique interne du coordinateur a été refondue, l'UX (sequencing, cooldown, suppression sur landing) reste identique à v1.0.0.

Commit : `f019f74` (PR [#562](https://github.com/Humanix-Cybersecurity/Humanix-Academie/pull/562))

---

## [1.0.0] - 2026-05-21 🚀 LAUNCH OSS PUBLIC

> Première version publique sous licence AGPLv3. Tous les chantiers
> stratégiques sont en place : sécurité Zero-Trust, Pack NIS2 v2, Mode
> Enquêteur, librairie SEO publique.

### 🏆 Validation externe - Triple A+ (17 mai 2026)

Trois audits publics indépendants ont validé la posture sécurité avant le launch :

| Scanner                     | Résultat | Détails                                                                                              |
| --------------------------- | -------- | ---------------------------------------------------------------------------------------------------- |
| **Mozilla Observatory**     | **A+**   | 110/100 · 10/10 tests passés                                                                         |
| **Security Headers** (Snyk) | **A+**   | 6/6 en-têtes HTTP présents (CSP, HSTS, X-Frame, X-Content-Type, Referrer-Policy, Permissions-Policy) |
| **Qualys SSL Labs**         | **A+**   | TLS 1.3 · Post-Quantum Cryptography (PQC) key exchange · HSTS long duration                          |

Tous les rapports sont **rejouables en temps réel** depuis [`/securite/audits-externes`](https://humanix-cybersecurity.fr/securite/audits-externes) - aucune note auto-déclarée.

### Sécurité - Zero-Trust / Least Privilege (Sprint 1-4)

- **RBAC central** (`requireRole()`) sur 30+ routes API admin, plus de patterns dupliqués
- **Filtre PII server-side** dans Hex Chat (anti exfiltration via prompt injection)
- **Client Prisma read-only** dédié aux 5 modules analytiques (forecasts, heatmap, risk-score, at-risk-users, risk-trend) → defense en profondeur SQL
- **CSP nonce per-request** ([Strict CSP](https://csp.withgoogle.com/docs/strict-csp.html) Google) - suppression effective de `unsafe-inline` pour les navigateurs CSP3-aware
- **Page publique `/securite/audits-externes`** - Mozilla Observatory, Security Headers, SSL Labs en lecture directe (transparence radicale)
- **WebAuthn passkey-first UX** sur `/connexion` (préférence mémorisée + badge "Recommandé")
- **Interface `lib/secrets`** - couche d'abstraction pour intégration Vault / Scaleway Secret Manager (préparation, sans migration forcée)
- **Image Docker Postgres custom** `humanix-postgres:secured` qui provisionne automatiquement le rôle SELECT-only au premier boot

→ Détails sécurité disponibles sur demande (audit RSSI / due diligence).

### Pack NIS2 v2 - différenciateur GRC

- **Diagnostic public 30 questions** `/diagnostic-nis2` (gratuit, sans inscription, RGPD-friendly, mappé sur les 11 articles NIS2)
- **Score per-article temps réel** pour tenants, basé sur la complétion des saisons mappées (visible dans `/admin/conformite-nis2`)
- **PDF rapport annuel autorité compétente** (CSIRT / ANSSI) - 3 pages : état des lieux + incidents + sensibilisation + plan + engagement direction
- Mapping `connectors/ciso-assistant-frameworks/mapping-humanix-awareness-to-nis2-directive.yaml` couvrant 11 articles × 12 saisons

→ Cf. [`docs/PACK_NIS2_V2.md`](./docs/PACK_NIS2_V2.md)

### Mode Enquêteur Sprint 3 - apprentissage par découverte

- **30 enquêtes** (3 OSS + 27 commercial) sur 9 types : Email, SMS, LinkedIn, Facebook, X, Instagram, photos bureau / piggyback / poubelle, Wi-Fi public
- **5 rangs Détective** (Aspirant → Cyber Sherlock → Maître Détective) avec seuils 60% / 75% / 90% / 100%
- **Leaderboard 30j** par tenant
- **Trophées partageables LinkedIn / X / clipboard** - chaque rang débloque une page publique `/badges/detective/<rank>` avec OG image dynamique
- **Premier mover marché** : aucun concurrent ne propose ce format

### Librairie - vitrine SEO publique

- **30 articles** cyber-RH accessibles **sans authentification** (canal d'acquisition organique)
- **Métadonnées SEO complètes** : `generateMetadata` par article, JSON-LD `schema.org/Article`, sitemap dynamique top 500 par viewCount
- **Robots.txt** ouvert sur `/librairie` (auparavant en disallow)
- **DEMO_MODE** ne masque plus la librairie : démo = prod sur ce point

### Quishing PDF refactor

- **1 page A4** unique au lieu de N pages (l'affiche se duplique à la photocopieuse, pas dans le PDF)
- **Logo entreprise optionnel** uploadable (PNG/JPEG, max 2 MB, validation magic bytes, **non persisté**)
- Token campagne `qhc_<id>` distinct du trackToken per-recipient

### Refonte cosy `/profil`

- **Filtres saison** au-dessus du journal de bord (pattern identique `/librairie`)
- **Aperçu badges** : 5 derniers débloqués + lien vers `/profil/badges`
- **Suppression de la duplication** des modules (3 vues identiques avant, 1 seule maintenant)
- 590 → 483 lignes (−18 %)

### Documentation

- [`docs/PACK_NIS2_V2.md`](./docs/PACK_NIS2_V2.md) - runbook Pack NIS2 v2
- Rapport audit public mis à jour **v1.5** (`/securite/rapport-audit`)

### Tests

- 49 fichiers de tests vitest (`lib/`)
- Couverture critique : auth, NIS2 scoring, CSP nonce, secrets, db-readonly, investigations, audit-flash, markdown

### Infra & deploy

- Image Docker Postgres custom (`docker/postgres/Dockerfile`) avec init script idempotent
- Script `scripts/wipe-content.ts` pour rafraîchir le contenu sans wipe les users
- DEMO_MODE complet (force fallback OSS sur tous les loaders contenu)

---

## [0.3.x] - mai 2026 (pré-launch)

### Sprint 4 - Mode Enquêteur profils (PR #538)

- Profils publics X (`XProfileMockup`) + Instagram (`InstagramProfileMockup`)
- Scène Wi-Fi public

### Sprint 3 - Refonte cosy (PRs #429-#437)

- AdminDashboard 1357 → 147 lignes (Sprint 2)
- Pages admin > 300 lignes : 6 → 0
- Quick Setup Wizard 4 écrans
- Hub `/ressources` (regroupe Cyber-météo, Observatoire fuites, Anecdotes, Audit flash, Librairie, Urgence cyber)
- Refonte page d'accueil 591 → 62 lignes

### Sprint 5 - Télémétrie + cookies RGPD (PR #439)

- Bandeau cookie CNIL 2020-091 (parité stricte Accepter / Refuser)
- Plausible Cloud uniquement avec consentement explicite

---

## [0.2.x] - avril 2026

### Phase 13 - Connecteurs souverains FR

- Sekoia.io (SIEM/XDR)
- HarfangLab (EDR)
- Mailinblack / Vade Secure (anti-phishing)

### Phase 12 - Levier commercial PME FR

- Lucca (HR souverain) - SCIM v2 auto-provisioning
- GLPI (ITSM open-source) - bridge webhook → tickets
- CyberMalveillance.gouv.fr - page liaison

### Phase 11 - Connecteurs SIEM mainstream

- Splunk CIM v1 + connecteur Python HEC
- Microsoft Sentinel CEF + workbook clé en main

### Phase 10 - Standards pivots interop

- OSCAL v1.1.2 (NIST Assessment Results)
- Webhook outbound `evidence.exported` (HMAC-SHA256)
- SCIM v2 complet (Entra / Okta / Google / Keycloak)

### Phase 9 - Passerelle CISO Assistant (intuitem)

- Mapping ISO 27001:2022, NIS2, RGPD, ANSSI HG, NIST CSF
- Endpoint `/api/v1/evidence-export` authentifié + rate-limited
- Page `/integrations/ciso-assistant` + connecteur Python MIT autonome

---

## [0.1.x] - janvier-mars 2026

### Bootstrap & assainissement

- Stack Docker durcie (HAProxy 2.9-alpine, multi-stage, réseaux segmentés)
- Migration souveraine : Scaleway Paris, Mistral, Resend UE, Piper TTS local
- Audit code initial : élimination des bugs critiques (race conditions, fuite multi-tenant)

### Plan-gating & monétisation

- Helper central `lib/plans.ts`
- Server action `switchDemoPlan` (démo immersive sans paiement)
- Bandeau permanent « Vue démo : [plan] »

### Conformité & légal

- Pages légales complètes : mentions, confidentialité, cookies, CGV, CGU
- DPA aligné CNIL (RGPD art. 28)
- Registre des traitements art. 30
- Trust Center `/securite` + audit qualité juridique + WCAG 2.1 AA / RGAA 4.1

### Différenciation commerciale

- Page `/comparatif` honnête
- Mode Présentation CODIR
- Cyber Famille (3 proches gratuits)
- Pack NIS2 par-tenant v1 (4 PDFs signables)
- Multi-établissements light

---

## Roadmap post-v1.0

Cf. [`docs/ROADMAP_PRODUIT_v1.md`](https://github.com/Humanix-Cybersecurity/Humanix-Academie/issues) et issues GitHub.

Chantiers identifiés :

- Hex IA Phases 4-7 (coach, roleplay, voice, agentique)
- Pack NIS2 v3 : snapshots historiques, comparaison cross-tenant anonyme
- Industrialisation observabilité (Prometheus / Grafana)
- Plugin Outlook complet (signed manifest Microsoft Partner)
- Cyber-Mois Octobre 2026

---

**Humanix Académie** est développé par [Humanix-Cybersecurity SASU](https://humanix-cybersecurity.fr) sous licence [AGPL-3.0-or-later](./LICENSE).
