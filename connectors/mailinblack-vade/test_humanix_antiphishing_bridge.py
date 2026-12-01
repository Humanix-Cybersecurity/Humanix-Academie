#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du pont, sans dépendance à installer ni appel hors de la machine :

    python3 -m unittest discover -s connectors/mailinblack-vade -p 'test_*.py'

`requests` est remplacé par une doublure avant le chargement du script :
rien ne part vers Humanix. Le serveur du pont écoute sur 127.0.0.1, sur un
port que le système choisit, le temps de chaque test.

Ce que ces tests tiennent : le pont n'envoie à la route de la boucle fermée
que ce qu'elle attend, dans les champs où elle l'attend, et il ne relaie
rien sans le jeton. Le rapprochement avec les saisons du produit, lui, est
dans lib/boucle-fermee/ponts.test.ts.
"""
from __future__ import annotations

import http.client
import importlib.util
import json
import logging
import os
import pathlib
import secrets
import sys
import threading
import types
import unittest

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_antiphishing_bridge.py"
# Les exemples que la suite du produit passe à la vraie route
# (lib/boucle-fermee/ponts.test.ts). Absents d'une copie du seul dossier.
EXAMPLES = HERE.parent.parent / "lib" / "boucle-fermee" / "ponts-exemples.json"

# Les champs du schéma de app/api/integrations/edr-trigger/route.ts.
ACCEPTED_BY_ROUTE = {
    "source",
    "logins",
    "reason",
    "trigger_module",
    "subject",
    "from_address",
    "verdict",
    "external_id",
    "dry_run",
}


class FakeResponse:
    def __init__(self, status_code: int, data):
        self.status_code = status_code
        self._data = data

    def json(self):
        if isinstance(self._data, Exception):
            raise self._data
        return self._data


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : enregistre les appels, rend ce qu'on lui dit."""

    class RequestException(Exception):
        pass

    def __init__(self):
        super().__init__("requests")
        self.calls: list[dict] = []
        self.answer = FakeResponse(202, {"status": "assigned"})

    def post(self, url, json=None, headers=None, timeout=None):
        self.calls.append(
            {"url": url, "json": json, "headers": headers, "timeout": timeout}
        )
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


def load_bridge(fake: FakeRequests):
    """Charge le script avec la doublure à la place de `requests`."""
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("bridge_under_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class WithBridge(unittest.TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.saved_env = dict(os.environ)
        os.environ["HUMANIX_BASE_URL"] = "https://essai.humanix.example/"
        # Valeur d'essai tirée au hasard : aucune clé n'est écrite ici.
        self.api_key = "hxa_" + secrets.token_hex(8)
        os.environ["HUMANIX_API_KEY"] = self.api_key
        self.fake = FakeRequests()
        self.bridge = load_bridge(self.fake)

    def tearDown(self):
        os.environ.clear()
        os.environ.update(self.saved_env)
        sys.modules.pop("requests", None)
        logging.disable(logging.NOTSET)


class Normalisation(WithBridge):
    def test_champs_a_leur_place(self):
        body = self.bridge.normalize(
            "mailinblack",
            {
                "recipients": ["A@Entreprise.example", "b@entreprise.example"],
                "subject": "  Votre facture  ",
                "from": "compta@fournisseur.example",
                "verdict": "phishing",
                "id": "evt-42",
            },
        )
        self.assertEqual(
            body,
            {
                "source": "mailinblack",
                "logins": ["a@entreprise.example", "b@entreprise.example"],
                "reason": "Message signalé par mailinblack : phishing",
                "verdict": "phishing",
                "subject": "Votre facture",
                "from_address": "compta@fournisseur.example",
                "external_id": "evt-42",
            },
        )

    def test_n_envoie_que_des_champs_que_la_route_accepte(self):
        body = self.bridge.normalize(
            "vade",
            {
                "recipients": [{"email": "a@entreprise.example"}],
                "sender": "x@y.example",
                "category": "malware",
                "subject": "s",
                "id": "1",
                "champ_inconnu": "ignoré",
            },
            dry_run=True,
        )
        self.assertLessEqual(set(body), ACCEPTED_BY_ROUTE)
        self.assertEqual(body["dry_run"], True)

    def test_ne_suggere_aucune_saison(self):
        # Avant : "trigger_module": "phishing-vigilance", une saison qui n'a
        # jamais existé. Le choix de la saison est celui de Humanix.
        for payload in ({}, {"recipients": ["a@b.example"], "verdict": "x"}):
            self.assertNotIn("trigger_module", self.bridge.normalize("s", payload))

    def test_une_saison_n_est_suggeree_que_si_l_organisation_l_impose(self):
        body = self.bridge.normalize(
            "s", {"recipients": ["a@b.example"]}, trigger_module="ma-saison"
        )
        self.assertEqual(body["trigger_module"], "ma-saison")
        self.assertLessEqual(set(body), ACCEPTED_BY_ROUTE)
        os.environ["HUMANIX_TRIGGER_MODULE"] = " ma-saison "
        self.assertEqual(self.bridge.forced_module(), "ma-saison")
        os.environ["HUMANIX_TRIGGER_MODULE"] = ""
        self.assertIsNone(self.bridge.forced_module())
        for faux in ("Ma Saison", "x", "saison_2", "a" * 81):
            os.environ["HUMANIX_TRIGGER_MODULE"] = faux
            with self.assertRaises(SystemExit):
                self.bridge.forced_module()

    def test_objet_et_expediteur_ne_sont_plus_noyes_dans_le_motif(self):
        # Avant : « Phishing detecte par X : de=... sujet=... » dans `reason`.
        # La route cite l'objet aux destinataires et jamais l'expéditeur :
        # il lui faut chacun dans son champ.
        body = self.bridge.normalize(
            "vade",
            {
                "recipients": ["a@b.example"],
                "subject": "Objet très reconnaissable",
                "sender": "usurpe@collegue.example",
            },
        )
        self.assertNotIn("Objet", body["reason"])
        self.assertNotIn("usurpe", body["reason"])
        self.assertEqual(body["subject"], "Objet très reconnaissable")
        self.assertEqual(body["from_address"], "usurpe@collegue.example")

    def test_destinataires_chaines_ou_objets_sans_doublon_ni_adresse_fausse(self):
        self.assertEqual(
            self.bridge.recipients_of(
                {
                    "recipients": [
                        "a@b.example",
                        {"email": "A@B.example "},
                        {"email": "c@d.example"},
                        {"autre": "x"},
                        "pas-une-adresse",
                        "EXEMPLE\\jdupont",
                        42,
                        None,
                    ]
                }
            ),
            ["a@b.example", "c@d.example"],
        )
        for absent in ({}, {"recipients": "a@b.example"}, {"recipients": None}):
            self.assertEqual(self.bridge.recipients_of(absent), [])

    def test_alias_et_verdict_par_defaut(self):
        par_alias = self.bridge.normalize(
            "s", {"recipients": [], "sender": "x@y.example", "category": "scam"}
        )
        self.assertEqual(par_alias["from_address"], "x@y.example")
        self.assertEqual(par_alias["verdict"], "scam")
        # « from » et « verdict » priment sur leurs alias.
        prioritaire = self.bridge.normalize(
            "s",
            {"from": "a@a.example", "sender": "b@b.example", "verdict": "v", "category": "c"},
        )
        self.assertEqual(prioritaire["from_address"], "a@a.example")
        self.assertEqual(prioritaire["verdict"], "v")
        # Sans verdict : un hameçonnage, que la cartographie sait nommer.
        sans = self.bridge.normalize("s", {"verdict": "   ", "category": 3})
        self.assertEqual(sans["verdict"], "phishing")
        self.assertIn("phishing", sans["reason"])

    def test_textes_bornes_comme_la_route(self):
        body = self.bridge.normalize(
            "s",
            {
                "subject": "o" * 900,
                "from": "f" * 900,
                "verdict": "v" * 900,
                "id": "i" * 900,
            },
        )
        self.assertEqual(len(body["subject"]), 500)
        self.assertEqual(len(body["from_address"]), 320)
        self.assertEqual(len(body["verdict"]), 80)
        self.assertEqual(len(body["external_id"]), 200)
        self.assertLessEqual(len(body["reason"]), 2000)

    def test_champs_absents_omis(self):
        body = self.bridge.normalize("s", {"recipients": ["a@b.example"]})
        self.assertEqual(
            sorted(body), ["logins", "reason", "source", "verdict"]
        )


@unittest.skipUnless(EXAMPLES.exists(), "exemples partagés absents : copie du seul dossier")
class ExemplesPartages(WithBridge):
    def test_le_pont_envoie_exactement_ce_que_la_route_recoit_dans_ses_tests(self):
        exemples = json.loads(EXAMPLES.read_text(encoding="utf-8"))["pont_antiphishing"]
        self.assertGreaterEqual(len(exemples), 4)
        for exemple in exemples:
            with self.subTest(exemple["nom"]):
                self.assertEqual(
                    self.bridge.normalize(exemple["source"], exemple["recu"]),
                    exemple["envoye"],
                )


class Jeton(WithBridge):
    def test_comparaison(self):
        ok = self.bridge.token_ok
        self.assertTrue(ok("Bearer abc", "abc"))
        self.assertTrue(ok("Bearer abc  ", "abc"))
        for header in (None, "", "abc", "Basic abc", "Bearer ", "Bearer abd", "bearer abc"):
            self.assertFalse(ok(header, "abc"), header)

    def test_refuse_de_demarrer_sans_jeton_ou_avec_un_jeton_court(self):
        os.environ.pop("BRIDGE_TOKEN", None)
        with self.assertRaises(SystemExit):
            self.bridge.bridge_token()
        for court in ("REPLACE_ME", "a" * 31):
            os.environ["BRIDGE_TOKEN"] = court
            with self.assertRaises(SystemExit):
                self.bridge.bridge_token()
        long = "a" * 32
        os.environ["BRIDGE_TOKEN"] = long
        self.assertEqual(self.bridge.bridge_token(), long)

    def test_main_refuse_de_demarrer_sans_cle_humanix(self):
        os.environ["BRIDGE_TOKEN"] = "a" * 32
        os.environ.pop("HUMANIX_API_KEY")
        with self.assertRaises(SystemExit):
            self.bridge.main()


class Serveur(WithBridge):
    def setUp(self):
        super().setUp()
        self.token = secrets.token_hex(16)
        self.start(dry_run=False)

    def start(self, dry_run: bool):
        self.server = self.bridge.make_server("127.0.0.1", 0, self.token, dry_run)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def stop(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)

    def tearDown(self):
        self.stop()
        super().tearDown()

    def call(self, path="/webhook/mailinblack", payload=None, raw=None, headers=None):
        """Rend (code, corps JSON ou None). `headers` remplace ceux par défaut."""
        body = raw if raw is not None else json.dumps(payload or {}).encode("utf-8")
        sent = {
            "Authorization": f"Bearer {self.token}",
            "Content-Type": "application/json",
            "Content-Length": str(len(body)),
        }
        sent.update(headers or {})
        conn = http.client.HTTPConnection(
            "127.0.0.1", self.server.server_address[1], timeout=10
        )
        try:
            conn.putrequest("POST", path)
            for name, value in sent.items():
                if value is not None:
                    conn.putheader(name, value)
            conn.endheaders()
            # Le corps n'est envoyé que si le serveur est censé le lire.
            if sent.get("Content-Length") == str(len(body)):
                conn.send(body)
            response = conn.getresponse()
            text = response.read().decode("utf-8")
            return response.status, json.loads(text) if text else None
        finally:
            conn.close()

    SIGNALEMENT = {
        "recipients": ["a@entreprise.example", "b@entreprise.example"],
        "subject": "Votre facture",
        "from": "compta@fournisseur.example",
        "verdict": "phishing",
    }

    def test_sans_jeton_ou_avec_un_faux_rien_n_est_relaye(self):
        for header in (None, "Bearer " + "0" * 32, "Bearer", self.token):
            status, data = self.call(
                payload=self.SIGNALEMENT, headers={"Authorization": header}
            )
            self.assertEqual(status, 401, header)
            self.assertEqual(data, {"error": "unauthorized"})
        # ... même sur un chemin qui n'existe pas : on ne dit rien sans jeton.
        status, _ = self.call(path="/ailleurs", headers={"Authorization": None})
        self.assertEqual(status, 401)
        self.assertEqual(self.fake.calls, [])

    def test_signalement_relaye_a_la_route_avec_la_cle(self):
        self.fake.answer = FakeResponse(
            202,
            {
                "trigger_id": "t1",
                "replay": False,
                "status": "assigned",
                "saison": {"slug": "phishing", "title": "Phishing"},
                "episode": {"id": "e1", "slug": "01", "title": "x"},
                "recipients": {"requested": 2, "matched": 2, "assigned": 2},
            },
        )
        status, data = self.call(payload=self.SIGNALEMENT)
        self.assertEqual(status, 202)
        self.assertEqual(
            data,
            {
                "status": "assigned",
                "saison": "phishing",
                "recipients": {"requested": 2, "matched": 2, "assigned": 2},
            },
        )
        self.assertEqual(len(self.fake.calls), 1)
        appel = self.fake.calls[0]
        self.assertEqual(
            appel["url"],
            "https://essai.humanix.example/api/integrations/edr-trigger",
        )
        self.assertEqual(
            appel["headers"], {"Authorization": f"Bearer {self.api_key}"}
        )
        self.assertEqual(appel["json"]["source"], "mailinblack")
        self.assertEqual(appel["json"]["logins"], self.SIGNALEMENT["recipients"])
        self.assertLessEqual(set(appel["json"]), ACCEPTED_BY_ROUTE)
        self.assertNotIn("dry_run", appel["json"])
        self.assertIsNotNone(appel["timeout"])

    def test_l_en_tete_server_ne_dit_pas_la_version_de_python(self):
        conn = http.client.HTTPConnection(
            "127.0.0.1", self.server.server_address[1], timeout=10
        )
        try:
            conn.request("POST", "/webhook/essai", body=b"{}")
            response = conn.getresponse()
            response.read()
            self.assertEqual(response.status, 401)
            self.assertNotIn("Python", response.getheader("Server", ""))
        finally:
            conn.close()

    def test_la_source_est_celle_du_chemin(self):
        for source in ("vade", "mon-siem_2"):
            self.call(path=f"/webhook/{source}", payload=self.SIGNALEMENT)
            self.assertEqual(self.fake.calls[-1]["json"]["source"], source)
        for chemin in ("/webhook/", "/webhook/Vade", "/webhook/a/b", "/", "/webhook/" + "a" * 41):
            status, data = self.call(path=chemin, payload=self.SIGNALEMENT)
            self.assertEqual((status, data), (404, {"error": "not_found"}), chemin)
        self.assertEqual(len(self.fake.calls), 2)

    def test_un_rejeu_deja_traite_par_humanix_est_un_succes(self):
        self.fake.answer = FakeResponse(200, {"status": "assigned", "replay": True})
        status, data = self.call(payload=self.SIGNALEMENT)
        self.assertEqual(status, 202)
        self.assertEqual(data["status"], "assigned")

    def test_aucune_saison_ou_aucun_compte_le_pont_le_dit(self):
        # Avant : « campagne déclenchée » dans le journal, quoi qu'ait
        # répondu Humanix. Le statut est maintenant rendu tel quel.
        for statut in ("no_match", "no_recipients", "all_throttled"):
            self.fake.answer = FakeResponse(
                202, {"status": statut, "saison": None, "recipients": {"matched": 0}}
            )
            status, data = self.call(payload=self.SIGNALEMENT)
            self.assertEqual(status, 202)
            self.assertEqual(
                data, {"status": statut, "saison": None, "recipients": {"matched": 0}}
            )

    def test_la_reponse_ne_reprend_que_statut_saison_et_compteurs(self):
        self.fake.answer = FakeResponse(
            202, {"status": "assigned", "saison": "x", "recipients": [1], "autre": 1}
        )
        _, data = self.call(payload=self.SIGNALEMENT)
        self.assertEqual(data, {"status": "assigned", "saison": None, "recipients": {}})

    def test_humanix_refuse_ou_ne_repond_pas(self):
        self.fake.answer = FakeResponse(402, {"error": "plan_upgrade_required"})
        self.assertEqual(
            self.call(payload=self.SIGNALEMENT),
            (502, {"error": "humanix_refused", "status": 402}),
        )
        self.fake.answer = FakeResponse(500, ValueError("pas du JSON"))
        self.assertEqual(self.call(payload=self.SIGNALEMENT)[0], 502)
        self.fake.answer = self.fake.RequestException("coupure")
        self.assertEqual(
            self.call(payload=self.SIGNALEMENT),
            (502, {"error": "humanix_unreachable"}),
        )

    def test_corps_illisible(self):
        for raw in (b"{", b"\xff\xfe", b"[]", b'"texte"', b"12"):
            status, data = self.call(raw=raw)
            self.assertEqual(status, 400, raw)
            self.assertIn(data["error"], ("invalid_json", "invalid_body"))
        status, data = self.call(
            payload=self.SIGNALEMENT, headers={"Content-Length": "beaucoup"}
        )
        self.assertEqual((status, data), (400, {"error": "content_length_required"}))
        self.assertEqual(self.fake.calls, [])

    def test_corps_trop_gros_refuse_sans_etre_lu(self):
        trop = str(self.bridge.MAX_BODY_BYTES + 1)
        status, data = self.call(
            payload=self.SIGNALEMENT, headers={"Content-Length": trop}
        )
        self.assertEqual((status, data), (413, {"error": "body_too_large"}))
        self.assertEqual(self.fake.calls, [])

    def test_sans_adresse_exploitable_rien_n_est_envoye(self):
        for payload in ({}, {"recipients": []}, {"recipients": ["EXEMPLE\\jdupont"]}):
            self.assertEqual(self.call(payload=payload), (204, None))
        self.assertEqual(self.fake.calls, [])

    def test_plus_de_destinataires_que_la_route_n_en_accepte(self):
        beaucoup = [f"p{i}@entreprise.example" for i in range(501)]
        status, data = self.call(payload={"recipients": beaucoup})
        self.assertEqual(
            (status, data), (422, {"error": "too_many_recipients", "max": 500})
        )
        self.assertEqual(self.fake.calls, [])
        self.assertEqual(self.call(payload={"recipients": beaucoup[:500]})[0], 202)

    def test_dry_run_demande_a_humanix_de_ne_rien_ecrire(self):
        self.stop()
        self.start(dry_run=True)
        self.call(payload=self.SIGNALEMENT)
        self.assertIs(self.fake.calls[-1]["json"]["dry_run"], True)

    def test_la_saison_imposee_part_avec_chaque_signalement(self):
        self.call(payload=self.SIGNALEMENT)
        self.assertNotIn("trigger_module", self.fake.calls[-1]["json"])
        self.stop()
        self.server = self.bridge.make_server(
            "127.0.0.1", 0, self.token, False, "ma-saison"
        )
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.call(payload=self.SIGNALEMENT)
        self.assertEqual(self.fake.calls[-1]["json"]["trigger_module"], "ma-saison")


if __name__ == "__main__":
    unittest.main()
