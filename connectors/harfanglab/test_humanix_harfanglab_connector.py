#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Tests du connecteur, sans dépendance à installer ni appel réseau :

    python3 -m unittest discover -s connectors/harfanglab -p 'test_*.py'

`requests` est remplacé par une doublure avant le chargement du script :
rien ne part vers HarfangLab ni vers Humanix. Les alertes d'essai ont la
forme que montrent les sources publiques (réponse {count, next, results},
compte de session dans `process.username`) ; aucune ne vient d'un Manager
réel, contre lequel ce connecteur n'a pas été essayé.

Ce que ces tests tiennent : le connecteur n'envoie à la route de la boucle
fermée que des adresses, jamais un compte de session, et seulement les
champs qu'elle attend.
"""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import logging
import os
import pathlib
import re
import secrets
import sys
import tempfile
import types
import unittest
from datetime import datetime, timedelta, timezone

HERE = pathlib.Path(__file__).resolve().parent
SCRIPT = HERE / "humanix_harfanglab_connector.py"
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
RE_EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


class FakeResponse:
    def __init__(self, status_code: int, data):
        self.status_code = status_code
        self._data = data

    def json(self):
        if isinstance(self._data, Exception):
            raise self._data
        return self._data

    def raise_for_status(self):
        if self.status_code >= 400:
            error = FakeRequests.RequestException(f"code {self.status_code}")
            error.response = self
            raise error


class FakeRequests(types.ModuleType):
    """Doublure de `requests` : sert des alertes, enregistre les envois."""

    class RequestException(Exception):
        pass

    def __init__(self):
        super().__init__("requests")
        self.alerts: list[dict] = []
        self.gets: list[dict] = []
        self.posts: list[dict] = []
        self.get_error: Exception | None = None
        self.get_status = 200
        self.with_next = True
        self.post_answer = FakeResponse(
            202, {"status": "assigned", "recipients": {"matched": 1, "assigned": 1}}
        )

    def get(self, url, params=None, headers=None, timeout=None):
        self.gets.append(
            {"url": url, "params": dict(params), "headers": headers, "timeout": timeout}
        )
        if self.get_error:
            raise self.get_error
        offset, limit = params["offset"], params["limit"]
        page = self.alerts[offset : offset + limit]
        data = {"count": len(self.alerts), "results": page}
        if self.with_next:
            more = offset + limit < len(self.alerts)
            data["next"] = "suite" if more else None
            data["previous"] = None
        return FakeResponse(self.get_status, data)

    def post(self, url, json=None, headers=None, timeout=None):
        self.posts.append(
            {"url": url, "json": json, "headers": headers, "timeout": timeout}
        )
        if isinstance(self.post_answer, Exception):
            raise self.post_answer
        return self.post_answer


def load_connector(fake: FakeRequests):
    sys.modules["requests"] = fake
    spec = importlib.util.spec_from_file_location("harfanglab_under_test", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def alert(
    identifier: str,
    username: object = "EXEMPLE\\jdupont",
    alert_type: str = "sigma",
    level: str = "high",
    status: str = "new",
) -> dict:
    """Une alerte de la forme publique, réduite à ce que le script lit."""
    return {
        "id": identifier,
        "alert_time": "2026-12-01T09:00:00Z",
        "alert_type": alert_type,
        "level": level,
        "status": status,
        "rule_name": "Règle d'essai",
        "agent": {"hostname": "POSTE-001", "domainname": "EXEMPLE"},
        "process": {"username": username, "usersid": "S-1-5-21-0"},
    }


class WithConnector(unittest.TestCase):
    TABLE = (
        "# compte Windows ; adresse\n"
        "compte;adresse\n"
        "\n"
        "EXEMPLE\\JDupont ; Jeanne.Dupont@entreprise.example\n"
        "mmartin,m.martin@entreprise.example\n"
    )

    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.saved_env = dict(os.environ)
        self.dir = tempfile.TemporaryDirectory()
        self.table_path = os.path.join(self.dir.name, "comptes.csv")
        self.write_table(self.TABLE.replace("# compte Windows ; adresse\n", "", 1))
        os.environ.update(
            {
                "HARFANGLAB_BASE_URL": "https://hurukai.entreprise.example/",
                # Valeurs d'essai tirées au hasard : aucun secret n'est écrit ici.
                "HARFANGLAB_API_TOKEN": secrets.token_hex(8),
                "HARFANGLAB_USER_MAP": self.table_path,
                "HUMANIX_BASE_URL": "https://essai.humanix.example/",
                "HUMANIX_API_KEY": "hxa_" + secrets.token_hex(8),
            }
        )
        self.fake = FakeRequests()
        self.hl = load_connector(self.fake)

    def write_table(self, text: str):
        with open(self.table_path, "w", encoding="utf-8") as handle:
            handle.write(text)

    def tearDown(self):
        os.environ.clear()
        os.environ.update(self.saved_env)
        sys.modules.pop("requests", None)
        self.dir.cleanup()
        logging.disable(logging.NOTSET)

    def run_pull(self, *args: str) -> int:
        return self.hl.main(["pull", *args])


class Comptes(WithConnector):
    def test_cles_d_un_compte(self):
        keys = self.hl.account_keys
        self.assertEqual(keys("EXEMPLE\\JDupont"), ["exemple\\jdupont", "jdupont"])
        self.assertEqual(keys("  mmartin "), ["mmartin"])
        for service in (
            "NT AUTHORITY\\SYSTEM",
            "AUTORITE NT\\Système",
            "NT SERVICE\\MSSQLSERVER",
            "POSTE-001$",
            "EXEMPLE\\POSTE-001$",
            "",
            "   ",
            None,
            42,
        ):
            self.assertEqual(keys(service), [], service)

    def test_table_lue_sans_tenir_compte_de_la_casse(self):
        table = self.hl.load_user_map(self.table_path)
        self.assertEqual(
            table,
            {
                "exemple\\jdupont": "jeanne.dupont@entreprise.example",
                "mmartin": "m.martin@entreprise.example",
            },
        )
        adresse = self.hl.address_of
        self.assertEqual(
            adresse("exemple\\JDUPONT", table), "jeanne.dupont@entreprise.example"
        )
        # Un compte écrit sans domaine dans la table vaut pour tout domaine.
        self.assertEqual(adresse("AUTRE\\MMartin", table), "m.martin@entreprise.example")
        # L'inverse n'est pas vrai : jdupont n'est connu que dans EXEMPLE.
        self.assertIsNone(adresse("AUTRE\\jdupont", table))
        self.assertIsNone(adresse("inconnu", table))
        self.assertIsNone(adresse("NT AUTHORITY\\SYSTEM", table))

    def test_table_avec_commentaires_bom_et_en_tete(self):
        self.write_table("﻿" + self.TABLE)
        self.assertEqual(len(self.hl.load_user_map(self.table_path)), 2)

    def test_table_mal_formee_refusee_avec_son_numero_de_ligne(self):
        for texte, ligne in (
            ("a;a@b.example\nsans-separateur\n", "ligne 2"),
            ("a;a@b.example\nb;pas-une-adresse\n", "ligne 2"),
            ("compte;adresse\nb;pas-une-adresse\n", "ligne 2"),
            ("a;presque@adresse\n", "ligne 1"),
            ("a;b;c\n", "ligne 1"),
            (";a@b.example\n", "ligne 1"),
        ):
            self.write_table(texte)
            with self.assertRaises(SystemExit) as refus:
                self.hl.load_user_map(self.table_path)
            self.assertIn(ligne, str(refus.exception), texte)

    def test_sans_table_le_script_ne_demarre_pas(self):
        os.environ.pop("HARFANGLAB_USER_MAP")
        with self.assertRaises(SystemExit) as refus:
            self.run_pull()
        self.assertIn("HARFANGLAB_USER_MAP", str(refus.exception))
        self.assertEqual(self.fake.gets, [])


@unittest.skipUnless(EXAMPLES.exists(), "exemples partagés absents : copie du seul dossier")
class ExemplesPartages(WithConnector):
    def test_le_connecteur_envoie_exactement_ce_que_la_route_recoit_dans_ses_tests(self):
        exemple = json.loads(EXAMPLES.read_text(encoding="utf-8"))["harfanglab"]
        self.write_table(exemple["table"])
        self.fake.alerts = exemple["alertes"]
        self.assertEqual(self.run_pull("--min-level", exemple["niveau_minimal"]), 0)
        self.assertEqual(
            [envoi["json"] for envoi in self.fake.posts],
            [attendu["envoye"] for attendu in exemple["envoyes"]],
        )
        self.assertEqual(
            [envoi["json"]["verdict"] for envoi in self.fake.posts],
            [attendu["famille"] for attendu in exemple["envoyes"]],
        )
        todo = self.hl.plan(
            exemple["alertes"],
            self.hl.load_user_map(self.table_path),
            exemple["niveau_minimal"],
        )
        self.assertEqual(sorted(todo["unmapped"]), exemple["sans_correspondance"])


class Alertes(WithConnector):
    def test_appel_a_harfanglab_tel_que_l_integration_de_l_editeur(self):
        self.fake.alerts = [alert("a1")]
        avant = datetime.now(timezone.utc) - timedelta(hours=4)
        self.assertEqual(self.run_pull("--hours", "4"), 0)
        self.assertEqual(len(self.fake.gets), 1)
        appel = self.fake.gets[0]
        self.assertEqual(
            appel["url"],
            "https://hurukai.entreprise.example/api/data/alert/alert/Alert/",
        )
        self.assertEqual(
            appel["headers"],
            {"Authorization": f"Token {os.environ['HARFANGLAB_API_TOKEN']}"},
        )
        self.assertEqual(
            sorted(appel["params"]),
            ["alert_time__gte", "limit", "offset", "ordering"],
        )
        self.assertEqual(appel["params"]["ordering"], "alert_time")
        self.assertEqual(appel["params"]["offset"], 0)
        # Le format de date que l'intégration de l'éditeur emploie.
        depuis = datetime.strptime(
            appel["params"]["alert_time__gte"], "%Y-%m-%dT%H:%M:%SZ"
        ).replace(tzinfo=timezone.utc)
        self.assertLess(abs((depuis - avant).total_seconds()), 5)

    def test_toutes_les_pages_sont_lues(self):
        self.fake.alerts = [alert(f"a{i}") for i in range(250)]
        self.run_pull()
        self.assertEqual(
            [g["params"]["offset"] for g in self.fake.gets], [0, 100, 200]
        )

    def test_un_manager_sans_champ_next_est_lu_jusqu_a_la_page_incomplete(self):
        self.fake.with_next = False
        self.fake.alerts = [alert(f"a{i}") for i in range(200)]
        self.run_pull()
        self.assertEqual(
            [g["params"]["offset"] for g in self.fake.gets], [0, 100, 200]
        )

    def test_la_lecture_est_bornee(self):
        self.fake.alerts = [alert(f"a{i}") for i in range(self.hl.MAX_ALERTS + 500)]
        self.run_pull()
        self.assertEqual(len(self.fake.gets), self.hl.MAX_ALERTS // self.hl.PAGE_SIZE)

    def test_niveau_et_faux_positifs(self):
        retenue = self.hl.is_retained
        self.assertTrue(retenue(alert("x", level="high"), "high"))
        self.assertTrue(retenue(alert("x", level="critical"), "high"))
        self.assertFalse(retenue(alert("x", level="medium"), "high"))
        self.assertTrue(retenue(alert("x", level="medium"), "medium"))
        self.assertFalse(retenue(alert("x", level="inconnu"), "low"))
        for statut in ("false_positive", "probable_false_positive"):
            self.assertFalse(retenue(alert("x", status=statut), "low"), statut)
        for statut in ("new", "investigating", "closed"):
            self.assertTrue(retenue(alert("x", status=statut), "high"), statut)

    def test_famille_de_menace(self):
        self.assertEqual(self.hl.threat_of(alert("x", alert_type="ransom")), "ransomware")
        for autre in ("sigma", "yara", "hlai", "ioc", "driver", "", None):
            self.assertEqual(self.hl.threat_of(alert("x", alert_type=autre)), "malware")

    def test_panne_de_harfanglab(self):
        self.fake.get_status = 401
        self.assertEqual(self.run_pull(), 1)
        self.fake.get_status = 200
        self.fake.get_error = self.fake.RequestException("coupure")
        self.assertEqual(self.run_pull(), 1)
        self.assertEqual(self.fake.posts, [])


class Envoi(WithConnector):
    def setUp(self):
        super().setUp()
        self.fake.alerts = [
            alert("a1", "EXEMPLE\\jdupont"),
            alert("a2", "exemple\\JDUPONT"),
            alert("a3", "mmartin", alert_type="ransom", level="critical"),
            alert("a4", "EXEMPLE\\inconnue"),
            alert("a5", "NT AUTHORITY\\SYSTEM"),
            alert("a6", "mmartin", level="low"),
            alert("a7", "mmartin", status="false_positive"),
            alert("a8", None),
            {"id": "a9", "level": "high", "status": "new"},
        ]

    def test_ce_qui_part_ce_sont_des_adresses_jamais_un_compte(self):
        # Avant : les comptes de session partaient tels quels dans `logins`.
        # La route ne garde que des adresses : elle répondait toujours
        # « no_recipients ».
        self.assertEqual(self.run_pull(), 0)
        self.assertEqual(len(self.fake.posts), 2)
        for envoi in self.fake.posts:
            self.assertEqual(
                envoi["url"],
                "https://essai.humanix.example/api/integrations/edr-trigger",
            )
            self.assertEqual(
                envoi["headers"],
                {"Authorization": f"Bearer {os.environ['HUMANIX_API_KEY']}"},
            )
            self.assertLessEqual(set(envoi["json"]), ACCEPTED_BY_ROUTE)
            self.assertNotIn("trigger_module", envoi["json"])
            self.assertTrue(envoi["json"]["logins"])
            for adresse in envoi["json"]["logins"]:
                self.assertRegex(adresse, RE_EMAIL)
            self.assertNotIn("\\", str(envoi["json"]))
            self.assertNotIn("POSTE-001", str(envoi["json"]))

    def test_un_declencheur_par_famille_avec_un_motif_que_humanix_sait_nommer(self):
        self.run_pull()
        par_famille = {e["json"]["verdict"]: e["json"] for e in self.fake.posts}
        self.assertEqual(sorted(par_famille), ["malware", "ransomware"])
        self.assertEqual(
            par_famille["malware"]["logins"], ["jeanne.dupont@entreprise.example"]
        )
        self.assertEqual(
            par_famille["ransomware"]["logins"], ["m.martin@entreprise.example"]
        )
        for famille, corps in par_famille.items():
            self.assertEqual(corps["source"], "harfanglab")
            self.assertIn(famille, corps["reason"])

    def test_meme_fenetre_meme_identifiant_alertes_differentes_identifiant_different(self):
        self.run_pull()
        premiers = sorted(e["json"]["external_id"] for e in self.fake.posts)
        self.fake.posts.clear()
        self.run_pull()
        self.assertEqual(
            sorted(e["json"]["external_id"] for e in self.fake.posts), premiers
        )
        self.assertEqual(len(set(premiers)), 2)
        for identifiant in premiers:
            self.assertLessEqual(len(identifiant), 200)
        self.fake.posts.clear()
        self.fake.alerts.append(alert("a10", "EXEMPLE\\jdupont"))
        self.run_pull()
        suivants = sorted(e["json"]["external_id"] for e in self.fake.posts)
        self.assertNotEqual(suivants, premiers)

    def test_des_alertes_sans_identifiant_ne_se_confondent_pas(self):
        sans_id = alert("", "EXEMPLE\\jdupont")
        del sans_id["id"]
        autre = dict(sans_id, alert_time="2026-12-01T10:00:00Z")
        self.assertNotEqual(self.hl.alert_key(sans_id), self.hl.alert_key(autre))
        self.assertTrue(self.hl.alert_key(sans_id).strip("|"))

    def test_sans_personne_reconnue_rien_n_est_envoye(self):
        self.fake.alerts = [alert("a1", "EXEMPLE\\inconnue"), alert("a2", "SYSTEM$")]
        self.assertEqual(self.run_pull(), 0)
        self.assertEqual(self.fake.posts, [])
        todo = self.hl.plan(self.fake.alerts, self.hl.load_user_map(self.table_path), "high")
        self.assertEqual(todo["unmapped"], {"exemple\\inconnue"})
        self.assertEqual(todo["retained"], 2)

    def test_dry_run_lit_les_alertes_et_n_appelle_pas_humanix(self):
        os.environ.pop("HUMANIX_API_KEY")
        os.environ.pop("HUMANIX_BASE_URL")
        self.assertEqual(self.run_pull("--dry-run"), 0)
        self.assertEqual(len(self.fake.gets), 1)
        self.assertEqual(self.fake.posts, [])

    def test_min_level_elargit_la_selection(self):
        self.run_pull("--min-level", "low")
        malware = [e["json"] for e in self.fake.posts if e["json"]["verdict"] == "malware"]
        self.assertEqual(
            malware[0]["logins"],
            ["jeanne.dupont@entreprise.example", "m.martin@entreprise.example"],
        )

    def test_pas_plus_d_adresses_que_la_route_n_en_accepte(self):
        lignes = "".join(f"u{i};u{i}@entreprise.example\n" for i in range(600))
        self.write_table(lignes)
        self.fake.alerts = [alert(f"a{i}", f"EXEMPLE\\u{i}") for i in range(600)]
        self.run_pull()
        self.assertEqual(len(self.fake.posts), 1)
        self.assertEqual(len(self.fake.posts[0]["json"]["logins"]), 500)

    def test_humanix_refuse_ou_ne_repond_pas(self):
        self.fake.post_answer = FakeResponse(402, {"error": "plan_upgrade_required"})
        self.assertEqual(self.run_pull(), 1)
        self.fake.post_answer = self.fake.RequestException("coupure")
        self.assertEqual(self.run_pull(), 1)
        self.fake.post_answer = FakeResponse(202, ValueError("pas du JSON"))
        self.assertEqual(self.run_pull(), 0)

    def test_une_saison_n_est_suggeree_que_si_l_organisation_l_impose(self):
        self.run_pull()
        for envoi in self.fake.posts:
            self.assertNotIn("trigger_module", envoi["json"])
        self.fake.posts.clear()
        os.environ["HUMANIX_TRIGGER_MODULE"] = "ma-saison"
        self.run_pull()
        self.assertEqual(len(self.fake.posts), 2)
        for envoi in self.fake.posts:
            self.assertEqual(envoi["json"]["trigger_module"], "ma-saison")
            self.assertLessEqual(set(envoi["json"]), ACCEPTED_BY_ROUTE)
        os.environ["HUMANIX_TRIGGER_MODULE"] = "Pas Un Slug"
        self.fake.gets.clear()
        with self.assertRaises(SystemExit):
            self.run_pull()
        self.assertEqual(self.fake.gets, [])

    def test_le_sens_push_n_existe_plus(self):
        with contextlib.redirect_stderr(io.StringIO()) as erreur:
            with self.assertRaises(SystemExit) as refus:
                self.hl.main(["push", "--framework", "NIS2"])
        self.assertIn("push", erreur.getvalue())
        self.assertEqual(refus.exception.code, 2)
        self.assertEqual(self.fake.gets + self.fake.posts, [])

    def test_fenetre_positive(self):
        with contextlib.redirect_stderr(io.StringIO()):
            with self.assertRaises(SystemExit):
                self.run_pull("--hours", "0")
        self.assertEqual(self.fake.gets, [])


if __name__ == "__main__":
    unittest.main()
