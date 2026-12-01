#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
humanix-antiphishing-bridge
===========================

Récepteur HTTP. Il reçoit le signalement d'un message malveillant (qui l'a
reçu, de qui, avec quel objet) et demande à Humanix Académie de pousser la
formation correspondante à ses destinataires, par la route
POST /api/integrations/edr-trigger (cf. docs/BOUCLE-FERMEE.md).

CE QUE CE SCRIPT EST, ET CE QU'IL N'EST PAS

    C'est un récepteur générique : son format d'entrée est défini ici, pas
    par un éditeur. Ni Mailinblack ni Vade ne documentent publiquement de
    webhook sortant qui le produirait (centres d'aide, notes de version et
    guide d'administration lus le 1er décembre 2026). Vade for M365
    documente une API de journaux que le client interroge ; Mailinblack
    annonce une API dont la documentation est réservée à ses clients.

    Il faut donc un relais entre le filtre de messagerie et ce récepteur :
    une relève de cette API, une règle de SIEM ou de SOAR, un script. Ce
    relais n'est pas fourni, et ce pont n'a pas été essayé avec un compte
    Mailinblack ou Vade réel.

ENTRÉE

    POST /webhook/<source>        <source> : lettres, chiffres, - et _
    Authorization: Bearer <BRIDGE_TOKEN>
    Content-Type: application/json

    {
      "recipients": ["a@entreprise.example"],   obligatoire, 500 au plus
      "subject": "Votre facture",               facultatif
      "from": "compta@fournisseur.example",     facultatif (ou "sender")
      "verdict": "phishing",                    facultatif (ou "category")
      "id": "identifiant-cote-source"           facultatif
    }

    "recipients" accepte aussi des objets {"email": "..."}. Sans verdict,
    le signalement est tenu pour un hameçonnage : c'est ce que ce pont
    relaie. Un même "id" n'est traité qu'une fois par Humanix.

CE QUI PART VERS HUMANIX

    Les adresses des destinataires, l'expéditeur, l'objet et le verdict.
    Ni le corps du message ni ses pièces jointes : le pont ne les reçoit
    pas. Aucune saison n'est suggérée : Humanix la choisit d'après le
    verdict et l'objet (lib/threat-modules.ts). Pour en imposer une,
    HUMANIX_TRIGGER_MODULE reçoit son slug ; une saison inconnue ou non
    publiée est ignorée par Humanix, qui reprend alors son propre choix.

RÉPONSES

    202  Humanix a traité le signalement. Le corps reprend son statut
         (assigned, already_done, all_throttled, no_match, no_recipients,
         dry_run), la saison choisie et ses compteurs. Jamais d'adresse.
    204  aucune adresse exploitable dans le signalement
    400  corps illisible          401  jeton absent ou faux
    404  chemin inconnu           413  corps de plus de 256 Kio
    422  plus de 500 destinataires
    502  Humanix a refusé le signalement ou n'a pas répondu

Pré-requis :
    - une clé API Humanix (offre Pro ou supérieure) ;
    - un jeton partagé avec le relais, BRIDGE_TOKEN, de 32 caractères au
      moins (par exemple : openssl rand -hex 32).

Licence : MIT.

Lancement :
    pip install -r requirements.txt
    cp .env.sample .env        # puis renseigner les trois valeurs
    set -a && . ./.env && set +a
    python humanix_antiphishing_bridge.py
"""
from __future__ import annotations

import hmac
import json
import logging
import os
import re
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer

try:
    import requests
except ImportError:
    print("ERREUR : 'requests' requis. pip install requests", file=sys.stderr)
    sys.exit(2)

logging.basicConfig(
    level=os.environ.get("LOG_LEVEL", "INFO"),
    format="%(asctime)s [%(levelname)s] %(message)s",
)
log = logging.getLogger("humanix-antiphishing")

# Bornes : celles de la route pour les destinataires et les textes, et une
# taille de corps qui laisse passer 500 adresses sans accepter n'importe quoi.
MAX_BODY_BYTES = 256 * 1024
MAX_RECIPIENTS = 500
MIN_TOKEN_LENGTH = 32
DEFAULT_VERDICT = "phishing"

RE_PATH = re.compile(r"^/webhook/([a-z0-9_-]{1,40})$")
RE_EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
RE_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{1,79}$")


def must_env(key: str) -> str:
    value = os.environ.get(key)
    if not value:
        raise SystemExit(f"Variable d'environnement manquante : {key}")
    return value


def bridge_token() -> str:
    """Le jeton que le relais doit présenter. Refuse un jeton trop court."""
    token = must_env("BRIDGE_TOKEN")
    if len(token) < MIN_TOKEN_LENGTH:
        raise SystemExit(
            f"BRIDGE_TOKEN : {MIN_TOKEN_LENGTH} caractères au moins "
            "(par exemple : openssl rand -hex 32)"
        )
    return token


def forced_module() -> str | None:
    """La saison que l'organisation impose, si elle en impose une."""
    slug = os.environ.get("HUMANIX_TRIGGER_MODULE", "").strip()
    if not slug:
        return None
    if not RE_SLUG.match(slug):
        raise SystemExit("HUMANIX_TRIGGER_MODULE : un slug de saison attendu")
    return slug


def token_ok(header: str | None, expected: str) -> bool:
    """Compare en temps constant l'en-tête Authorization au jeton attendu."""
    if not header or not header.startswith("Bearer "):
        return False
    return hmac.compare_digest(
        header[len("Bearer ") :].strip().encode("utf-8"),
        expected.encode("utf-8"),
    )


# ---------------------------------------------------------------------------
# Du signalement reçu au corps que la route attend. Aucun appel réseau ici.
# ---------------------------------------------------------------------------
def _text(payload: dict, keys: tuple[str, ...], limit: int) -> str | None:
    for key in keys:
        value = payload.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()[:limit]
    return None


def recipients_of(payload: dict) -> list[str]:
    """Adresses distinctes, en minuscules, dans l'ordre reçu."""
    raw = payload.get("recipients")
    seen: list[str] = []
    for item in raw if isinstance(raw, list) else []:
        if isinstance(item, dict):
            item = item.get("email")
        if not isinstance(item, str):
            continue
        address = item.strip().lower()
        if RE_EMAIL.match(address) and address not in seen:
            seen.append(address)
    return seen


def normalize(
    source: str,
    payload: dict,
    dry_run: bool = False,
    trigger_module: str | None = None,
) -> dict:
    """
    Corps de POST /api/integrations/edr-trigger pour ce signalement.

    L'objet, l'expéditeur et le verdict vont dans LEURS champs : la route
    cite l'objet dans le message aux destinataires et ne cite jamais
    l'expéditeur, ce qu'elle ne peut pas faire s'ils sont noyés dans
    `reason`. Pas de `trigger_module` par défaut : le choix de la saison
    est celui de Humanix, qui connaît son catalogue.
    """
    verdict = _text(payload, ("verdict", "category"), 80) or DEFAULT_VERDICT
    body = {
        "source": source,
        "logins": recipients_of(payload),
        "reason": f"Message signalé par {source} : {verdict}",
        "verdict": verdict,
        "subject": _text(payload, ("subject",), 500),
        "from_address": _text(payload, ("from", "sender"), 320),
        "external_id": _text(payload, ("id",), 200),
        "trigger_module": trigger_module,
        "dry_run": True if dry_run else None,
    }
    return {key: value for key, value in body.items() if value is not None}


# ---------------------------------------------------------------------------
# Appel de Humanix
# ---------------------------------------------------------------------------
def push_to_humanix(body: dict) -> tuple[int, dict]:
    """Envoie le signalement. Rend le code HTTP et le corps JSON reçu."""
    base = must_env("HUMANIX_BASE_URL").rstrip("/")
    api_key = must_env("HUMANIX_API_KEY")
    response = requests.post(
        f"{base}/api/integrations/edr-trigger",
        json=body,
        headers={"Authorization": f"Bearer {api_key}"},
        timeout=30,
    )
    try:
        data = response.json()
    except ValueError:
        data = {}
    return response.status_code, data if isinstance(data, dict) else {}


def summary(data: dict) -> dict:
    """Ce que le pont rend au relais : statut, saison, compteurs."""
    saison = data.get("saison")
    counts = data.get("recipients")
    return {
        "status": data.get("status"),
        "saison": saison.get("slug") if isinstance(saison, dict) else None,
        "recipients": counts if isinstance(counts, dict) else {},
    }


# ---------------------------------------------------------------------------
# Serveur HTTP
# ---------------------------------------------------------------------------
class WebhookHandler(BaseHTTPRequestHandler):
    server_version = "humanix-antiphishing-bridge"
    # L'en-tête Server ne dit pas quelle version de Python tourne.
    sys_version = ""
    # Une connexion qui n'envoie rien est fermée au bout de 15 secondes.
    timeout = 15

    def log_message(self, format: str, *args) -> None:  # pragma: no cover
        log.info("%s - %s", self.address_string(), format % args)

    def _reply(self, status: int, data: dict | None = None) -> None:
        payload = b"" if data is None else json.dumps(data).encode("utf-8")
        self.send_response(status)
        if data is not None:
            self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self) -> None:
        # Le jeton d'abord : sans lui on ne lit rien et on ne dit rien.
        expected = getattr(self.server, "bridge_token", "")
        if not expected or not token_ok(self.headers.get("Authorization"), expected):
            self._reply(401, {"error": "unauthorized"})
            return

        match = RE_PATH.match(self.path)
        if not match:
            self._reply(404, {"error": "not_found"})
            return

        try:
            length = int(self.headers.get("Content-Length", ""))
        except ValueError:
            self._reply(400, {"error": "content_length_required"})
            return
        if length < 0 or length > MAX_BODY_BYTES:
            self._reply(413, {"error": "body_too_large"})
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._reply(400, {"error": "invalid_json"})
            return
        if not isinstance(payload, dict):
            self._reply(400, {"error": "invalid_body"})
            return

        body = normalize(
            match.group(1),
            payload,
            getattr(self.server, "dry_run", False),
            getattr(self.server, "trigger_module", None),
        )
        if not body["logins"]:
            self._reply(204)
            return
        if len(body["logins"]) > MAX_RECIPIENTS:
            self._reply(
                422, {"error": "too_many_recipients", "max": MAX_RECIPIENTS}
            )
            return

        try:
            status, data = push_to_humanix(body)
        except requests.RequestException as exc:
            log.warning("Humanix injoignable : %s", type(exc).__name__)
            self._reply(502, {"error": "humanix_unreachable"})
            return
        if status not in (200, 202):
            log.warning("Humanix a refusé le signalement : code %s", status)
            self._reply(502, {"error": "humanix_refused", "status": status})
            return

        result = summary(data)
        # Des compteurs, jamais d'adresse : ce journal peut être lu par
        # d'autres que ceux qui ont le droit de savoir qui a reçu quoi.
        counts = result["recipients"]
        log.info(
            "Humanix : %s, saison %s, %s destinataires reçus, %s reconnus, %s assignés",
            result["status"],
            result["saison"],
            counts.get("requested"),
            counts.get("matched"),
            counts.get("assigned"),
        )
        self._reply(202, result)


def make_server(
    host: str,
    port: int,
    token: str,
    dry_run: bool,
    trigger_module: str | None = None,
) -> HTTPServer:
    server = HTTPServer((host, port), WebhookHandler)
    server.bridge_token = token  # type: ignore[attr-defined]
    server.dry_run = dry_run  # type: ignore[attr-defined]
    server.trigger_module = trigger_module  # type: ignore[attr-defined]
    return server


def main() -> int:
    # Tout ce qui manque se dit au démarrage, pas au premier signalement.
    token = bridge_token()
    must_env("HUMANIX_BASE_URL")
    must_env("HUMANIX_API_KEY")
    module = forced_module()
    dry_run = os.environ.get("DRY_RUN", "").strip().lower() in ("1", "true", "yes")
    port = int(os.environ.get("PORT", "8081"))
    # Par défaut le pont n'écoute que la machine : il se place derrière un
    # proxy HTTPS. HOST=0.0.0.0 l'expose, à vos risques.
    host = os.environ.get("HOST", "127.0.0.1")
    log.info(
        "humanix-antiphishing-bridge écoute sur %s:%d%s",
        host,
        port,
        " (DRY_RUN : Humanix calcule sans rien assigner)" if dry_run else "",
    )
    make_server(host, port, token, dry_run, module).serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
