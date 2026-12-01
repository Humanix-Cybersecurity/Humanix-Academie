#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
humanix-sekoia-connector
========================

Pousse les preuves de conformité Humanix vers Sekoia.io (SIEM/XDR souverain
français) par son API d'ingestion HTTPS.

Logique :
    Humanix /api/v1/evidence-export?format=sentinel-cef-v1
        |   une ligne CEF par contrôle du référentiel
        v
    POST <SEKOIA_INTAKE_URL>/batch
        {"intake_key": "...", "jsons": ["ligne CEF", "ligne CEF", ...]}
        |
        v
    réponse {"event_ids": [...]} : un identifiant par événement reçu

Le corps est celui que documente l'éditeur (docs.sekoia.com, « Ingestion
methods > HTTPS > Format », lu le 2026-12-01) et qu'emploie son propre SDK.
Le connecteur ne compte comme reçu que ce que l'intake accuse dans
`event_ids`. Il n'a été essayé contre aucun intake réel.

Ce qui est envoyé : un instantané par exécution, une mesure par contrôle
pour tout l'espace. Aucune donnée par personne, aucun événement de
signalement. L'analyse des lignes par le format « CEF » générique de Sekoia
(ce qu'il garde de cs1…cs6 et cn1) n'a pas été vérifiée.

Pré-requis Sekoia.io :
    1. Compte Sekoia.io
    2. Configure > Intakes, puis « + Intake » ; format « CEF »
    3. Sur la carte de l'intake, « ... » puis « Copy intake key »
       (la clé d'intake n'est pas l'UUID de l'intake)
    4. Hors de la région FRA1, SEKOIA_INTAKE_URL porte la base complète :
       https://intake.<région>.sekoia.io/api/v1/intake-http

Licence : MIT.
"""
from __future__ import annotations

import argparse
import logging
import os
import sys

try:
    import requests
except ImportError:
    print("ERREUR : 'requests' requis. pip install requests", file=sys.stderr)
    sys.exit(2)

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("humanix-sekoia")

SUPPORTED_FRAMEWORKS = (
    "ISO27001:2022",
    "NIS2",
    "RGPD",
    "ANSSI-HG",
    "NIST-CSF",
)


def must_env(key: str) -> str:
    value = os.environ.get(key)
    if not value:
        raise SystemExit(f"Variable d'environnement manquante : {key}")
    return value


def fetch_humanix_cef(framework: str) -> str:
    base = must_env("HUMANIX_BASE_URL").rstrip("/")
    api_key = must_env("HUMANIX_API_KEY")
    url = f"{base}/api/v1/evidence-export"
    log.info("GET %s (framework=%s, format=sentinel-cef-v1)", url, framework)
    r = requests.get(
        url,
        params={"framework": framework, "format": "sentinel-cef-v1"},
        headers={"Authorization": f"Bearer {api_key}"},
        timeout=30,
    )
    r.raise_for_status()
    return r.text


BATCH_SIZE = 50


def acknowledged(response) -> int | None:
    """Nombre d'événements que l'intake accuse, ou None s'il ne le dit pas.

    La réponse documentée d'un lot est {"event_ids": ["uuid1", "uuid2"]}.
    """
    try:
        data = response.json()
    except ValueError:
        return None
    ids = data.get("event_ids") if isinstance(data, dict) else None
    return len(ids) if isinstance(ids, list) else None


def push_to_sekoia(cef_payload: str, dry_run: bool) -> tuple[int, int]:
    """Envoie les lignes CEF par lots. Retourne (reçus, non reçus)."""
    intake_key = must_env("SEKOIA_INTAKE_KEY")
    intake_url = os.environ.get(
        "SEKOIA_INTAKE_URL", "https://intake.sekoia.io"
    ).rstrip("/")

    lines = [line for line in cef_payload.split("\n") if line.strip()]
    log.info("%d events CEF a pousser vers Sekoia", len(lines))

    if dry_run:
        log.info("[DRY-RUN] Premiere ligne CEF :")
        if lines:
            log.info("  %s", lines[0][:300])
        return len(lines), 0

    success, failure = 0, 0
    for i in range(0, len(lines), BATCH_SIZE):
        chunk = lines[i : i + BATCH_SIZE]
        number = i // BATCH_SIZE + 1
        # Forme documentee : des CHAINES sous "jsons", la cle dans le corps.
        body = {"intake_key": intake_key, "jsons": chunk}
        try:
            r = requests.post(f"{intake_url}/batch", json=body, timeout=30)
        except requests.RequestException as e:
            failure += len(chunk)
            log.error("  Lot %d : erreur reseau (%s)", number, type(e).__name__)
            continue

        if not 200 <= r.status_code < 300:
            failure += len(chunk)
            # Le texte de la reponse peut reprendre la cle : on ne l'ecrit pas.
            log.warning("  Lot %d : refuse, code %s", number, r.status_code)
            continue

        received = acknowledged(r)
        if received is None:
            failure += len(chunk)
            log.warning(
                "  Lot %d : code %s sans event_ids, reception non confirmee",
                number,
                r.status_code,
            )
            continue
        received = min(received, len(chunk))
        success += received
        failure += len(chunk) - received
        if received < len(chunk):
            log.warning(
                "  Lot %d : %d events recus sur %d", number, received, len(chunk)
            )
        else:
            log.info("  Lot %d : OK (%d events)", number, len(chunk))

    return success, failure


def main() -> int:
    parser = argparse.ArgumentParser(description="Humanix -> Sekoia.io")
    parser.add_argument("--framework", required=True, choices=SUPPORTED_FRAMEWORKS)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    cef = fetch_humanix_cef(args.framework)
    success, failure = push_to_sekoia(cef, args.dry_run)

    log.info("=== RESUME ===")
    log.info("Framework : %s", args.framework)
    log.info("Succes    : %d", success)
    log.info("Echecs    : %d", failure)
    log.info("Mode      : %s", "DRY-RUN" if args.dry_run else "LIVE")
    return 0 if failure == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
