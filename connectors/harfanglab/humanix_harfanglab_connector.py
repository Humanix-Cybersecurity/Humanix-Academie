#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
humanix-harfanglab-connector
============================

Lit les alertes récentes de HarfangLab EDR et demande à Humanix Académie de
pousser une formation aux personnes concernées, par la route
POST /api/integrations/edr-trigger (cf. docs/BOUCLE-FERMEE.md).

    python humanix_harfanglab_connector.py pull --hours 4 --dry-run

CE QUI EST VÉRIFIÉ, ET CE QUI NE L'EST PAS

    L'appel à HarfangLab suit le code de l'intégration Cortex XSOAR écrite
    par l'éditeur, qui est public : GET /api/data/alert/alert/Alert/,
    en-tête « Authorization: Token », paramètres limit, offset, ordering
    et alert_time__gte, réponse {count, next, results}.

    Ce script n'a pas été essayé contre un Manager réel.

UNE ALERTE NE DONNE PAS D'ADRESSE

    Une alerte désigne un compte de session, pas une adresse :
    `process.username` vaut par exemple « EXEMPLE\\jdupont ». Humanix, lui,
    reconnaît ses comptes par leur adresse. Il faut donc une table de
    correspondance, que vous fournissez (HARFANGLAB_USER_MAP) :

        # compte Windows ; adresse
        EXEMPLE\\jdupont;jeanne.dupont@entreprise.example
        mmartin;m.martin@entreprise.example

    Séparateur « ; » ou « , ». Une ligne vide ou qui commence par « # »
    est ignorée. La casse ne compte pas. Un compte écrit sans domaine
    vaut pour tous les domaines. Un compte absent de la table est compté
    et ignoré ; les comptes de service (NT AUTHORITY, comptes de machine)
    le sont toujours.

CE QUI PART VERS HUMANIX

    Un déclencheur par famille de menace : « ransomware » pour les alertes
    de type `ransom`, « malware » pour les autres. Une alerte EDR ne dit
    pas toujours la technique en cause : la formation poussée est celle de
    la famille, pas celle d'une technique précise. Seules partent les
    adresses de la table ; ni nom de poste, ni règle, ni ligne de commande.

    Humanix choisit la saison d'après la famille. Pour en imposer une,
    HUMANIX_TRIGGER_MODULE reçoit son slug ; une saison inconnue ou non
    publiée est ignorée par Humanix, qui reprend alors son propre choix.

    Ne sont retenues que les alertes de niveau `high` ou `critical`
    (--min-level pour changer) qui ne sont pas classées faux positif.

L'ANCIEN SENS « PUSH » EST RETIRÉ

    Il postait les preuves de conformité vers une adresse du Manager.
    Aucune source publique ne montre que le Manager reçoit des événements
    externes : sa documentation décrit l'envoi de ses propres événements
    vers un collecteur.

Pré-requis :
    - un jeton d'API HarfangLab qui peut lire les alertes ;
    - une clé API Humanix (offre Pro ou supérieure) ;
    - la table de correspondance décrite plus haut.

Licence : MIT.
"""
from __future__ import annotations

import argparse
import hashlib
import logging
import os
import re
import sys
from datetime import datetime, timedelta, timezone

try:
    import requests
except ImportError:
    print("ERREUR : 'requests' requis. pip install requests", file=sys.stderr)
    sys.exit(2)

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("humanix-harfanglab")

PAGE_SIZE = 100
# Au-delà, la fenêtre demandée est trop large pour un passage : on s'arrête
# et on le dit, plutôt que de lire le Manager sans fin.
MAX_ALERTS = 2000
# La route n'accepte pas plus de 500 adresses par déclencheur.
MAX_RECIPIENTS = 500
LEVELS = ["low", "medium", "high", "critical"]
FALSE_POSITIVE_STATUSES = {"false_positive", "probable_false_positive"}
SERVICE_PREFIXES = ("nt authority\\", "autorite nt\\", "nt service\\")
RE_EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RE_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,79}$")


def must_env(key: str) -> str:
    value = os.environ.get(key)
    if not value:
        raise SystemExit(f"Variable d'environnement manquante : {key}")
    return value


def forced_module() -> str | None:
    """La saison que l'organisation impose, si elle en impose une."""
    slug = os.environ.get("HUMANIX_TRIGGER_MODULE", "").strip()
    if not slug:
        return None
    if not RE_SLUG.match(slug):
        raise SystemExit("HUMANIX_TRIGGER_MODULE : un slug de saison attendu")
    return slug


# ---------------------------------------------------------------------------
# Comptes de session et table de correspondance
# ---------------------------------------------------------------------------
def account_keys(username: object) -> list[str]:
    """
    Les clés sous lesquelles chercher un compte dans la table : le nom tel
    quel, puis sans son domaine. Liste vide pour un compte de service.
    """
    if not isinstance(username, str):
        return []
    name = username.strip().lower()
    if not name or name.endswith("$") or name.startswith(SERVICE_PREFIXES):
        return []
    short = name.rsplit("\\", 1)[-1]
    return [name] if short == name else [name, short]


def load_user_map(path: str) -> dict[str, str]:
    """Lit la table « compte ; adresse ». Refuse une ligne mal formée."""
    table: dict[str, str] = {}
    first = True
    with open(path, encoding="utf-8-sig") as handle:
        for number, line in enumerate(handle, start=1):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = [p.strip() for p in re.split(r"[;,]", line)]
            if len(parts) != 2 or not parts[0]:
                raise SystemExit(
                    f"{path}, ligne {number} : « compte ; adresse » attendu"
                )
            account, address = parts[0].lower(), parts[1].lower()
            # La première ligne utile peut être un en-tête (« compte;adresse »).
            header = first and "@" not in address
            first = False
            if header:
                continue
            if not RE_EMAIL.match(address):
                raise SystemExit(f"{path}, ligne {number} : adresse illisible")
            table[account] = address
    return table


def address_of(username: object, table: dict[str, str]) -> str | None:
    for key in account_keys(username):
        if key in table:
            return table[key]
    return None


# ---------------------------------------------------------------------------
# Alertes HarfangLab
# ---------------------------------------------------------------------------
def fetch_alerts(base: str, token: str, since: datetime) -> list[dict]:
    """Toutes les alertes depuis `since`, page par page, MAX_ALERTS au plus."""
    alerts: list[dict] = []
    while len(alerts) < MAX_ALERTS:
        response = requests.get(
            f"{base}/api/data/alert/alert/Alert/",
            params={
                "limit": PAGE_SIZE,
                "offset": len(alerts),
                "ordering": "alert_time",
                "alert_time__gte": since.strftime("%Y-%m-%dT%H:%M:%SZ"),
            },
            headers={"Authorization": f"Token {token}"},
            timeout=30,
        )
        response.raise_for_status()
        data = response.json()
        page = data.get("results") if isinstance(data, dict) else None
        if not isinstance(page, list) or not page:
            break
        alerts.extend(a for a in page if isinstance(a, dict))
        # Fin : une page incomplète, ou un Manager qui dit ne rien avoir après.
        if len(page) < PAGE_SIZE or ("next" in data and not data["next"]):
            break
    else:
        log.warning(
            "Plus de %d alertes dans la fenêtre : seules les premières sont lues. "
            "Réduisez --hours.",
            MAX_ALERTS,
        )
    return alerts[:MAX_ALERTS]


def is_retained(alert: dict, min_level: str) -> bool:
    """Niveau suffisant, et pas classée faux positif."""
    if alert.get("status") in FALSE_POSITIVE_STATUSES:
        return False
    level = alert.get("level")
    return level in LEVELS and LEVELS.index(level) >= LEVELS.index(min_level)


def threat_of(alert: dict) -> str:
    """La famille de menace, dans un mot que Humanix sait nommer."""
    return "ransomware" if alert.get("alert_type") == "ransom" else "malware"


def username_of(alert: dict) -> object:
    process = alert.get("process")
    return process.get("username") if isinstance(process, dict) else None


def alert_key(alert: dict) -> str:
    """
    Ce qui distingue une alerte d'une autre. Sans identifiant, on se
    rabat sur sa date, sa règle et son compte : une clé vide ferait prendre
    chaque passage pour le rejeu du précédent, et plus rien ne partirait.
    """
    identifier = alert.get("id")
    if identifier:
        return str(identifier)
    return "|".join(
        str(part)
        for part in (
            alert.get("alert_time"),
            alert.get("rule_name"),
            username_of(alert),
        )
    )


def plan(alerts: list[dict], table: dict[str, str], min_level: str) -> dict:
    """
    Ce qu'il y a à envoyer : par famille de menace, les adresses et les
    identifiants des alertes ; à part, les comptes sans correspondance.
    """
    by_threat: dict[str, dict] = {}
    unmapped: set[str] = set()
    retained = 0
    for alert in alerts:
        if not is_retained(alert, min_level):
            continue
        retained += 1
        username = username_of(alert)
        keys = account_keys(username)
        if not keys:
            continue
        address = address_of(username, table)
        if address is None:
            unmapped.add(keys[0])
            continue
        group = by_threat.setdefault(
            threat_of(alert), {"addresses": set(), "alert_ids": set()}
        )
        group["addresses"].add(address)
        group["alert_ids"].add(alert_key(alert))
    return {"retained": retained, "by_threat": by_threat, "unmapped": unmapped}


def trigger_body(
    threat: str, group: dict, trigger_module: str | None = None
) -> dict:
    """Corps de POST /api/integrations/edr-trigger pour une famille."""
    addresses = sorted(group["addresses"])[:MAX_RECIPIENTS]
    # Les mêmes alertes donnent le même identifiant : relancer le script sur
    # la même fenêtre ne déclenche rien une seconde fois.
    digest = hashlib.sha256(
        "\n".join(sorted(group["alert_ids"])).encode("utf-8")
    ).hexdigest()[:32]
    body = {
        "source": "harfanglab",
        "logins": addresses,
        "reason": f"Alertes HarfangLab EDR : {threat}",
        "verdict": threat,
        "external_id": f"harfanglab-{threat}-{digest}",
        "trigger_module": trigger_module,
    }
    return {key: value for key, value in body.items() if value is not None}


def error_label(exc: Exception) -> str:
    """De quoi comprendre une panne sans recopier d'adresse ni de jeton."""
    response = getattr(exc, "response", None)
    code = getattr(response, "status_code", None)
    return f"{type(exc).__name__}" + (f" (code {code})" if code else "")


# ---------------------------------------------------------------------------
# Alertes -> formation
# ---------------------------------------------------------------------------
def pull_alerts_to_humanix(hours: int, min_level: str, dry_run: bool) -> int:
    hl_base = must_env("HARFANGLAB_BASE_URL").rstrip("/")
    hl_token = must_env("HARFANGLAB_API_TOKEN")
    table = load_user_map(must_env("HARFANGLAB_USER_MAP"))
    module = forced_module()
    humanix_base = humanix_key = ""
    if not dry_run:
        humanix_base = must_env("HUMANIX_BASE_URL").rstrip("/")
        humanix_key = must_env("HUMANIX_API_KEY")

    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    log.info("Alertes HarfangLab depuis %s", since.strftime("%Y-%m-%dT%H:%M:%SZ"))
    try:
        alerts = fetch_alerts(hl_base, hl_token, since)
    except requests.RequestException as exc:
        log.error("Lecture des alertes HarfangLab impossible : %s", error_label(exc))
        return 1
    todo = plan(alerts, table, min_level)
    log.info(
        "%d alertes lues, %d retenues (niveau %s ou plus, hors faux positifs)",
        len(alerts),
        todo["retained"],
        min_level,
    )
    if todo["unmapped"]:
        log.warning(
            "%d comptes sans correspondance dans la table, ignorés",
            len(todo["unmapped"]),
        )
        if dry_run:
            # Pour compléter la table : les comptes, jamais d'adresse.
            # %r : un nom de compte vient du Manager, il ne doit pas pouvoir
            # glisser un retour à la ligne dans le journal.
            for account in sorted(todo["unmapped"]):
                log.info("  sans correspondance : %r", account)

    failures = 0
    for threat, group in sorted(todo["by_threat"].items()):
        body = trigger_body(threat, group, module)
        if len(group["addresses"]) > MAX_RECIPIENTS:
            log.warning(
                "%s : %d personnes, seules les %d premières sont envoyées",
                threat,
                len(group["addresses"]),
                MAX_RECIPIENTS,
            )
        if dry_run:
            log.info(
                "[DRY-RUN] %s : %d personnes seraient signalées à Humanix",
                threat,
                len(body["logins"]),
            )
            continue
        try:
            response = requests.post(
                f"{humanix_base}/api/integrations/edr-trigger",
                json=body,
                headers={"Authorization": f"Bearer {humanix_key}"},
                timeout=30,
            )
        except requests.RequestException as exc:
            log.error("%s : Humanix injoignable : %s", threat, error_label(exc))
            failures += 1
            continue
        if response.status_code not in (200, 202):
            log.error("%s : Humanix a répondu %s", threat, response.status_code)
            failures += 1
            continue
        try:
            data = response.json()
        except ValueError:
            data = {}
        counts = data.get("recipients") if isinstance(data, dict) else None
        counts = counts if isinstance(counts, dict) else {}
        # Le statut tel que Humanix le rend : « no_match » ou
        # « no_recipients » ne sont pas des succès à annoncer.
        log.info(
            "%s : Humanix répond %s, %s personnes reconnues, %s assignées",
            threat,
            data.get("status") if isinstance(data, dict) else None,
            counts.get("matched"),
            counts.get("assigned"),
        )
    return 1 if failures else 0


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Alertes HarfangLab EDR -> formation Humanix"
    )
    sub = parser.add_subparsers(dest="action", required=True)
    p_pull = sub.add_parser("pull", help="lit les alertes et signale les personnes")
    p_pull.add_argument("--hours", type=int, default=24)
    p_pull.add_argument("--min-level", choices=LEVELS, default="high")
    p_pull.add_argument(
        "--dry-run",
        action="store_true",
        help="lit les alertes, n'appelle pas Humanix",
    )
    args = parser.parse_args(argv)
    if args.hours <= 0:
        parser.error("--hours : un nombre d'heures positif")
    return pull_alerts_to_humanix(args.hours, args.min_level, args.dry_run)


if __name__ == "__main__":
    sys.exit(main())
