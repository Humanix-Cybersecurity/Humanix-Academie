# humanix-splunk-connector

Connecteur autonome qui pousse les preuves de conformité Humanix Académie vers **Splunk** via HEC (HTTP Event Collector).

## À quoi ça sert

À chaque exécution (une par jour suffit : l'export est limité à dix appels par heure), votre Splunk reçoit un événement par contrôle du référentiel choisi : son statut (conforme, partiel, non conforme) et sa mesure de 0 à 1 pour tout votre espace. Vous pouvez :

- suivre l'évolution du score par référentiel ou par catégorie de contrôle ;
- alerter quand un contrôle devient non conforme (`severity_id>=7`) ;
- croiser ces événements avec vos autres journaux.

L'export ne contient aucune donnée par personne ni par service, et le dossier ne fournit pas de tableau de bord : seulement sept recherches à recopier (`searches.spl`).

Ce connecteur a été écrit d'après la documentation de Splunk. **Il n'a été essayé contre aucun Splunk réel**, et les recherches n'ont été lancées dans aucun Splunk : commencez par `--dry-run`, puis relisez un premier événement.

## Pré-requis

- Python 3.10+
- Splunk Enterprise ou Splunk Cloud Platform, avec HEC (HTTP Event Collector)
- Une clé API Humanix (plan Pro ou supérieur)

## Configuration côté Splunk

1. En Splunk Enterprise, activer HEC : **Settings → Data Inputs → HTTP Event Collector → Global Settings**, « All Tokens » sur « Enabled ». En Splunk Cloud Platform, HEC est déjà actif.
2. Créer le jeton : **Settings → Add Data → monitor → HTTP Event Collector**.
3. Nom : `humanix-academie`. Index : `security_compliance` (recommandé) ou `main`.
4. Le type de source `humanix:compliance:evidence` est posé par l'export Humanix dans chaque événement : inutile de le régler dans Splunk.
5. Le jeton généré (un GUID) est `SPLUNK_HEC_TOKEN`.
6. L'adresse est `SPLUNK_HEC_URL` : `https://<hôte>:8088` en Splunk Enterprise ; `https://http-inputs-<hôte>.splunkcloud.com:443` en Splunk Cloud Platform sur AWS (`http-inputs.<hôte>` sur Google Cloud et Azure).

## Le format

Les événements sont ceux de l'export `splunk-cim-v1` de Humanix : du JSON pour HEC, un objet par ligne. Ce nom est celui de notre format, pas une version du Common Information Model de Splunk. Sept champs portent un nom du CIM (`action`, `app`, `vendor_product`, `severity`, `severity_id`, `signature`, `signature_id`) ; les autres sont propres à Humanix (`tenant_name`, `framework`, `control_ref`, `compliance_status`, `compliance_score`…). Aucune étiquette n'est posée : ces événements n'entrent dans aucun modèle de données du CIM.

## Installation

```bash
pip install -r requirements.txt
cp .env.sample .env
# renseigner .env
```

## Utilisation

```bash
# 1. Test à blanc
set -a && source .env && set +a
python humanix_splunk_connector.py --framework ISO27001:2022 --dry-run

# 2. Si OK : envoi réel
python humanix_splunk_connector.py --framework NIS2

# 3. Cron quotidien
0 6 * * * cd /opt/humanix-splunk && set -a && . ./.env && set +a && python humanix_splunk_connector.py --framework NIS2 >> /var/log/humanix-splunk.log 2>&1
```

## Exemples de recherches

Les sept recherches de `searches.spl` se recopient une à une. Trois d'entre elles :

```spl
sourcetype="humanix:compliance:evidence"
| stats avg(compliance_score) as avg_score by framework
```

```spl
sourcetype="humanix:compliance:evidence" compliance_status=non_compliant
| table _time tenant_name framework control_ref control_name
```

```spl
sourcetype="humanix:compliance:evidence" severity_id>=7
| stats count by tenant_name, control_ref
| where count > 1
```

La dernière compte les contrôles restés non conformes sur plusieurs exports ; elle ne mesure pas une dégradation.

## Licence

MIT.

## Support

Spec format : `lib/siem-formatters.ts` dans le repo Humanix · Bug : security@humanix-cybersecurity.fr
