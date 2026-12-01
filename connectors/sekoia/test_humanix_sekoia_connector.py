#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du connecteur Sekoia, sans dépendance à installer ni appel réseau :

    python3 -B -m unittest discover -s connectors/sekoia -p 'test_*.py'

`requests` est remplacé par une doublure avant le chargement du script :
rien ne part vers Sekoia ni vers Humanix. L'export d'essai est celui que
le produit rend (lib/sekoia-exemples.json, recalculé par lib/sekoia.test.ts
avec le vrai formateur). Ce connecteur n'a été essayé contre aucun intake
réel.

Ce que ces tests tiennent : le corps envoyé à `/batch` est celui que
documente l'éditeur, `{"intake_key": …, "jsons": ["ligne", …]}`, et le
connecteur ne compte comme reçu que ce que l'intake accuse (`event_ids`).
"""
from __future__ import annotations

import importlib.util
import json
import logging
import os
import pathlib
import sys
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_sekoia_connector.py"
EXAMPLES = HERE.parent.parent / "lib" / "sekoia-exemples.json"


class FakeResponse:
    def __init__(self, status_code: int, data=None, text: str | None = None):
        self.status_code = status_code
        self._data = data
        self.text = text if text is not None else json.dumps(data)

    def json(self):
        if isinstance(self._data, Exception):
            raise self._data
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise FakeRequests.RequestException(f"code {self.status_code}")


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : joue Humanix et l'intake, enregistre tout."""

    class RequestException(Exception):
        pass

    def __init__(self, export: str = ""):
        super().__init__("requests")
        self.export = export
        self.gets: list[dict] = []
        self.posts: list[dict] = []
        # Par defaut l'intake accuse reception de chaque evenement.
        self.answer = None

    def get(self, url, params=None, headers=None, timeout=None):
        self.gets.append({"url": url, "params": params, "headers": headers})
        return FakeResponse(200, None, self.export)

    def post(self, url, json=None, headers=None, timeout=None):
        self.posts.append({"url": url, "json": json, "headers": headers})
        if isinstance(self.answer, Exception):
            raise self.answer
        if self.answer is not None:
            return self.answer
        return FakeResponse(
            200, {"event_ids": [f"id-{i}" for i in range(len(json["jsons"]))]}
        )


ENV = {
    "HUMANIX_BASE_URL": "https://espace.humanix.example/",
    "HUMANIX_API_KEY": "hxa_cle_d_essai",
    "SEKOIA_INTAKE_KEY": "cle-d-intake-d-essai",
}


def load(fake: FakeRequests, env: dict[str, str] | None = None):
    for key in list(os.environ):
        if key.startswith(("SEKOIA_", "HUMANIX_")):
            del os.environ[key]
    os.environ.update(ENV if env is None else env)
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("humanix_sekoia_connector", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    logging.getLogger("humanix-sekoia").setLevel(logging.CRITICAL)
    return module


def examples() -> dict:
    return json.loads(EXAMPLES.read_text(encoding="utf-8"))


class Body(unittest.TestCase):
    """Le corps documente : {"intake_key": …, "jsons": ["ligne", …]}."""

    def setUp(self):
        self.ex = examples()
        self.fake = FakeRequests(self.ex["export_cef"])
        self.connector = load(self.fake)

    def test_the_product_export_is_sent_as_documented(self):
        cef = self.connector.fetch_humanix_cef("NIS2")
        success, failure = self.connector.push_to_sekoia(cef, dry_run=False)
        self.assertEqual((success, failure), (3, 0))
        self.assertEqual(len(self.fake.posts), 1)
        self.assertEqual(self.fake.posts[0]["json"], self.ex["envoye"])

    def test_events_are_strings_under_jsons(self):
        self.connector.push_to_sekoia(self.ex["export_cef"], dry_run=False)
        body = self.fake.posts[0]["json"]
        self.assertEqual(sorted(body), ["intake_key", "jsons"])
        self.assertTrue(all(isinstance(e, str) for e in body["jsons"]))
        self.assertTrue(all(e.startswith("CEF:0|Humanix|") for e in body["jsons"]))
        self.assertNotIn("jsonevent", SCRIPT.read_text(encoding="utf-8"))

    def test_blank_lines_are_not_events(self):
        self.connector.push_to_sekoia("a\n\n  \nb\n", dry_run=False)
        self.assertEqual(self.fake.posts[0]["json"]["jsons"], ["a", "b"])

    def test_an_empty_export_sends_nothing(self):
        self.assertEqual(self.connector.push_to_sekoia("\n", dry_run=False), (0, 0))
        self.assertEqual(self.fake.posts, [])

    def test_batches_of_fifty(self):
        lines = "\n".join(f"ligne {i}" for i in range(120))
        self.assertEqual(self.connector.push_to_sekoia(lines, dry_run=False), (120, 0))
        self.assertEqual(
            [len(p["json"]["jsons"]) for p in self.fake.posts], [50, 50, 20]
        )

    def test_dry_run_posts_nothing(self):
        self.assertEqual(
            self.connector.push_to_sekoia(self.ex["export_cef"], dry_run=True), (3, 0)
        )
        self.assertEqual(self.fake.posts, [])


class Url(unittest.TestCase):
    def test_default_is_the_fra1_host(self):
        fake = FakeRequests()
        load(fake).push_to_sekoia("a", dry_run=False)
        self.assertEqual(fake.posts[0]["url"], "https://intake.sekoia.io/batch")

    def test_another_region_gives_its_full_base(self):
        fake = FakeRequests()
        base = "https://intake.fra2.sekoia.io/api/v1/intake-http/"
        load(fake, {**ENV, "SEKOIA_INTAKE_URL": base}).push_to_sekoia("a", dry_run=False)
        self.assertEqual(
            fake.posts[0]["url"],
            "https://intake.fra2.sekoia.io/api/v1/intake-http/batch",
        )

    def test_the_export_is_asked_in_cef_with_the_key(self):
        fake = FakeRequests("x")
        load(fake).fetch_humanix_cef("NIS2")
        self.assertEqual(
            fake.gets[0],
            {
                "url": "https://espace.humanix.example/api/v1/evidence-export",
                "params": {"framework": "NIS2", "format": "sentinel-cef-v1"},
                "headers": {"Authorization": "Bearer hxa_cle_d_essai"},
            },
        )


class Counting(unittest.TestCase):
    """N'est compte comme recu que ce que l'intake accuse."""

    def push(self, answer, lines="a\nb\n"):
        fake = FakeRequests()
        fake.answer = answer
        return load(fake).push_to_sekoia(lines, dry_run=False)

    def test_every_event_acknowledged(self):
        self.assertEqual(self.push(FakeResponse(200, {"event_ids": ["1", "2"]})), (2, 0))

    def test_a_partly_rejected_batch_is_not_a_success(self):
        self.assertEqual(self.push(FakeResponse(200, {"event_ids": ["1"]})), (1, 1))

    def test_an_answer_without_event_ids_is_not_a_success(self):
        for answer in (
            FakeResponse(200, {}),
            FakeResponse(200, {"event_ids": "oui"}),
            FakeResponse(200, ["1", "2"]),
            FakeResponse(200, ValueError("pas du JSON"), "OK"),
            FakeResponse(202, None, ""),
        ):
            with self.subTest(answer.text):
                self.assertEqual(self.push(answer), (0, 2))

    def test_more_ids_than_events_does_not_overcount(self):
        self.assertEqual(
            self.push(FakeResponse(200, {"event_ids": ["1", "2", "3"]})), (2, 0)
        )

    def test_a_refusal_is_a_failure(self):
        for code in (400, 401, 403, 413, 500):
            with self.subTest(code):
                self.assertEqual(self.push(FakeResponse(code, {"message": "non"})), (0, 2))

    def test_a_network_error_is_a_failure(self):
        self.assertEqual(self.push(FakeRequests.RequestException("coupure")), (0, 2))

    def test_the_intake_key_never_reaches_the_logs(self):
        fake = FakeRequests()
        fake.answer = FakeResponse(403, {"message": "cle-d-intake-d-essai refusee"})
        connector = load(fake)
        log = logging.getLogger("humanix-sekoia")
        log.setLevel(logging.DEBUG)
        with self.assertLogs("humanix-sekoia", level="DEBUG") as captured:
            connector.push_to_sekoia("a", dry_run=False)
        self.assertNotIn("cle-d-intake-d-essai", "\n".join(captured.output))


class Texts(unittest.TestCase):
    """README et .env.sample disent ce que la documentation de l'editeur dit."""

    def setUp(self):
        self.readme = (HERE / "README.md").read_text(encoding="utf-8")
        self.env = (HERE / ".env.sample").read_text(encoding="utf-8")
        self.script = SCRIPT.read_text(encoding="utf-8")

    def test_no_label_the_vendor_does_not_use(self):
        for text in (self.readme, self.env, self.script):
            self.assertNotIn("Add Intake", text)
            self.assertNotIn("ArcSight CEF", text)
            self.assertNotIn("(UUID)", text)

    def test_the_key_is_not_shown_as_a_uuid(self):
        self.assertNotIn("00000000-0000-0000-0000-000000000000", self.env)
        self.assertIn("Copy intake key", self.readme)

    def test_other_regions_are_documented(self):
        self.assertIn("/api/v1/intake-http", self.readme)
        self.assertIn("/api/v1/intake-http", self.env)

    def test_they_say_it_was_never_tried_on_a_real_intake(self):
        self.assertIn("essayé contre aucun intake réel", self.readme)


if __name__ == "__main__":
    unittest.main(verbosity=2)
