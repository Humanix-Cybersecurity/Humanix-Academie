#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du pont GLPI, sans dépendance à installer ni appel réseau :

    python3 -m unittest discover -s connectors/glpi -p 'test_*.py'

`requests` est remplacé par une doublure avant le chargement du script :
rien ne part vers un GLPI. Les webhooks d'essai sont ceux que le produit
émet (lib/webhooks/glpi-exemples.json, signés par lib/webhooks/glpi.test.ts
avec le vrai code du produit). Ce pont n'a été essayé contre aucune
instance GLPI réelle.

Ce que ces tests tiennent :
  - l'échelle d'urgence de GLPI (5 très haute … 1 très basse), lue dans
    src/CommonITILObject.php : un signalement part en urgence haute ;
  - rien de ce que porte le message signalé (sujet, expéditeur : c'est le
    courriel d'un attaquant) n'est lu comme du HTML dans le ticket ;
  - un webhook non signé, trop gros ou mal formé ne crée aucun ticket.
"""
from __future__ import annotations

import contextlib
import hashlib
import hmac
import importlib.util
import io
import json
import logging
import os
import pathlib
import re
import sys
import threading
import types
import unittest
import urllib.error
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_glpi_bridge.py"
EXAMPLES = HERE.parent.parent / "lib" / "webhooks" / "glpi-exemples.json"

# Les seules balises que le pont écrit lui-même dans un ticket.
OWN_TAGS = {"p", "/p", "strong", "/strong", "pre", "/pre"}
RE_TAG = re.compile(r"<\s*(/?[a-zA-Z][a-zA-Z0-9]*)")


class FakeResponse:
    def __init__(self, status_code: int, data=None, text: str = ""):
        self.status_code = status_code
        self._data = data
        self.text = text or json.dumps(data)

    def json(self):
        if isinstance(self._data, Exception):
            raise self._data
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise FakeRequests.RequestException(f"code {self.status_code}")


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : joue GLPI, enregistre les appels."""

    class RequestException(Exception):
        pass

    def __init__(self):
        super().__init__("requests")
        self.calls: list[dict] = []
        self.session_answer: object = FakeResponse(200, {"session_token": "s-1"})
        self.ticket_answer: object = FakeResponse(201, {"id": 4242, "message": ""})

    def get(self, url, headers=None, timeout=None):
        self.calls.append({"method": "GET", "url": url, "headers": headers})
        if url.endswith("/initSession"):
            if isinstance(self.session_answer, Exception):
                raise self.session_answer
            return self.session_answer
        return FakeResponse(200, True)

    def post(self, url, json=None, headers=None, timeout=None):
        self.calls.append(
            {"method": "POST", "url": url, "json": json, "headers": headers}
        )
        if isinstance(self.ticket_answer, Exception):
            raise self.ticket_answer
        return self.ticket_answer

    def tickets(self) -> list[dict]:
        return [c["json"]["input"] for c in self.calls if c["method"] == "POST"]


ENV = {
    "HUMANIX_WEBHOOK_SECRET": "x",
    "GLPI_BASE_URL": "https://glpi.entreprise.example/",
    "GLPI_USER_TOKEN": "jeton-utilisateur-d-essai",
}


def load_bridge(fake: FakeRequests, env: dict[str, str] | None = None):
    """Charge le script avec la doublure de requests et l'environnement donné."""
    for key in list(os.environ):
        if key.startswith(("GLPI_", "HUMANIX_")):
            del os.environ[key]
    os.environ.update(ENV if env is None else env)
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("humanix_glpi_bridge", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.dont_write_bytecode = True
    spec.loader.exec_module(module)
    logging.getLogger("humanix-glpi").setLevel(logging.CRITICAL)
    return module


def examples() -> dict:
    return json.loads(EXAMPLES.read_text(encoding="utf-8"))


def tags_of(html_text: str) -> set[str]:
    return {m.group(1).lower() for m in RE_TAG.finditer(html_text)}


class Urgency(unittest.TestCase):
    """L'échelle de GLPI : 5 très haute, 4 haute, 3 moyenne, 2 basse."""

    def setUp(self):
        self.bridge = load_bridge(FakeRequests())
        self.data = examples()

    def test_the_scale_is_the_one_glpi_documents(self):
        b = self.bridge
        self.assertEqual(
            (b.URGENCY_HIGH, b.URGENCY_MEDIUM, b.URGENCY_LOW), (4, 3, 2)
        )
        self.assertEqual(self.data["echelle_glpi"]["4"], "Haute")
        self.assertEqual(self.data["echelle_glpi"]["2"], "Basse")

    def test_each_event_gets_the_announced_level(self):
        for ex in self.data["evenements"]:
            with self.subTest(ex["nom"]):
                payload = json.loads(ex["corps"])
                title, _content, urgency = self.bridge.event_to_ticket(
                    ex["event"], payload
                )
                self.assertEqual(urgency, ex["urgence"])
                self.assertEqual(
                    self.data["echelle_glpi"][str(urgency)], ex["niveau"]
                )
                self.assertEqual(title, ex["titre"])

    def test_a_report_is_more_urgent_than_an_export(self):
        by_event = {e["event"]: e["urgence"] for e in self.data["evenements"]}
        self.assertGreater(
            by_event["phishing.reported"], by_event["phishing.campaign_completed"]
        )
        self.assertGreater(
            by_event["phishing.campaign_completed"], by_event["evidence.exported"]
        )

    def test_readme_and_page_announce_the_same_numbers(self):
        readme = (HERE / "README.md").read_text(encoding="utf-8")
        self.assertIn("Haute (4)", readme)
        self.assertIn("Moyenne (3)", readme)
        self.assertIn("Basse (2)", readme)
        self.assertNotIn("Haute (2)", readme)
        self.assertNotIn("Basse (4)", readme)


class NothingFromTheMessageIsMarkup(unittest.TestCase):
    """Sujet et expéditeur sont ceux du courriel d'un attaquant."""

    def setUp(self):
        self.bridge = load_bridge(FakeRequests())
        self.data = examples()

    def test_only_the_bridge_own_tags_reach_the_ticket(self):
        for ex in self.data["evenements"]:
            with self.subTest(ex["nom"]):
                _title, content, _urgency = self.bridge.event_to_ticket(
                    ex["event"], json.loads(ex["corps"])
                )
                self.assertLessEqual(tags_of(content), OWN_TAGS)
                for interdit in ex["jamais_dans_le_contenu"]:
                    self.assertNotIn(interdit, content)

    def test_the_hostile_subject_is_kept_readable(self):
        ex = next(
            e for e in self.data["evenements"] if "HTML" in e["nom"]
        )
        _title, content, _urgency = self.bridge.event_to_ticket(
            ex["event"], json.loads(ex["corps"])
        )
        self.assertIn("&lt;img src=x onerror=alert(1)&gt;", content)
        self.assertIn("Facture &amp; relance", content)
        self.assertIn("&lt;script&gt;alert(2)&lt;/script&gt;", content)
        self.assertIn("&quot;Support&quot;", content)

    def test_every_field_of_every_event_is_escaped(self):
        piege = "<u>x</u>&\"'"
        # Champs places dans le CONTENU (du HTML) : echappes.
        in_content = {
            "phishing.reported": ["fromAddress", "subject", "source"],
            "evidence.exported": ["framework", "format"],
        }
        for event, fields in in_content.items():
            for field in fields:
                with self.subTest(f"{event} {field}"):
                    payload = {"tenantId": "t", "data": {field: piege}}
                    _t, content, _u = self.bridge.event_to_ticket(event, payload)
                    self.assertNotIn("<u>", content)
                    self.assertIn("&lt;u&gt;x&lt;/u&gt;&amp;", content)
        # Champs places dans le TITRE seulement : c'est du texte, que GLPI
        # echappe lui-meme ; ils ne doivent pas apparaitre dans le contenu.
        in_title = {
            "phishing.reported": "userName",
            "phishing.campaign_completed": "campaignTitle",
        }
        for event, field in in_title.items():
            with self.subTest(f"{event} {field} (titre)"):
                payload = {"tenantId": "t", "data": {field: piege}}
                title, content, _u = self.bridge.event_to_ticket(event, payload)
                self.assertIn(piege, title)
                self.assertNotIn("<u>", content)
                self.assertNotIn("&lt;u&gt;", content)
        _t, content, _u = self.bridge.event_to_ticket(
            "phishing.reported", {"tenantId": piege, "data": {}}
        )
        self.assertNotIn("<u>", content)

    def test_numbers_that_are_not_numbers_do_not_break_the_ticket(self):
        payload = {
            "tenantId": "t",
            "data": {
                "campaignTitle": "c",
                "sentTo": "<b>42</b>",
                "clicked": None,
                "reported": {"a": 1},
                "reportRate": "beaucoup",
            },
        }
        _t, content, urgency = self.bridge.event_to_ticket(
            "phishing.campaign_completed", payload
        )
        self.assertEqual(urgency, 3)
        self.assertNotIn("<b>", content)
        self.assertLessEqual(tags_of(content), OWN_TAGS)

    def test_a_payload_that_is_not_an_object_is_handled(self):
        for payload in ([], "x", None, 3):
            with self.subTest(repr(payload)):
                _t, content, urgency = self.bridge.event_to_ticket("x", payload)
                self.assertEqual(urgency, 2)
                self.assertLessEqual(tags_of(content), OWN_TAGS)


class GlpiCalls(unittest.TestCase):
    """Ce qui part vers GLPI : les appels que documente apirest.md."""

    def test_app_token_is_optional(self):
        fake = FakeRequests()
        bridge = load_bridge(fake)
        client = bridge.GlpiClient()
        client.init_session()
        client.create_ticket("t", "<p>c</p>", urgency=4)
        client.kill_session()
        for call in fake.calls:
            self.assertNotIn("App-Token", call["headers"])
        self.assertEqual(
            fake.calls[0]["headers"]["Authorization"],
            "user_token jeton-utilisateur-d-essai",
        )
        self.assertEqual(
            fake.calls[0]["url"],
            "https://glpi.entreprise.example/apirest.php/initSession",
        )

    def test_app_token_is_sent_when_set(self):
        fake = FakeRequests()
        bridge = load_bridge(fake, {**ENV, "GLPI_APP_TOKEN": "jeton-app"})
        client = bridge.GlpiClient()
        client.init_session()
        client.create_ticket("t", "<p>c</p>")
        client.kill_session()
        self.assertEqual(
            [c["headers"].get("App-Token") for c in fake.calls],
            ["jeton-app", "jeton-app", "jeton-app"],
        )

    def test_ticket_body_is_the_documented_one(self):
        fake = FakeRequests()
        bridge = load_bridge(fake, {**ENV, "GLPI_ENTITY_ID": "7"})
        client = bridge.GlpiClient()
        client.init_session()
        ticket_id = client.create_ticket("T" * 300, "<p>c</p>", urgency=4)
        self.assertEqual(ticket_id, 4242)
        post = [c for c in fake.calls if c["method"] == "POST"][0]
        self.assertEqual(
            post["url"], "https://glpi.entreprise.example/apirest.php/Ticket"
        )
        self.assertEqual(post["headers"]["Session-Token"], "s-1")
        self.assertEqual(post["headers"]["Content-Type"], "application/json")
        self.assertEqual(
            post["json"],
            {
                "input": {
                    "name": "T" * 250,
                    "content": "<p>c</p>",
                    "type": 1,
                    "urgency": 4,
                    "entities_id": 7,
                }
            },
        )

    def test_category_is_set_by_its_id_and_never_by_an_unknown_field(self):
        fake = FakeRequests()
        bridge = load_bridge(fake, {**ENV, "GLPI_ITIL_CATEGORY_ID": "12"})
        client = bridge.GlpiClient()
        client.init_session()
        client.create_ticket("t", "<p>c</p>")
        self.assertEqual(fake.tickets()[0]["itilcategories_id"], 12)
        self.assertNotIn("itilcategories_completename", fake.tickets()[0])
        self.assertNotIn(
            "itilcategories_completename", SCRIPT.read_text(encoding="utf-8")
        )

    def test_a_category_that_is_not_a_number_stops_the_start(self):
        with self.assertRaises(SystemExit):
            load_bridge(
                FakeRequests(), {**ENV, "GLPI_ITIL_CATEGORY_ID": "Sécurité"}
            ).GlpiClient()

    def test_a_refusal_from_glpi_gives_no_ticket(self):
        fake = FakeRequests()
        fake.ticket_answer = FakeResponse(400, ["ERROR_GLPI_ADD", "refus"])
        bridge = load_bridge(fake)
        client = bridge.GlpiClient()
        client.init_session()
        self.assertIsNone(client.create_ticket("t", "<p>c</p>"))

    def test_user_token_is_required(self):
        with self.assertRaises(SystemExit):
            load_bridge(
                FakeRequests(),
                {k: v for k, v in ENV.items() if k != "GLPI_USER_TOKEN"},
            ).GlpiClient()


class Server(unittest.TestCase):
    """Le serveur, de bout en bout, sur un port libre de la boucle locale."""

    def setUp(self):
        self.fake = FakeRequests()
        self.bridge = load_bridge(self.fake)
        self.data = examples()
        self.secret = self.data["secret"]
        self.server = self.bridge.make_server(
            "127.0.0.1", 0, self.secret, self.bridge.GlpiClient()
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def post(self, body: bytes, signature: str | None, path: str = "/webhook",
             headers: dict | None = None):
        request = urllib.request.Request(self.url + path, data=body, method="POST")
        request.add_header("Content-Type", "application/json")
        if signature is not None:
            request.add_header("x-humanix-signature", signature)
        for key, value in (headers or {}).items():
            request.add_header(key, value)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                return response.status, json.loads(response.read() or b"null")
        except urllib.error.HTTPError as error:
            return error.code, None

    def sign(self, body: bytes) -> str:
        return hmac.new(self.secret.encode(), body, hashlib.sha256).hexdigest()

    def test_each_signed_example_opens_one_ticket(self):
        for ex in self.data["evenements"]:
            with self.subTest(ex["nom"]):
                self.fake.calls.clear()
                status, answer = self.post(ex["corps"].encode("utf-8"), ex["signature"])
                self.assertEqual((status, answer), (202, {"ok": True, "ticket_id": 4242}))
                tickets = self.fake.tickets()
                self.assertEqual(len(tickets), 1)
                self.assertEqual(tickets[0]["urgency"], ex["urgence"])
                self.assertEqual(tickets[0]["name"], ex["titre"][:250])
                self.assertLessEqual(tags_of(tickets[0]["content"]), OWN_TAGS)
                # La session ouverte est refermée.
                self.assertTrue(self.fake.calls[-1]["url"].endswith("/killSession"))

    def test_the_signature_of_the_examples_is_the_one_the_bridge_checks(self):
        for ex in self.data["evenements"]:
            self.assertTrue(
                self.bridge.verify_signature(
                    ex["corps"].encode("utf-8"), ex["signature"], self.secret
                )
            )

    def test_no_ticket_without_a_valid_signature(self):
        body = self.data["evenements"][0]["corps"].encode("utf-8")
        for signature in (None, "", "0" * 64, self.sign(body + b" "), "é"):
            with self.subTest(repr(signature)):
                status, _ = self.post(body, signature)
                self.assertEqual(status, 401)
        self.assertEqual(self.fake.calls, [])

    def test_a_body_too_large_is_refused_before_it_is_read(self):
        status, _ = self.post(
            b"{}", "x", headers={"Content-Length": str(self.bridge.MAX_BODY_BYTES + 1)}
        )
        self.assertEqual(status, 413)
        self.assertEqual(self.fake.calls, [])

    def test_a_signed_body_that_is_not_an_object_is_refused(self):
        for body in (b"[]", b'"x"', b"3", b"{", b"\xff\xfe"):
            with self.subTest(repr(body)):
                status, _ = self.post(body, self.sign(body))
                self.assertEqual(status, 400)
        self.assertEqual(self.fake.calls, [])

    def test_only_the_webhook_path_answers(self):
        body = b"{}"
        status, _ = self.post(body, self.sign(body), path="/autre")
        self.assertEqual(status, 404)
        self.assertEqual(self.fake.calls, [])

    def test_glpi_down_gives_502_and_not_a_crash(self):
        body = self.data["evenements"][0]["corps"].encode("utf-8")
        self.fake.session_answer = FakeRequests.RequestException("injoignable")
        status, _ = self.post(body, self.sign(body))
        self.assertEqual(status, 502)
        self.fake.session_answer = FakeResponse(401, ["ERROR_GLPI_LOGIN_USER_TOKEN"])
        status, _ = self.post(body, self.sign(body))
        self.assertEqual(status, 502)
        self.fake.session_answer = FakeResponse(200, {"session_token": "s-1"})
        self.fake.ticket_answer = FakeRequests.RequestException("coupure")
        status, _ = self.post(body, self.sign(body))
        self.assertEqual(status, 502)
        # Le pont repond encore apres ces pannes.
        self.fake.ticket_answer = FakeResponse(201, {"id": 7})
        status, answer = self.post(body, self.sign(body))
        self.assertEqual((status, answer), (202, {"ok": True, "ticket_id": 7}))


if __name__ == "__main__":
    with contextlib.redirect_stderr(io.StringIO()):
        unittest.main(verbosity=2)
