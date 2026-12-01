#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
humanix-lucca-connector
=======================

Synchronise les personnes de Lucca (SIRH français) vers Humanix Académie
par les routes SCIM v2 de Humanix.

Logique :
    Lucca  GET /api/v3/users?formerEmployees=true   (toutes les pages)
        |
        v   pour chaque personne que Lucca rend
    Humanix GET   /scim/v2/Users?filter=userName eq "adresse"
            POST  /scim/v2/Users          arrivée : le compte est créé
            PATCH /scim/v2/Users/{id}     nom, service, activation

Ce que fait le connecteur :
    - Arrivée : à partir du premier jour du contrat (dtContractStart), le
      compte Humanix est créé, avec le rôle LEARNER. Humanix lui affecte les
      parcours obligatoires de l'espace ; aucun courriel n'est envoyé.
    - Départ : le lendemain du dernier jour du contrat (dtContractEnd), le
      compte est désactivé ; l'historique de formation est conservé.
    - Retour : une personne de nouveau en poste est réactivée.
    - Nom et service suivent Lucca. Le rôle n'est jamais modifié.

Ce qu'il ne fait pas :
    - Il ne touche qu'aux personnes que Lucca rend. Un compte Humanix que
      Lucca ne connaît pas (créé à la main, compte d'administration) n'est
      jamais lu ni modifié.
    - Il ne crée personne sans adresse de messagerie, ni avant son arrivée.

L'API de Lucca n'a ni filtre ni champ qui dise qu'une personne est active :
un départ se lit dans dtContractEnd, et les personnes parties ne sont
rendues qu'avec formerEmployees=true (developers.luccasoftware.com, « List users », lu le
2026-12-01). Ce connecteur a été écrit d'après cette documentation ; il n'a
été essayé contre aucun compte Lucca réel.

Pré-requis :
    - Une clé d'API Lucca qui lit les utilisateurs
    - Une clé d'API Humanix créée par un compte ADMIN avec l'écriture SCIM
      (offre Pro ou supérieure). Une clé ordinaire ne fait que lire.

Licence : MIT.
"""
from __future__ import annotations

import argparse
import logging
import os
import re
import sys
import time
from datetime import date
from typing import Any

try:
    import requests
except ImportError:
    print("ERREUR : 'requests' requis. pip install requests", file=sys.stderr)
    sys.exit(2)

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("humanix-lucca")

EXT = "urn:humanix:scim:schemas:extension:User:1.0"
PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp"

# Lucca rend mille personnes par page au plus (defaut et maximum).
LUCCA_PAGE = 1000
LUCCA_FIELDS = (
    "id,login,mail,firstName,lastName,department[id,name],"
    "dtContractStart,dtContractEnd"
)

# Lucca : 50 requetes par minute. Humanix : 200 lectures, 100 ecritures et
# 50 creations par minute et par espace. Sur un 429 on attend, puis on reprend.
MAX_ATTEMPTS = 4
MAX_WAIT_SECONDS = 60

RE_EMAIL = re.compile(r"^[^\s@\"]+@[^\s@\"]+\.[^\s@\"]+$")

STATS = (
    "lus",
    "crees",
    "mis_a_jour",
    "desactives",
    "reactives",
    "inchanges",
    "ignores",
    "echecs",
)


def must_env(key: str) -> str:
    value = os.environ.get(key)
    if not value:
        raise SystemExit(f"Variable d'environnement manquante : {key}")
    return value


def call(method: str, url: str, **kwargs):
    """Appel HTTP qui attend sur un 429 (Retry-After), puis reprend."""
    send = getattr(requests, method)
    response = None
    for attempt in range(MAX_ATTEMPTS):
        response = send(url, timeout=30, **kwargs)
        if response.status_code != 429 or attempt == MAX_ATTEMPTS - 1:
            break
        try:
            wait = int(response.headers.get("Retry-After", "5"))
        except (TypeError, ValueError):
            wait = 5
        time.sleep(max(1, min(wait, MAX_WAIT_SECONDS)))
    return response


# ---------------------------------------------------------------------------
# Lucca
# ---------------------------------------------------------------------------
def fetch_lucca_users() -> list[dict[str, Any]]:
    """Toutes les personnes de Lucca, parties comprises, page par page."""
    base = must_env("LUCCA_BASE_URL").rstrip("/")
    api_key = must_env("LUCCA_API_KEY")
    headers = {"Authorization": f"lucca application={api_key}"}

    users: list[dict[str, Any]] = []
    offset = 0
    while True:
        r = call(
            "get",
            f"{base}/api/v3/users",
            params={
                "fields": LUCCA_FIELDS,
                # Sans ce parametre, Lucca ne rend pas les personnes parties :
                # on ne pourrait pas les desactiver.
                "formerEmployees": "true",
                "paging": f"{offset},{LUCCA_PAGE}",
            },
            headers=headers,
        )
        if r.status_code == 401:
            raise SystemExit("Cle d'API Lucca refusee.")
        if r.status_code != 200:
            raise SystemExit(f"Lucca a repondu {r.status_code} : rien n'a ete modifie.")
        data = r.json()
        items = data.get("data", {}).get("items", []) if isinstance(data, dict) else []
        users.extend(u for u in items if isinstance(u, dict))
        if len(items) < LUCCA_PAGE:
            break
        offset += LUCCA_PAGE

    log.info("%d personnes lues dans Lucca", len(users))
    return users


def contract_day(value: Any) -> date | None:
    """La date d'un champ dtContract* ; None s'il est vide.

    Leve ValueError si la valeur n'est pas une date : dans le doute, on ne
    conclut ni a un depart ni a une presence.
    """
    if value is None or value == "":
        return None
    return date.fromisoformat(str(value)[:10])


def employment(user: dict[str, Any], today: date) -> str:
    """"a_venir", "en_poste" ou "parti", d'apres les dates du contrat."""
    start = contract_day(user.get("dtContractStart"))
    end = contract_day(user.get("dtContractEnd"))
    if end is not None and end < today:
        return "parti"  # le dernier jour du contrat est encore travaille
    if start is not None and start > today:
        return "a_venir"
    return "en_poste"


def email_of(user: dict[str, Any]) -> str | None:
    mail = user.get("mail")
    if not isinstance(mail, str):
        return None
    mail = mail.strip().lower()
    return mail if RE_EMAIL.match(mail) else None


def display_name(user: dict[str, Any], email: str) -> str:
    first = (user.get("firstName") or "").strip()
    last = (user.get("lastName") or "").strip()
    return f"{first} {last}".strip() or email


def service_of(user: dict[str, Any]) -> str | None:
    department = user.get("department")
    name = department.get("name") if isinstance(department, dict) else None
    return name.strip() if isinstance(name, str) and name.strip() else None


def lucca_to_scim(user: dict[str, Any], email: str) -> dict[str, Any]:
    """La ressource SCIM d'un compte a creer."""
    return {
        "schemas": ["urn:ietf:params:scim:schemas:core:2.0:User", EXT],
        "userName": email,
        "displayName": display_name(user, email),
        "name": {
            "givenName": (user.get("firstName") or "").strip(),
            "familyName": (user.get("lastName") or "").strip(),
        },
        "emails": [{"value": email, "primary": True, "type": "work"}],
        "active": True,
        EXT: {"role": "LEARNER", "service": service_of(user)},
    }


# ---------------------------------------------------------------------------
# Humanix (SCIM)
# ---------------------------------------------------------------------------
def humanix() -> tuple[str, dict[str, str]]:
    base = must_env("HUMANIX_BASE_URL").rstrip("/")
    api_key = must_env("HUMANIX_API_KEY")
    return base, {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/scim+json",
    }


def find_humanix_user(email: str) -> tuple[str, dict[str, Any] | None]:
    """("trouve", ressource), ("absent", None) ou ("erreur", None).

    Une erreur n'est JAMAIS lue comme une absence : on ne cree pas un compte
    parce qu'une lecture a echoue.
    """
    base, headers = humanix()
    r = call(
        "get",
        f"{base}/scim/v2/Users",
        params={"filter": f'userName eq "{email}"'},
        headers={"Authorization": headers["Authorization"]},
    )
    if r.status_code != 200:
        log.warning("Lecture Humanix refusee : code %s", r.status_code)
        return "erreur", None
    data = r.json()
    items = data.get("Resources", []) if isinstance(data, dict) else []
    for item in items:
        if isinstance(item, dict) and str(item.get("userName", "")).lower() == email:
            return "trouve", item
    return "absent", None


def changes(user: dict[str, Any], email: str, account: dict[str, Any], state: str) -> list[dict]:
    """Les operations PATCH qui alignent le compte sur Lucca. Jamais le role."""
    if state == "parti":
        if account.get("active") is False:
            return []
        return [{"op": "replace", "path": "active", "value": False}]

    ops: list[dict] = []
    if account.get("active") is False:
        ops.append({"op": "replace", "path": "active", "value": True})
    name = display_name(user, email)
    if account.get("displayName") != name:
        ops.append({"op": "replace", "path": "displayName", "value": name})
    service = service_of(user)
    extension = account.get(EXT) if isinstance(account.get(EXT), dict) else {}
    # Un service absent de Lucca n'efface pas celui de Humanix.
    if service is not None and extension.get("service") != service:
        ops.append({"op": "replace", "path": f"{EXT}:service", "value": service})
    return ops


def sync_user(user: dict[str, Any], today: date, dry_run: bool) -> str:
    """Traite une personne ; rend le nom du compteur a incrementer."""
    ref = user.get("id", "?")  # l'identifiant Lucca : pas d'adresse au journal
    try:
        state = employment(user, today)
    except ValueError:
        log.warning("Personne %s : date de contrat illisible, rien n'est modifie", ref)
        return "echecs"

    email = email_of(user)
    if email is None:
        log.warning("Personne %s : pas d'adresse de messagerie, ignoree", ref)
        return "ignores"
    if state == "a_venir":
        return "ignores"

    found, account = find_humanix_user(email)
    if found == "erreur":
        return "echecs"

    base, headers = humanix()
    if account is None:
        if state == "parti":
            return "ignores"  # partie avant d'avoir eu un compte
        if dry_run:
            log.info("[ESSAI] personne %s : compte a creer", ref)
            return "crees"
        r = call("post", f"{base}/scim/v2/Users", json=lucca_to_scim(user, email), headers=headers)
        if r.status_code in (200, 201):
            log.info("Personne %s : compte cree", ref)
            return "crees"
        log.warning("Personne %s : creation refusee, code %s", ref, r.status_code)
        return "echecs"

    ops = changes(user, email, account, state)
    if not ops:
        return "inchanges"
    counter = (
        "desactives"
        if state == "parti"
        else "reactives"
        if ops[0]["path"] == "active"
        else "mis_a_jour"
    )
    if dry_run:
        log.info("[ESSAI] personne %s : %s", ref, counter)
        return counter
    r = call(
        "patch",
        f"{base}/scim/v2/Users/{account.get('id')}",
        json={"schemas": [PATCH_OP], "Operations": ops},
        headers=headers,
    )
    if r.status_code == 200:
        log.info("Personne %s : %s", ref, counter)
        return counter
    log.warning("Personne %s : modification refusee, code %s", ref, r.status_code)
    return "echecs"


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main(argv: list[str] | None = None, today: date | None = None, stats_out: dict | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lucca -> Humanix SCIM v2")
    parser.add_argument("--dry-run", action="store_true", help="n'ecrit rien dans Humanix")
    args = parser.parse_args(argv)
    today = today or date.today()

    users = fetch_lucca_users()
    stats = {key: 0 for key in STATS}
    stats["lus"] = len(users)
    for user in users:
        stats[sync_user(user, today, args.dry_run)] += 1

    log.info("=== RESUME (%s) ===", "ESSAI, rien n'a ete ecrit" if args.dry_run else "REEL")
    for key in STATS:
        log.info("  %-11s : %d", key, stats[key])
    if stats_out is not None:
        stats_out.update(stats)
    return 0 if stats["echecs"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
