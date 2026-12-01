#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du connecteur Lucca, sans dépendance à installer ni appel réseau :

    python3 -B -m unittest discover -s connectors/lucca -p 'test_*.py'

`requests` est remplacé par une doublure avant le chargement du script :
rien ne part vers Lucca ni vers Humanix. Les personnes d'essai ont la forme
que documente Lucca pour `GET /api/v3/users` (developers.luccasoftware.com,
lu le 2026-12-01) : réponse `{"data": {"items": [...]}}`, départ lu dans
`dtContractEnd`, anciens salariés rendus seulement avec
`formerEmployees=true`, mille personnes par page au plus. Ce connecteur n'a
été essayé contre aucun compte Lucca réel.

Ce que ces tests tiennent : une personne partie est désactivée dans Humanix
(c'est la promesse du connecteur), personne n'est créé sans adresse ni
avant son arrivée, et une erreur de lecture ne se transforme jamais en
création de compte.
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
from datetime import date

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_lucca_connector.py"
EXAMPLES = HERE.parent.parent / "lib" / "scim" / "lucca-exemples.json"
EXT = "urn:humanix:scim:schemas:extension:User:1.0"
TODAY = date(2026, 12, 1)


class FakeResponse:
    def __init__(self, status_code: int, data=None, headers=None):
        self.status_code = status_code
        self._data = data
        self.headers = headers or {}
        self.text = json.dumps(data)

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise FakeRequests.RequestException(f"code {self.status_code}")


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : joue Lucca et les routes SCIM de Humanix."""

    class RequestException(Exception):
        pass

    def __init__(self, people=None, accounts=None):
        super().__init__("requests")
        self.people: list[dict] = list(people or [])
        # Comptes Humanix, par adresse : la ressource SCIM rendue par GET.
        self.accounts: dict[str, dict] = {a["userName"]: a for a in (accounts or [])}
        self.calls: list[dict] = []
        self.lucca_answers: list[FakeResponse] = []  # réponses forcées, dans l'ordre
        self.lookup_answers: list[FakeResponse] = []
        self.write_answers: list[FakeResponse] = []

    # --- helpers de lecture des appels ---
    def of(self, method: str, part: str = "") -> list[dict]:
        return [c for c in self.calls if c["method"] == method and part in c["url"]]

    def writes(self) -> list[dict]:
        return [c for c in self.calls if c["method"] in ("POST", "PATCH", "PUT", "DELETE")]

    # --- API de requests ---
    def get(self, url, params=None, headers=None, timeout=None):
        self.calls.append({"method": "GET", "url": url, "params": params, "headers": headers})
        if url.endswith("/api/v3/users"):
            if self.lucca_answers:
                return self.lucca_answers.pop(0)
            offset, limit = (int(x) for x in params["paging"].split(","))
            return FakeResponse(200, {"data": {"items": self.people[offset : offset + limit]}})
        if url.endswith("/scim/v2/Users"):
            if self.lookup_answers:
                return self.lookup_answers.pop(0)
            wanted = params["filter"].split('"')[1]
            found = self.accounts.get(wanted)
            return FakeResponse(200, {"Resources": [found] if found else []})
        raise AssertionError(f"GET inattendu : {url}")

    def post(self, url, json=None, headers=None, timeout=None):
        self.calls.append({"method": "POST", "url": url, "json": json, "headers": headers})
        if self.write_answers:
            return self.write_answers.pop(0)
        return FakeResponse(201, {"id": "nouveau"})

    def patch(self, url, json=None, headers=None, timeout=None):
        self.calls.append({"method": "PATCH", "url": url, "json": json, "headers": headers})
        if self.write_answers:
            return self.write_answers.pop(0)
        return FakeResponse(200, {"id": url.rsplit("/", 1)[-1]})


ENV = {
    "LUCCA_BASE_URL": "https://essai.ilucca.example/",
    "LUCCA_API_KEY": "cle-lucca-d-essai",
    "HUMANIX_BASE_URL": "https://espace.humanix.example/",
    "HUMANIX_API_KEY": "hxa_cle_d_essai",
}


def load(fake: FakeRequests, env: dict[str, str] | None = None):
    for key in list(os.environ):
        if key.startswith(("LUCCA_", "HUMANIX_")):
            del os.environ[key]
    os.environ.update(ENV if env is None else env)
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("humanix_lucca_connector", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    logging.getLogger("humanix-lucca").setLevel(logging.CRITICAL)
    module.time.sleep = lambda seconds: module.SLEPT.append(seconds)
    module.SLEPT = []
    return module


def person(n: int, **over) -> dict:
    base = {
        "id": n,
        "login": f"p{n}",
        "mail": f"p{n}@entreprise.example",
        "firstName": "Camille",
        "lastName": f"Martin{n}",
        "department": {"id": 3, "name": "Comptabilité"},
        "dtContractStart": "2024-01-08T00:00:00",
        "dtContractEnd": None,
    }
    base.update(over)
    return base


def account(n: int, **over) -> dict:
    base = {
        "id": f"u{n}",
        "userName": f"p{n}@entreprise.example",
        "displayName": f"Camille Martin{n}",
        "active": True,
        EXT: {"role": "LEARNER", "service": "Comptabilité"},
    }
    base.update(over)
    return base


def run(fake: FakeRequests, *args: str, today: date = TODAY) -> tuple[int, dict]:
    connector = load(fake)
    stats: dict = {}
    code = connector.main(list(args), today=today, stats_out=stats)
    return code, stats


def ops_of(call: dict) -> list[dict]:
    return call["json"]["Operations"]


class LuccaRequest(unittest.TestCase):
    """La requête que documente Lucca."""

    def test_no_isactive_and_former_employees_included(self):
        fake = FakeRequests([person(1)], [account(1)])
        run(fake)
        call = fake.of("GET", "/api/v3/users")[0]
        self.assertEqual(call["url"], "https://essai.ilucca.example/api/v3/users")
        self.assertEqual(
            call["headers"], {"Authorization": "lucca application=cle-lucca-d-essai"}
        )
        self.assertNotIn("isActive", call["params"])
        self.assertNotIn("isActive", call["params"]["fields"])
        self.assertEqual(call["params"]["formerEmployees"], "true")
        self.assertEqual(call["params"]["paging"], "0,1000")
        for field in ("mail", "firstName", "lastName", "dtContractStart", "dtContractEnd"):
            self.assertIn(field, call["params"]["fields"])

    def test_every_page_is_read(self):
        people = [person(n) for n in range(2300)]
        fake = FakeRequests(people, [account(n) for n in range(2300)])
        code, stats = run(fake)
        self.assertEqual(
            [c["params"]["paging"] for c in fake.of("GET", "/api/v3/users")],
            ["0,1000", "1000,1000", "2000,1000"],
        )
        self.assertEqual(stats["lus"], 2300)
        self.assertEqual(code, 0)

    def test_a_refused_key_stops_with_a_clear_message(self):
        fake = FakeRequests()
        fake.lucca_answers = [FakeResponse(401, {})]
        with self.assertRaises(SystemExit) as stop:
            run(fake)
        self.assertIn("Lucca", str(stop.exception))
        self.assertEqual(fake.writes(), [])

    def test_too_many_requests_waits_then_retries(self):
        fake = FakeRequests([person(1)], [account(1)])
        fake.lucca_answers = [FakeResponse(429, {}, {"Retry-After": "7"})]
        connector = load(fake)
        self.assertEqual(connector.main([], today=TODAY, stats_out={}), 0)
        self.assertEqual(connector.SLEPT, [7])
        self.assertEqual(len(fake.of("GET", "/api/v3/users")), 2)


class Departure(unittest.TestCase):
    """La promesse du connecteur : au départ, le compte est désactivé."""

    def test_a_departed_person_is_deactivated(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2026-11-30T00:00:00")], [account(1)]
        )
        code, stats = run(fake)
        patch = fake.of("PATCH")[0]
        self.assertEqual(
            patch["url"], "https://espace.humanix.example/scim/v2/Users/u1"
        )
        self.assertEqual(
            patch["json"],
            {
                "schemas": ["urn:ietf:params:scim:api:messages:2.0:PatchOp"],
                "Operations": [{"op": "replace", "path": "active", "value": False}],
            },
        )
        self.assertEqual(patch["headers"]["Authorization"], "Bearer hxa_cle_d_essai")
        self.assertEqual((code, stats["desactives"]), (0, 1))

    def test_the_last_day_is_still_a_day_of_work(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2026-12-01T00:00:00")], [account(1)]
        )
        _code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual(stats["inchanges"], 1)

    def test_a_departed_person_without_account_is_not_created(self):
        fake = FakeRequests([person(1, dtContractEnd="2025-06-30T00:00:00")])
        _code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual(stats["ignores"], 1)

    def test_an_already_inactive_account_is_left_alone(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2025-06-30T00:00:00")],
            [account(1, active=False)],
        )
        _code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual(stats["inchanges"], 1)

    def test_a_rehired_person_is_reactivated(self):
        fake = FakeRequests([person(1)], [account(1, active=False)])
        _code, stats = run(fake)
        self.assertEqual(
            ops_of(fake.of("PATCH")[0]),
            [{"op": "replace", "path": "active", "value": True}],
        )
        self.assertEqual(stats["reactives"], 1)

    def test_an_unreadable_end_date_changes_nothing(self):
        fake = FakeRequests([person(1, dtContractEnd="bientôt")], [account(1)])
        code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual((code, stats["echecs"]), (1, 1))

    def test_accounts_lucca_does_not_return_are_never_touched(self):
        fake = FakeRequests([person(1)], [account(1), account(2), account(3)])
        run(fake)
        # Aucune liste des comptes Humanix n'est demandée : seulement la
        # recherche de la personne que Lucca a rendue.
        lookups = fake.of("GET", "/scim/v2/Users")
        self.assertEqual(
            [c["params"] for c in lookups],
            [{"filter": 'userName eq "p1@entreprise.example"'}],
        )
        self.assertEqual(fake.writes(), [])


class Arrival(unittest.TestCase):
    def test_a_new_person_gets_an_account(self):
        fake = FakeRequests([person(1)])
        code, stats = run(fake)
        post = fake.of("POST")[0]
        self.assertEqual(post["url"], "https://espace.humanix.example/scim/v2/Users")
        self.assertEqual(
            post["json"],
            {
                "schemas": [
                    "urn:ietf:params:scim:schemas:core:2.0:User",
                    EXT,
                ],
                "userName": "p1@entreprise.example",
                "displayName": "Camille Martin1",
                "name": {"givenName": "Camille", "familyName": "Martin1"},
                "emails": [
                    {"value": "p1@entreprise.example", "primary": True, "type": "work"}
                ],
                "active": True,
                EXT: {"role": "LEARNER", "service": "Comptabilité"},
            },
        )
        self.assertEqual((code, stats["crees"]), (0, 1))

    def test_nobody_is_created_before_the_first_day(self):
        fake = FakeRequests([person(1, dtContractStart="2026-12-02T00:00:00")])
        _code, stats = run(fake)
        self.assertEqual(fake.calls[1:], [])  # Lucca seulement, pas même une recherche
        self.assertEqual(stats["ignores"], 1)

    def test_nobody_is_created_without_an_address(self):
        for mail in (None, "", "   ", "pas-une-adresse", 'a"b@entreprise.example'):
            with self.subTest(repr(mail)):
                fake = FakeRequests([person(1, mail=mail)])
                _code, stats = run(fake)
                self.assertEqual(fake.calls[1:], [])
                self.assertEqual(stats["ignores"], 1)
        self.assertNotIn("@example.com", SCRIPT.read_text(encoding="utf-8"))

    def test_the_address_is_compared_in_lower_case(self):
        fake = FakeRequests([person(1, mail="P1@Entreprise.Example")], [account(1)])
        _code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual(stats["inchanges"], 1)


class Update(unittest.TestCase):
    def test_name_and_service_follow_lucca(self):
        fake = FakeRequests(
            [person(1, lastName="Bernard", department={"id": 9, "name": "Direction"})],
            [account(1)],
        )
        _code, stats = run(fake)
        self.assertEqual(
            ops_of(fake.of("PATCH")[0]),
            [
                {"op": "replace", "path": "displayName", "value": "Camille Bernard"},
                {"op": "replace", "path": f"{EXT}:service", "value": "Direction"},
            ],
        )
        self.assertEqual(stats["mis_a_jour"], 1)

    def test_nothing_is_written_when_nothing_changed(self):
        fake = FakeRequests([person(n) for n in range(5)], [account(n) for n in range(5)])
        _code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual(stats["inchanges"], 5)

    def test_the_role_is_never_sent_on_update(self):
        fake = FakeRequests(
            [person(1, lastName="Bernard")],
            [account(1, **{EXT: {"role": "ADMIN", "service": "Comptabilité"}})],
        )
        run(fake)
        for op in ops_of(fake.of("PATCH")[0]):
            self.assertNotIn("role", op["path"])

    def test_a_missing_department_does_not_erase_the_service(self):
        fake = FakeRequests([person(1, department=None)], [account(1)])
        run(fake)
        self.assertEqual(fake.writes(), [])


class Errors(unittest.TestCase):
    """Une erreur de lecture ne devient jamais une création de compte."""

    def test_a_failed_lookup_creates_nothing(self):
        for status in (401, 403, 500, 502):
            with self.subTest(status):
                fake = FakeRequests([person(1)], [account(1)])
                fake.lookup_answers = [FakeResponse(status, {})]
                code, stats = run(fake)
                self.assertEqual(fake.writes(), [])
                self.assertEqual((code, stats["echecs"]), (1, 1))

    def test_our_own_rate_limit_is_waited_out(self):
        fake = FakeRequests([person(1)], [account(1)])
        fake.lookup_answers = [FakeResponse(429, {}, {"Retry-After": "3"})]
        connector = load(fake)
        self.assertEqual(connector.main([], today=TODAY, stats_out={}), 0)
        self.assertEqual(connector.SLEPT, [3])
        self.assertEqual(fake.writes(), [])

    def test_a_rate_limit_that_lasts_is_a_failure_not_a_creation(self):
        fake = FakeRequests([person(1)], [account(1)])
        fake.lookup_answers = [FakeResponse(429, {}, {"Retry-After": "1"})] * 10
        code, stats = run(fake)
        self.assertEqual(fake.writes(), [])
        self.assertEqual((code, stats["echecs"]), (1, 1))

    def test_a_refused_write_is_counted(self):
        fake = FakeRequests([person(1, dtContractEnd="2026-01-01T00:00:00")], [account(1)])
        fake.write_answers = [FakeResponse(403, {"detail": "This API key is read-only."})]
        code, stats = run(fake)
        self.assertEqual((code, stats["echecs"], stats["desactives"]), (1, 1, 0))

    def test_the_run_goes_on_after_a_failure(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2026-01-01T00:00:00"), person(2)], [account(1)]
        )
        fake.write_answers = [FakeResponse(500, {})]
        code, stats = run(fake)
        self.assertEqual(len(fake.of("POST")), 1)
        self.assertEqual((code, stats["echecs"], stats["crees"]), (1, 1, 1))

    def test_dry_run_writes_nothing(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2026-01-01T00:00:00"), person(2)], [account(1)]
        )
        code, stats = run(fake, "--dry-run")
        self.assertEqual(fake.writes(), [])
        self.assertEqual((code, stats["desactives"], stats["crees"]), (0, 1, 1))

    def test_no_address_and_no_key_in_the_logs(self):
        fake = FakeRequests(
            [person(1, dtContractEnd="2026-01-01T00:00:00"), person(2)], [account(1)]
        )
        connector = load(fake)
        logging.getLogger("humanix-lucca").setLevel(logging.DEBUG)
        with self.assertLogs("humanix-lucca", level="DEBUG") as captured:
            connector.main([], today=TODAY, stats_out={})
        text = "\n".join(captured.output)
        self.assertNotIn("@entreprise.example", text)
        self.assertNotIn("hxa_cle_d_essai", text)
        self.assertNotIn("cle-lucca-d-essai", text)


class SharedExamples(unittest.TestCase):
    """Les corps que la suite du produit passe aux vraies routes SCIM."""

    def test_the_connector_sends_exactly_the_shared_bodies(self):
        ex = json.loads(EXAMPLES.read_text(encoding="utf-8"))
        for case in ex["cas"]:
            with self.subTest(case["nom"]):
                fake = FakeRequests([case["lucca"]], case["comptes_humanix"])
                run(fake, today=date.fromisoformat(ex["aujourd_hui"]))
                sent = [
                    {"methode": c["method"], "corps": c["json"]} for c in fake.writes()
                ]
                self.assertEqual(sent, case["envoye"])


class Texts(unittest.TestCase):
    def setUp(self):
        self.readme = (HERE / "README.md").read_text(encoding="utf-8")
        self.env = (HERE / ".env.sample").read_text(encoding="utf-8")
        self.script = SCRIPT.read_text(encoding="utf-8")

    def test_isactive_is_gone_everywhere(self):
        for text in (self.readme, self.env, self.script):
            self.assertNotIn("isActive", text)

    def test_they_say_it_was_never_tried_on_a_real_account(self):
        self.assertIn("essayé contre aucun compte Lucca réel", self.readme)
        self.assertIn("essayé contre aucun compte Lucca réel", self.script)

    def test_the_plan_is_pro(self):
        for text in (self.readme, self.script):
            self.assertNotIn("Essentielle", text)


if __name__ == "__main__":
    unittest.main(verbosity=2)
