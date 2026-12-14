#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# deploy-stockage.sh - Place disponible et menage des images, pour deploy.sh.
#
# Ce fichier se SOURCE, il ne s'execute pas. Il attend de l'appelant les
# fonctions log, warn et die, et la variable MOTEUR_BIN (podman ou docker).
# Il vit a part pour une seule raison : pouvoir etre essaye sans lancer une
# livraison (cf. deploy-stockage.test.ts).
#
# CE QU'IL CORRIGE
#
#   Le 2026-12-14, une livraison a echoue en pleine construction sur
#   « no space left on device », alors que le controle d'avant construction
#   venait d'annoncer 26 Go libres. Ce qui manquait exactement n'a pas ete
#   etabli ce jour-la. Deux trous, tous deux fermes ici :
#
#   1. Le controle mesurait le dossier de la pile (/opt/humanix-<pile>), pas
#      celui ou le moteur range ses images. Ce ne sont pas forcement les memes
#      partitions : cf. docs/PODMAN.md, « Le stockage des images vit sur
#      /srv ». Et il ne comptait que les octets, jamais les inodes.
#
#   2. Rien ne retirait les images d'avant. Chaque construction laisse la
#      precedente sans etiquette ; `podman system df` en comptait 9127 ce
#      jour-la, dont 57 servaient.

# Seuils. 5 Go : une construction en pese 2 a 3. Les inodes : un choix de
# prudence, pas une mesure.
STOCKAGE_MIN_KO="${HUMANIX_STOCKAGE_MIN_KO:-5242880}"
STOCKAGE_MIN_INODES="${HUMANIX_STOCKAGE_MIN_INODES:-500000}"

# Le dossier ou le moteur range ses images. Vide si on ne sait pas : on ne
# devine pas un chemin, on se contente alors du dossier de la pile.
stockage_racine() {
  local racine=""
  if [ "$MOTEUR_BIN" = "podman" ]; then
    racine="$("$MOTEUR_BIN" info --format '{{.Store.GraphRoot}}' 2>/dev/null || true)"
  else
    racine="$("$MOTEUR_BIN" info --format '{{.DockerRootDir}}' 2>/dev/null || true)"
  fi
  [ -n "$racine" ] && [ -d "$racine" ] && printf '%s\n' "$racine"
  return 0
}

# stockage_colonne <dossier> <k|i> <rang> : une colonne de la ligne de `df -P`.
# Sans awk : les executeurs de la CI n'en ont pas.
stockage_colonne() {
  local ligne
  ligne="$(df -P "-$2" "$1" 2>/dev/null | tail -n 1 | tr -s ' ')"
  printf '%s\n' "$ligne" | cut -d' ' -f"$3"
}

# Refuse la construction si l'un des deux dossiers manque de place.
stockage_verifier() {
  local racine dossier libre_ko inodes inodes_libres
  racine="$(stockage_racine)"
  if [ -z "$racine" ]; then
    warn "dossier des images du moteur inconnu : seul le dossier de la pile est mesure."
  fi
  local dossiers=(.)
  if [ -n "$racine" ]; then dossiers+=("$racine"); fi
  for dossier in "${dossiers[@]}"; do
    libre_ko="$(stockage_colonne "$dossier" k 4)"
    case "$libre_ko" in
      ''|*[!0-9]*) warn "place libre illisible sur $dossier, controle saute."; continue ;;
    esac
    if [ "$libre_ko" -lt "$STOCKAGE_MIN_KO" ]; then
      die "espace disque insuffisant sur $dossier : $((libre_ko / 1024)) Mo libres, $((STOCKAGE_MIN_KO / 1024 / 1024)) Go requis pour construire.
       Voir ce qui pese : $MOTEUR_BIN system df
       Liberer avec : $MOTEUR_BIN image prune -f
       Cf. docs/PODMAN.md, section « Le stockage des images vit sur /srv »" 7
    fi

    # Certains systemes de fichiers n'ont pas de table d'inodes : df annonce
    # alors un total de 0, et il n'y a rien a controler.
    inodes="$(stockage_colonne "$dossier" i 2)"
    inodes_libres="$(stockage_colonne "$dossier" i 4)"
    case "$inodes:$inodes_libres" in
      *[!0-9:]*|:*|*:) inodes=0 ;;
    esac
    if [ "$inodes" -gt 0 ] && [ "$inodes_libres" -lt "$STOCKAGE_MIN_INODES" ]; then
      die "inodes insuffisants sur $dossier : $inodes_libres libres, $STOCKAGE_MIN_INODES requis pour construire.
       Les octets ne manquent pas, ce sont les fichiers : df -i $dossier
       Liberer avec : $MOTEUR_BIN image prune -f" 7
    fi
    log "Espace disponible sur $dossier : $((libre_ko / 1024 / 1024)) Go"
  done
}

# Retire les images sans etiquette, apres une livraison reussie.
#
# CE QUI PART, CE QUI RESTE
#
#   Seules partent les images sans etiquette dont aucun conteneur ne se sert.
#   L'ancienne couleur reste en place, arretee : son image reste donc aussi,
#   et le retour arriere garde son point d'appui. Une image etiquetee ne part
#   jamais, ce qui couvre `humanix-postgres-precedent`.
#
# JAMAIS FATAL
#
#   On arrive ici le service deja bascule et repondant. Un menage qui echoue
#   ne doit pas faire croire a une livraison ratee : on le dit, et on rend 0.
#
# `--external`
#
#   Une construction interrompue laisse son conteneur de travail, que
#   `podman ps -a` ne montre pas, et qui retient son image : le menage
#   s'arretait dessus (« image is in use by a container »). Docker n'a pas
#   l'option ; un podman qui ne l'aurait pas retombe sur la forme simple.
images_elaguer() {
  local sortie
  log "Menage des images sans etiquette ..."
  if [ "$MOTEUR_BIN" = "podman" ] && sortie="$("$MOTEUR_BIN" image prune -f --external 2>&1)"; then
    :
  elif sortie="$("$MOTEUR_BIN" image prune -f 2>&1)"; then
    :
  else
    warn "menage des images incomplet : $(printf '%s\n' "$sortie" | tail -n 1)"
    warn "La livraison, elle, est faite. A reprendre a la main : $MOTEUR_BIN image prune -f"
    return 0
  fi
  if [ "$MOTEUR_BIN" = "podman" ]; then
    log "  -> $(printf '%s\n' "$sortie" | grep -c . || true) image(s) retiree(s)"
  else
    log "  -> $(printf '%s\n' "$sortie" | tail -n 1)"
  fi
}
