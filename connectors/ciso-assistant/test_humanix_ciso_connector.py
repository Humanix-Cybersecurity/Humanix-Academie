#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du connecteur, sans dépendance à installer ni appel réseau :

    python3 -m unittest discover -s connectors/ciso-assistant -p 'test_*.py'

`requests` et `urllib3` sont remplacés par des doublures avant le chargement
du script : rien ne part vers CISO Assistant ni vers Humanix. La doublure de
CISO Assistant répond d'après la lecture du code amont (dépôt
intuitem/ciso-assistant-community) : une requête sans le bon jeton reçoit
401, et la route /api/iam/login/ n'existe pas, comme depuis la version
3.18.3. Aucune réponse ne vient d'une instance réelle, contre laquelle ce
script n'a pas été essayé depuis le passage au jeton.

Ce que ces tests tiennent :
  - le script se connecte par jeton d'accès personnel (CISO_TOKEN), envoyé
    tel quel, et ne lit plus ni compte ni mot de passe ;
  - un jeton refusé arrête le script avec un message qui dit quoi faire ;
  - le jeton n'est écrit dans aucun journal, même quand CISO Assistant le
    recopie dans une réponse d'erreur ;
  - le score est écrit en pourcentage entier, ou « non mesuré » ;
  - l'offre citée est celle qui ouvre l'API.
"""
from __future__ import annotations

import importlib.util
import io
import logging
import os
import pathlib
import re
import secrets
import sys
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_ciso_connector.py"
# Les offres du produit. Absent d'une copie du seul dossier.
PLANS = HERE.parent.parent / "lib" / "plans.ts"

MODULE_NAME = "ciso_under_test"
FOLDER_NAME = "Humanix Académie"
MASK = "[jeton masqué]"


class FakeResponse:
    def __init__(self, status_code: int, data=None, text: str | None = None):
        self.status_code = status_code
        self._data = data
        self.text = text if text is not None else repr(data)
        self.headers: dict[str, str] = {}

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise FakeRequests.HTTPError(f"{self.status_code} pour l'adresse demandée")


class FakeSession:
    """Doublure de requests.Session : ce que le script envoie à CISO Assistant."""

    def __init__(self, module: "FakeRequests"):
        self.module = module
        self.headers: dict[str, str] = {}

    def get(self, url, params=None, timeout=None, verify=None):
        return self.module.ciso("GET", url, self.headers, params=params)

    def post(self, url, json=None, timeout=None, verify=None):
        return self.module.ciso("POST", url, self.headers, body=json)

    def patch(self, url, json=None, timeout=None, verify=None):
        return self.module.ciso("PATCH", url, self.headers, body=json)


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : sert l'export Humanix, joue CISO Assistant."""

    class HTTPError(Exception):
        pass

    def __init__(self, accepted_token: str):
        super().__init__("requests")
        self.accepted_token = accepted_token
        self.humanix_calls: list[dict] = []
        self.humanix_status = 200
        self.bundle = {
            "tenant": {"name": "Entreprise Exemple"},
            "framework": {"ref": "NIS2"},
            "summary": {
                "total_controls": 3,
                "compliant": 1,
                "assessed_controls": 2,
            },
            "evidences": [
                {
                    "control_ref": "21.2.g",
                    "control_name": "Sensibilisation",
                    "status": "compliant",
                    "score": 0.73,
                    "artifacts": [{"type": "link", "url": "/admin/conformite"}],
                },
                {
                    "control_ref": "21.2.b",
                    "control_name": "Gestion des incidents",
                    "status": "partial",
                    "score": 0.5,
                    "artifacts": [],
                },
                {
                    "control_ref": "21.2.i",
                    "control_name": "Ressources humaines",
                    "status": "not_assessed",
                    "artifacts": [],
                },
            ],
        }
        self.ciso_calls: list[dict] = []
        self.folders: list[dict] = []
        self.evidences: list[dict] = []
        # Réponses forcées : (méthode, fragment d'adresse, réponse).
        self.forced: list[tuple[str, str, FakeResponse]] = []

    def Session(self):  # noqa: N802 - le nom est celui de requests
        return FakeSession(self)

    def get(self, url, params=None, headers=None, timeout=None, verify=None):
        self.humanix_calls.append({"url": url, "params": params, "headers": headers})
        return FakeResponse(self.humanix_status, self.bundle)

    def ciso(self, method, url, headers, params=None, body=None):
        self.ciso_calls.append(
            {
                "method": method,
                "url": url,
                "headers": dict(headers),
                "params": params,
                "json": body,
            }
        )
        for forced_method, fragment, response in self.forced:
            if forced_method == method and fragment in url:
                return response
        if "/api/iam/login/" in url:
            return FakeResponse(404, text="<h1>Not Found</h1>")
        if headers.get("Authorization") != f"Token {self.accepted_token}":
            return FakeResponse(401, {"detail": "Invalid token."})
        if url.endswith("/api/folders/"):
            if method == "GET":
                return FakeResponse(200, {"count": len(self.folders), "results": self.folders})
            folder = {"id": "dossier-1", **body}
            self.folders.append(folder)
            return FakeResponse(201, folder)
        if url.endswith("/api/evidences/"):
            if method == "GET":
                return FakeResponse(200, {"count": len(self.evidences), "results": self.evidences})
            evidence = {"id": f"preuve-{len(self.evidences) + 1}", **body}
            self.evidences.append(evidence)
            return FakeResponse(201, evidence)
        found = re.search(r"/api/evidences/([^/]+)/$", url)
        if found and method == "PATCH":
            for evidence in self.evidences:
                if evidence["id"] == found.group(1):
                    evidence.update(body)
                    return FakeResponse(200, evidence)
        return FakeResponse(404, text="<h1>Not Found</h1>")


def fake_urllib3() -> types.ModuleType:
    module = types.ModuleType("urllib3")
    module.exceptions = types.SimpleNamespace(InsecureRequestWarning=Warning)
    module.disable_warnings = lambda *args, **kwargs: None
    return module


def load_connector(fake: FakeRequests):
    sys.modules["requests"] = fake
    sys.modules["urllib3"] = fake_urllib3()
    spec = importlib.util.spec_from_file_location(MODULE_NAME, SCRIPT)
    module = importlib.util.module_from_spec(spec)
    # Le script déclare une dataclass : elle cherche son module par son nom.
    sys.modules[MODULE_NAME] = module
    spec.loader.exec_module(module)
    return module


class WithConnector(unittest.TestCase):
    def setUp(self):
        self.saved_env = dict(os.environ)
        # Valeurs d'essai tirées au hasard : aucun secret n'est écrit ici.
        self.token = secrets.token_hex(32)
        for old in ("CISO_USERNAME", "CISO_PASSWORD", "CISO_VERIFY_SSL", "LOG_LEVEL"):
            os.environ.pop(old, None)
        os.environ.update(
            {
                "HUMANIX_BASE_URL": "https://essai.humanix.example/",
                "HUMANIX_API_KEY": "hxa_" + secrets.token_hex(8),
                "CISO_BASE_URL": "https://ciso.entreprise.example/",
                "CISO_TOKEN": self.token,
            }
        )
        self.fake = FakeRequests(self.token)
        self.cc = load_connector(self.fake)
        # Tout ce que le script journalise est gardé pour être relu.
        self.journal = io.StringIO()
        self.handler = logging.StreamHandler(self.journal)
        self.logger = logging.getLogger("humanix-ciso")
        self.saved_logging = (self.logger.level, self.logger.propagate)
        self.logger.addHandler(self.handler)
        self.logger.setLevel(logging.DEBUG)
        self.logger.propagate = False

    def tearDown(self):
        self.logger.removeHandler(self.handler)
        self.logger.setLevel(self.saved_logging[0])
        self.logger.propagate = self.saved_logging[1]
        os.environ.clear()
        os.environ.update(self.saved_env)
        for name in ("requests", "urllib3", MODULE_NAME):
            sys.modules.pop(name, None)

    def run_sync(self, *args: str) -> int:
        return self.cc.main(["--framework", "NIS2", *args])

    def written(self, method: str) -> list[dict]:
        return [c for c in self.fake.ciso_calls if c["method"] == method]


class Jeton(WithConnector):
    def test_le_jeton_part_tel_quel_dans_chaque_appel(self):
        self.assertEqual(self.run_sync(), 0)
        self.assertGreaterEqual(len(self.fake.ciso_calls), 5)
        for call in self.fake.ciso_calls:
            self.assertEqual(
                call["headers"].get("Authorization"), f"Token {self.token}", call["url"]
            )
        # Le premier appel est déjà un appel authentifié de l'API.
        first = self.fake.ciso_calls[0]
        self.assertEqual(
            (first["method"], first["url"]),
            ("GET", "https://ciso.entreprise.example/api/folders/"),
        )

    def test_ni_ancienne_route_ni_compte_ni_mot_de_passe(self):
        # Un fichier .env d'avant le changement : les deux variables y sont.
        os.environ["CISO_USERNAME"] = "connecteur@entreprise.example"
        os.environ["CISO_PASSWORD"] = "ancien-mot-de-passe"
        self.assertEqual(self.run_sync(), 0)
        everything = repr(self.fake.ciso_calls) + repr(self.fake.humanix_calls)
        self.assertNotIn("/api/iam/", everything)
        self.assertNotIn("connecteur@entreprise.example", everything)
        self.assertNotIn("ancien-mot-de-passe", everything)
        for call in self.fake.ciso_calls:
            self.assertNotIn("password", repr(call["json"]).lower())
            self.assertNotIn("username", repr(call["json"]).lower())
        self.assertFalse(hasattr(self.cc.CisoAssistantClient, "login"))

    def test_sans_jeton_le_script_ne_demarre_pas(self):
        for value in (None, "", "   "):
            os.environ.pop("CISO_TOKEN", None)
            if value is not None:
                os.environ["CISO_TOKEN"] = value
            # Les anciennes variables ne tiennent pas lieu de jeton.
            os.environ["CISO_USERNAME"] = "connecteur@entreprise.example"
            os.environ["CISO_PASSWORD"] = "ancien-mot-de-passe"
            with self.assertRaises(SystemExit) as refusal:
                self.run_sync()
            message = str(refusal.exception)
            self.assertIn("CISO_TOKEN", message)
            self.assertIn("jeton d'accès personnel", message)
            self.assertIn("ne sont plus lues", message)
        self.assertEqual(self.fake.ciso_calls, [])
        self.assertEqual(self.fake.humanix_calls, [])

    def test_jeton_refuse_le_message_dit_quoi_faire(self):
        for status in (401, 403):
            self.fake.ciso_calls.clear()
            self.fake.forced = [
                ("GET", "/api/folders/", FakeResponse(status, {"detail": "refus"}))
            ]
            with self.assertRaises(SystemExit) as refusal:
                self.run_sync()
            message = str(refusal.exception)
            self.assertIn(f"refusé, expiré ou révoqué (HTTP {status})", message)
            self.assertIn("CISO_TOKEN", message)
            # Rien n'est écrit avec un jeton refusé.
            self.assertEqual(self.written("POST"), [])
            self.assertEqual(self.written("PATCH"), [])

    def test_un_jeton_inconnu_de_l_instance_est_refuse(self):
        self.fake.accepted_token = secrets.token_hex(32)
        with self.assertRaises(SystemExit) as refusal:
            self.run_sync()
        self.assertIn("HTTP 401", str(refusal.exception))

    def test_le_jeton_n_est_ecrit_dans_aucun_journal(self):
        # CISO Assistant, ou un mandataire devant lui, recopie la requête
        # dans sa réponse d'erreur : le script cite ces réponses.
        echo = FakeResponse(400, text=f'{{"recu":"Authorization: Token {self.token}"}}')
        self.fake.forced = [("POST", "/api/evidences/", echo)]
        self.assertEqual(self.run_sync(), 1)
        journal = self.journal.getvalue()
        self.assertIn("FAIL", journal)
        self.assertIn(MASK, journal)
        self.assertNotIn(self.token, journal)

    def test_ni_dans_le_message_d_arret(self):
        echo = FakeResponse(403, text=f"<pre>Authorization: Token {self.token}</pre>")
        self.fake.forced = [("POST", "/api/folders/", echo)]
        with self.assertRaises(SystemExit) as refusal:
            self.run_sync()
        self.assertIn(MASK, str(refusal.exception))
        self.assertNotIn(self.token, str(refusal.exception))
        self.assertNotIn(self.token, self.journal.getvalue())

    def test_ni_par_morceaux(self):
        # Les réponses citées sont bornées : un jeton à cheval sur la borne
        # doit être masqué avant d'être coupé.
        for filler in (270, 285):
            body = "x" * filler + self.token + " fin"
            self.fake.forced = [("POST", "/api/evidences/", FakeResponse(400, text=body))]
            self.assertEqual(self.run_sync(), 1)
            self.assertNotIn(self.token[:8], self.journal.getvalue())
        for filler in (170, 185):
            # Le dossier n'existe plus : sa création est tentée de nouveau.
            self.fake.folders.clear()
            body = "x" * filler + self.token + " fin"
            self.fake.forced = [("POST", "/api/folders/", FakeResponse(400, text=body))]
            with self.assertRaises(SystemExit) as refusal:
                self.run_sync()
            self.assertNotIn(self.token[:8], str(refusal.exception))

    def test_dry_run_n_appelle_pas_ciso_assistant(self):
        self.assertEqual(self.run_sync("--dry-run"), 0)
        self.assertEqual(self.fake.ciso_calls, [])
        self.assertEqual(len(self.fake.humanix_calls), 1)
        self.assertNotIn(self.token, self.journal.getvalue())


class Score(WithConnector):
    def test_un_ratio_devient_un_pourcentage_entier(self):
        for ratio, written in (
            (0.73, "73 %"),
            (0, "0 %"),
            (1, "100 %"),
            (0.29, "29 %"),
            (0.57, "57 %"),
            (0.999, "100 %"),
        ):
            self.assertEqual(self.cc.format_score(ratio), written, ratio)

    def test_sans_mesure(self):
        for missing in (None, "", "n/a", True, False, [], {}):
            self.assertEqual(self.cc.format_score(missing), "non mesuré", missing)

    def test_ce_qui_est_ecrit_dans_la_preuve(self):
        # Avant : « Score Humanix : 0.73/100 », et « n/a/100 » sans mesure.
        self.assertEqual(self.run_sync(), 0)
        descriptions = {
            call["json"]["name"]: call["json"]["description"] for call in self.written("POST")
            if call["url"].endswith("/api/evidences/")
        }
        self.assertEqual(len(descriptions), 3)
        by_ref = {name.split(" · ")[1]: text for name, text in descriptions.items()}
        self.assertIn("Score Humanix : 73 %\n", by_ref["21.2.g"])
        self.assertIn("Score Humanix : 50 %\n", by_ref["21.2.b"])
        self.assertIn("Score Humanix : non mesuré\n", by_ref["21.2.i"])
        for text in descriptions.values():
            self.assertNotIn("/100", text)
            self.assertNotIn("0.73", text)
            self.assertNotIn("n/a", text)


class Offre(WithConnector):
    def test_l_offre_citee_est_pro(self):
        self.fake.humanix_status = 402
        with self.assertRaises(SystemExit) as refusal:
            self.run_sync()
        self.assertIn("offre Pro", str(refusal.exception))
        self.assertNotIn("Essentielle", str(refusal.exception))
        self.assertEqual(self.fake.ciso_calls, [])

    @unittest.skipUnless(PLANS.exists(), "offres du produit absentes : copie du seul dossier")
    def test_c_est_bien_l_offre_qui_ouvre_l_api(self):
        plans = PLANS.read_text(encoding="utf-8")
        self.assertRegex(plans, r'\n\s+api: "pro",')
        self.assertRegex(plans, r'\n\s+pro: "Pro",')
        for name in ("humanix_ciso_connector.py", ".env.sample", "README.md"):
            text = (HERE / name).read_text(encoding="utf-8")
            self.assertNotIn("Essentielle", text, name)
            self.assertIn("offre Pro", text, name)


class Preuves(WithConnector):
    def test_cree_le_dossier_puis_les_preuves(self):
        self.assertEqual(self.run_sync(), 0)
        self.assertEqual([f["name"] for f in self.fake.folders], [FOLDER_NAME])
        self.assertEqual(len(self.fake.evidences), 3)
        statuses = {e["name"].split(" · ")[1]: e["status"] for e in self.fake.evidences}
        self.assertEqual(
            statuses, {"21.2.g": "approved", "21.2.b": "in_review", "21.2.i": "draft"}
        )
        # Une adresse relative de l'export devient absolue.
        linked = [e for e in self.fake.evidences if "link" in e]
        self.assertEqual(
            [e["link"] for e in linked], ["https://essai.humanix.example/admin/conformite"]
        )

    def test_un_second_passage_met_a_jour_sans_dedoubler(self):
        self.run_sync()
        self.fake.ciso_calls.clear()
        self.assertEqual(self.run_sync(), 0)
        self.assertEqual(len(self.fake.evidences), 3)
        self.assertEqual(len(self.written("PATCH")), 3)
        self.assertEqual(self.written("POST"), [])

    def test_une_preuve_refusee_donne_le_code_de_retour_1(self):
        self.fake.forced = [("POST", "/api/evidences/", FakeResponse(400, text="refus"))]
        self.assertEqual(self.run_sync(), 1)


class Fichiers(unittest.TestCase):
    def test_le_fichier_d_exemple_documente_ce_que_le_script_lit(self):
        script = SCRIPT.read_text(encoding="utf-8")
        sample = (HERE / ".env.sample").read_text(encoding="utf-8")
        required = re.findall(r'must\("([A-Z_]+)"\)', script)
        self.assertEqual(
            sorted(required),
            ["CISO_BASE_URL", "CISO_TOKEN", "HUMANIX_API_KEY", "HUMANIX_BASE_URL"],
        )
        for variable in required:
            self.assertRegex(sample, rf"(?m)^{variable}=")
        self.assertNotRegex(sample, "CISO_USERNAME|CISO_PASSWORD")


if __name__ == "__main__":
    unittest.main()
