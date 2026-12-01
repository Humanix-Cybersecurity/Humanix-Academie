#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du connecteur Sentinel, sans dépendance à installer ni appel réseau :

    python3 -B -m unittest discover -s connectors/sentinel -p 'test_*.py'

`requests` est remplacé par une doublure : rien ne part vers Azure ni vers
Humanix. Les appels attendus sont ceux que documente Microsoft pour l'API
d'ingestion des journaux (lu le 2026-12-01). Ce connecteur n'a été essayé
dans aucun espace de travail réel.
"""
from __future__ import annotations

import importlib.util
import json
import logging
import os
import pathlib
import sys
import tempfile
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_sentinel_connector.py"

BUNDLE = {
    "tenant": {"id": "t1", "name": "Essai"},
    "framework": "NIS2",
    "evidences": [
        {"control_ref": "a", "control_name": "A", "category": "Formation",
         "status": "partial", "score": 0.57, "artifacts": [{"type": "x"}]},
        {"control_ref": "b", "control_name": "B", "status": "compliant", "artifacts": []},
        {"control_ref": "c", "control_name": "C", "status": "not_assessed",
         "score": None, "artifacts": []},
        {"control_ref": "d", "control_name": "D", "status": "non_compliant",
         "score": 0, "artifacts": []},
    ],
}


class FakeResponse:
    def __init__(self, status_code, data=None, text=""):
        self.status_code = status_code
        self._data = data
        self.text = text or json.dumps(data)

    def json(self):
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            raise FakeRequests.RequestException(f"code {self.status_code}")


class FakeRequests(types.ModuleType):
    class RequestException(Exception):
        pass

    def __init__(self):
        super().__init__("requests")
        self.calls = []

    def get(self, url, params=None, headers=None, timeout=None):
        self.calls.append({"method": "GET", "url": url, "params": params, "headers": headers})
        return FakeResponse(200, BUNDLE)

    def post(self, url, data=None, json=None, headers=None, timeout=None):
        self.calls.append({"method": "POST", "url": url, "data": data, "json": json, "headers": headers})
        if "login.microsoftonline.com" in url:
            return FakeResponse(200, {"access_token": "jeton-d-essai"})
        return FakeResponse(204, None, "")


ENV = {
    "HUMANIX_BASE_URL": "https://espace.humanix.example",
    "HUMANIX_API_KEY": "hxa_cle_d_essai",
    "AZURE_TENANT_ID": "locataire",
    "AZURE_CLIENT_ID": "application-d-essai",
    "AZURE_CLIENT_SECRET": "secret-d-essai",
    "AZURE_DCE_URL": "https://dce.example.ingest.monitor.azure.com/",
    "AZURE_DCR_IMMUTABLE_ID": "dcr-0123",
    "AZURE_STREAM_NAME": "Custom-HumanixCompliance_CL",
}


def load(fake):
    for key in list(os.environ):
        if key.startswith(("AZURE_", "HUMANIX_")):
            del os.environ[key]
    os.environ.update(ENV)
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("humanix_sentinel_connector", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    logging.getLogger().setLevel(logging.CRITICAL)
    return module


class Rows(unittest.TestCase):
    def setUp(self):
        self.rows = load(FakeRequests()).transform_for_sentinel(BUNDLE)

    def test_one_row_per_control_with_the_eleven_columns(self):
        self.assertEqual(len(self.rows), 4)
        self.assertEqual(
            sorted(self.rows[0]),
            sorted([
                "TimeGenerated", "TenantId_s", "TenantName_s", "Framework_s",
                "ControlRef_s", "ControlName_s", "Category_s", "Status_s",
                "Score_d", "ArtifactsCount_d", "ScopeNote_s",
            ]),
        )

    def test_a_control_without_a_measure_has_no_score_not_zero(self):
        scores = {r["ControlRef_s"]: r["Score_d"] for r in self.rows}
        self.assertEqual(scores, {"a": 0.57, "b": None, "c": None, "d": 0.0})

    def test_rows_are_json_with_null_for_a_missing_score(self):
        self.assertIn('"Score_d": null', json.dumps(self.rows))


class Calls(unittest.TestCase):
    """Les appels que documente Microsoft (Logs Ingestion API)."""

    def setUp(self):
        self.fake = FakeRequests()
        self.connector = load(self.fake)

    def test_token_request(self):
        self.assertEqual(self.connector.get_azure_token(), "jeton-d-essai")
        call = self.fake.calls[0]
        self.assertEqual(
            call["url"],
            "https://login.microsoftonline.com/locataire/oauth2/v2.0/token",
        )
        self.assertEqual(call["data"]["grant_type"], "client_credentials")
        self.assertEqual(call["data"]["scope"], "https://monitor.azure.com//.default")

    def test_ingestion_call(self):
        rows = self.connector.transform_for_sentinel(BUNDLE)
        self.assertEqual(self.connector.push_to_sentinel(rows, False), (4, 0))
        call = self.fake.calls[-1]
        self.assertEqual(
            call["url"],
            "https://dce.example.ingest.monitor.azure.com/dataCollectionRules/dcr-0123"
            "/streams/Custom-HumanixCompliance_CL?api-version=2023-01-01",
        )
        self.assertEqual(call["headers"]["Authorization"], "Bearer jeton-d-essai")

    def test_dry_run_sends_nothing_to_azure(self):
        rows = self.connector.transform_for_sentinel(BUNDLE)
        self.connector.push_to_sentinel(rows, True)
        self.assertEqual(self.fake.calls, [])

    def test_the_sample_file_asked_by_the_portal_can_be_written(self):
        with tempfile.TemporaryDirectory() as folder:
            out = pathlib.Path(folder) / "exemple.json"
            sys.argv = ["x", "--framework", "NIS2", "--dry-run", "--output", str(out)]
            self.assertEqual(self.connector.main(), 0)
            sample = json.loads(out.read_text(encoding="utf-8"))
        self.assertIsInstance(sample, list)
        self.assertEqual(len(sample), 4)
        self.assertEqual(
            [c["url"] for c in self.fake.calls if "azure" in c["url"] or "microsoft" in c["url"]],
            [],
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)
