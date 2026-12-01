#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
humanix-glpi-bridge
===================

Microservice HTTP qui réceptionne les webhooks Humanix et crée des tickets
GLPI via l'API REST officielle.

Logique :
    Humanix webhook ----[HMAC-SHA256]----> /webhook (ce serveur)
                                              |
                                              v
                                     POST /apirest.php/Ticket
                                     (GLPI)

Cas d'usage typique :
    - phishing.reported : une personne signale un message suspect → ticket
      GLPI d'urgence haute, "[Humanix] Phishing signalé par …"
    - phishing.campaign_completed : ticket de synthèse de la campagne
    - evidence.exported : (optionnel) ticket d'audit, urgence basse

Le ticket est créé dans l'entité GLPI_ENTITY_ID (une entité cloisonne une
organisation, ce n'est pas une file) et, si GLPI_ITIL_CATEGORY_ID est
renseigné, dans cette catégorie. Le pont ne pose ni groupe ni technicien.

Urgence : l'échelle de GLPI (src/CommonITILObject.php, getUrgencyName) est
5 très haute, 4 haute, 3 moyenne, 2 basse, 1 très basse.

Sécurité : le sujet et l'expéditeur d'un message signalé sont ceux du
courriel d'un attaquant. Tout ce qui vient du webhook est échappé avant
d'entrer dans le contenu du ticket, que GLPI lit comme du HTML.

Pré-requis :
    - GLPI 10.x avec l'API REST activée (Configuration > Générale > API,
      "Activer l'API Rest") et "Activer la connexion avec un jeton externe".
      À partir de GLPI 11, apirest.php est l'"API legacy", à activer à part.
    - Un compte technique GLPI et son jeton d'API (Mes préférences >
      Clefs d'accès distant > Jeton d'API)
    - Facultatif : le jeton d'application du client de l'API, s'il en a un

Ce pont a été écrit d'après la documentation de l'API (apirest.md) et le
code de GLPI ; il n'a été essayé contre aucune instance réelle.

Licence : MIT.

Lancement :
    pip install -r requirements.txt
    cp .env.sample .env
    python humanix_glpi_bridge.py
    # Ecoute sur 0.0.0.0:8080 par defaut

Réponses du pont :
    202  ticket créé              400  corps illisible ou qui n'est pas un objet
    401  signature absente/fausse 404  autre chemin que /webhook
    413  corps de plus de 256 Kio 502  GLPI injoignable ou ticket refusé
"""
from __future__ import annotations

import hashlib
import hmac
import html
import json
import logging
import os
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
log = logging.getLogger("humanix-glpi")


# Echelle d'urgence de GLPI (getUrgencyName) : 5 tres haute ... 1 tres basse.
URGENCY_HIGH = 4
URGENCY_MEDIUM = 3
URGENCY_LOW = 2

# Un webhook Humanix pese quelques kilo-octets. Le corps est borne AVANT
# d'etre lu : le pont est expose, et la signature ne se verifie qu'apres.
MAX_BODY_BYTES = 256 * 1024


def must_env(key: str) -> str:
    value = os.environ.get(key)
    if not value:
        raise SystemExit(f"Variable d'environnement manquante : {key}")
    return value


def optional_int_env(key: str) -> int | None:
    value = os.environ.get(key, "").strip()
    if not value:
        return None
    try:
        return int(value)
    except ValueError:
        raise SystemExit(f"{key} doit etre un identifiant numerique : {value!r}")


# ---------------------------------------------------------------------------
# Verification HMAC
# ---------------------------------------------------------------------------
def verify_signature(raw: bytes, signature: str, secret: str) -> bool:
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    # compare_digest refuse une chaine non ASCII : on compare des octets.
    return hmac.compare_digest(expected.encode(), signature.encode("utf-8"))


# ---------------------------------------------------------------------------
# GLPI client
# ---------------------------------------------------------------------------
class GlpiClient:
    """Client minimal pour l'API REST GLPI 10.x."""

    def __init__(self) -> None:
        self.base = must_env("GLPI_BASE_URL").rstrip("/")
        # Le jeton d'application est celui d'un "client de l'API" ; GLPI le
        # dit facultatif (apirest.md). On ne l'envoie que s'il est renseigne.
        self.app_token = os.environ.get("GLPI_APP_TOKEN", "").strip()
        self.user_token = must_env("GLPI_USER_TOKEN")
        self.entity_id = optional_int_env("GLPI_ENTITY_ID") or 0
        self.category_id = optional_int_env("GLPI_ITIL_CATEGORY_ID")
        self.session_token: str | None = None

    def _app_header(self) -> dict[str, str]:
        return {"App-Token": self.app_token} if self.app_token else {}

    def init_session(self) -> None:
        r = requests.get(
            f"{self.base}/apirest.php/initSession",
            headers={
                **self._app_header(),
                "Authorization": f"user_token {self.user_token}",
            },
            timeout=15,
        )
        r.raise_for_status()
        self.session_token = r.json()["session_token"]

    def kill_session(self) -> None:
        if not self.session_token:
            return
        try:
            requests.get(
                f"{self.base}/apirest.php/killSession",
                headers=self._headers(),
                timeout=10,
            )
        except requests.RequestException:
            # Fermeture au mieux : si GLPI est injoignable, la session
            # expirera d'elle-meme cote serveur. Pas de raison de propager
            # l'erreur pendant un nettoyage.
            pass
        finally:
            self.session_token = None

    def _headers(self) -> dict[str, str]:
        return {
            **self._app_header(),
            "Session-Token": self.session_token or "",
            "Content-Type": "application/json",
        }

    def create_ticket(
        self,
        title: str,
        content: str,
        urgency: int = URGENCY_MEDIUM,
    ) -> int | None:
        """Crée un ticket GLPI. Retourne l'ID, ou None en cas d'erreur."""
        fields: dict[str, object] = {
            "name": title[:250],
            "content": content,
            "type": 1,  # 1 = incident, 2 = demande
            "urgency": urgency,
            "entities_id": self.entity_id,
        }
        if self.category_id is not None:
            fields["itilcategories_id"] = self.category_id
        payload = {"input": fields}

        r = requests.post(
            f"{self.base}/apirest.php/Ticket",
            json=payload,
            headers=self._headers(),
            timeout=20,
        )
        if r.status_code in (200, 201):
            data = r.json()
            return data.get("id") if isinstance(data, dict) else None
        log.warning("GLPI ticket create FAIL %s : %s", r.status_code, r.text[:200])
        return None


# ---------------------------------------------------------------------------
# Routing event Humanix -> ticket GLPI
# ---------------------------------------------------------------------------
def esc(value: object, default: str = "n/a") -> str:
    """Texte venu du webhook, rendu inerte avant d'entrer dans du HTML."""
    if value is None or value == "":
        return default
    return html.escape(str(value), quote=True)


def count(value: object) -> int:
    """Un compteur du webhook ; 0 s'il n'est pas un nombre."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0
    return int(value)


def rate(value: object) -> str:
    """Un taux entre 0 et 1, en pourcentage ; "n/a" s'il n'est pas un nombre."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "n/a"
    return f"{value * 100:.1f} %"


def event_to_ticket(event: str, payload: object) -> tuple[str, str, int]:
    """Retourne (titre, contenu HTML, urgence GLPI).

    Le titre est du texte : GLPI l'echappe. Le contenu est du HTML : chaque
    valeur venue du webhook y passe par esc().
    """
    envelope = payload if isinstance(payload, dict) else {}
    data = envelope.get("data")
    if not isinstance(data, dict):
        data = {}
    tenant = esc(envelope.get("tenantId"), "?")

    if event == "phishing.reported":
        return (
            f"[Humanix] Phishing signalé par {data.get('userName') or 'utilisateur'}",
            f"<p><strong>Tenant</strong> : {tenant}</p>"
            f"<p><strong>Source</strong> : {esc(data.get('source'), 'inconnue')}</p>"
            f"<p><strong>Expéditeur</strong> : {esc(data.get('fromAddress'))}</p>"
            f"<p><strong>Sujet</strong> : {esc(data.get('subject'))}</p>"
            f"<p>Message signalé via Humanix Académie. À analyser.</p>",
            URGENCY_HIGH,
        )

    if event == "phishing.campaign_completed":
        return (
            f"[Humanix] Campagne phishing terminée - {data.get('campaignTitle') or ''}",
            f"<p><strong>Tenant</strong> : {tenant}</p>"
            f"<p><strong>Envois</strong> : {count(data.get('sentTo'))}</p>"
            f"<p><strong>Cliqué</strong> : {count(data.get('clicked'))}</p>"
            f"<p><strong>Signalé</strong> : {count(data.get('reported'))}</p>"
            f"<p><strong>Taux de signalement</strong> : {rate(data.get('reportRate'))}</p>",
            URGENCY_MEDIUM,
        )

    if event == "evidence.exported":
        return (
            f"[Humanix] Bundle GRC exporté - {data.get('framework') or ''}",
            f"<p><strong>Tenant</strong> : {tenant}</p>"
            f"<p><strong>Framework</strong> : {esc(data.get('framework'))}</p>"
            f"<p><strong>Format</strong> : {esc(data.get('format'))}</p>"
            f"<p><strong>Contrôles évalués</strong> : {count(data.get('controls_count'))}</p>"
            f"<p>Pour audit interne / conformité périodique.</p>",
            URGENCY_LOW,
        )

    # Evenement que le pont ne connait pas : le corps, echappe, urgence basse.
    raw = json.dumps(payload, indent=2, ensure_ascii=False)[:2000]
    return (
        f"[Humanix] Event {event}",
        f"<pre>{html.escape(raw, quote=True)}</pre>",
        URGENCY_LOW,
    )


# ---------------------------------------------------------------------------
# Serveur HTTP
# ---------------------------------------------------------------------------
class WebhookHandler(BaseHTTPRequestHandler):
    secret: str = ""
    glpi: GlpiClient | None = None

    def log_message(self, format: str, *args) -> None:  # pragma: no cover
        log.info("%s - %s", self.address_string(), format % args)

    def do_POST(self) -> None:
        if self.path != "/webhook":
            self.send_error(404)
            return

        try:
            length = int(self.headers.get("content-length", "0"))
        except ValueError:
            self.send_error(400, "Invalid Content-Length")
            return
        if length < 0 or length > MAX_BODY_BYTES:
            self.send_error(413, "Body too large")
            return
        raw = self.rfile.read(length)

        signature = self.headers.get("x-humanix-signature") or ""
        if not verify_signature(raw, signature, self.secret):
            log.warning("Signature HMAC invalide depuis %s", self.address_string())
            self.send_error(401, "Invalid signature")
            return

        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_error(400, "Invalid JSON")
            return
        if not isinstance(payload, dict):
            self.send_error(400, "JSON object expected")
            return

        event = str(
            payload.get("event") or self.headers.get("x-humanix-event") or "unknown"
        )
        title, content, urgency = event_to_ticket(event, payload)

        ticket_id = None
        try:
            self.glpi.init_session()  # type: ignore
            ticket_id = self.glpi.create_ticket(  # type: ignore
                title, content, urgency=urgency
            )
        except (requests.RequestException, KeyError, TypeError, ValueError) as error:
            # GLPI injoignable, jeton refuse, reponse sans session_token.
            log.warning("GLPI indisponible : %s", type(error).__name__)
        finally:
            self.glpi.kill_session()  # type: ignore

        if ticket_id:
            log.info("Ticket GLPI #%s cree pour event=%s", ticket_id, event)
            self.send_response(202)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "ticket_id": ticket_id}).encode())
        else:
            self.send_error(502, "GLPI ticket creation failed")


def make_server(host: str, port: int, secret: str, glpi: GlpiClient) -> HTTPServer:
    """Le serveur du pont, pret a servir. Une classe par serveur : deux ponts
    dans le meme processus (les tests) ne partagent ni secret ni client."""

    class Handler(WebhookHandler):
        pass

    Handler.secret = secret
    Handler.glpi = glpi
    return HTTPServer((host, port), Handler)


def main() -> int:
    secret = must_env("HUMANIX_WEBHOOK_SECRET")
    port = int(os.environ.get("PORT", "8080"))
    host = os.environ.get("HOST", "0.0.0.0")

    log.info("humanix-glpi-bridge up on %s:%d", host, port)
    make_server(host, port, secret, GlpiClient()).serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
