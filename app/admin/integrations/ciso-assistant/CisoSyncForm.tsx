"use client";
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Client component qui orchestre :
//   1. Form de configuration (server action saveConnection)
//   2. Bouton "Tester la connexion" (server action testConnection)
//   3. Bouton "Supprimer la connexion" (server action deleteConnection)
//   4. Selector framework + bouton "Synchroniser" (server action startSync)
//   5. Affiche le <CisoSyncTerminal> apres clic sur "Synchroniser"
//
// L'etat est minimal : tout est cote serveur (DB), on rerend la page via
// revalidatePath() apres chaque action. Seul le runId actif de la sync en
// cours est state local, pour pouvoir afficher le terminal SSE.
//
// La connexion se fait par un jeton d'acces personnel CISO Assistant. Le
// formulaire ne le recoit jamais : il sait seulement s'il y en a un
// (`hasToken`). Champ vide a la modification = jeton conserve.

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  saveConnection,
  testConnection,
  deleteConnection,
  startSync,
} from "./actions";
import CisoSyncTerminal from "./CisoSyncTerminal";
import { dateHeureParis } from "@/lib/date-paris";
// ./token n'importe rien : ce composant part au navigateur, il ne doit pas y
// emmener le client de l'API (undici, node:dns).
import { TOKEN_REQUIRED_MESSAGE } from "@/lib/ciso-assistant/token";

type ExistingConnection = {
  baseUrl: string;
  /** La connexion enregistree a-t-elle un jeton ? Le jeton, lui, ne vient pas. */
  hasToken: boolean;
  folderName: string;
  ownerEmail: string | null;
  verifySSL: boolean;
  createAppliedControls: boolean;
  createFindings: boolean;
  createRiskScenarios: boolean;
  syncOwnerAsActor: boolean;
  createIncidents: boolean;
  pushMetrologySamples: boolean;
  syncGroupsAsTeams: boolean;
  enableLiveMode: boolean;
  lastLiveSyncAt: string | null;
  lastLiveSyncEvent: string | null;
  liveSyncCount: number;
  createWorkforceAsset: boolean;
  syncThreats: boolean;
  createDashboard: boolean;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  lastTestError: string | null;
};

export default function CisoSyncForm({
  existing,
  frameworks,
  testStatusLabels,
}: {
  existing: ExistingConnection | null;
  frameworks: string[];
  testStatusLabels: Record<string, string>;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [toast, setToast] = useState<{
    kind: "ok" | "err";
    text: string;
    detail?: string;
  } | null>(null);
  const [framework, setFramework] = useState(frameworks[0]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  // Connexion enregistree avant le passage au jeton : a reconfigurer.
  const tokenMissing = existing !== null && !existing.hasToken;

  const onSave = async (formData: FormData) => {
    setToast(null);
    try {
      const result = await saveConnection(formData);
      if (!result.ok) {
        setToast({ kind: "err", text: result.message });
        return;
      }
      setToast({ kind: "ok", text: "Connexion enregistrée." });
      router.refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setToast({ kind: "err", text: msg });
    }
  };

  const onTest = () => {
    setToast(null);
    startTransition(async () => {
      try {
        const result = await testConnection();
        setToast({
          kind: result.ok ? "ok" : "err",
          text: result.message,
          detail: result.detail,
        });
        router.refresh();
      } catch (err) {
        setToast({
          kind: "err",
          text: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };

  const onDelete = () => {
    if (!confirm("Supprimer la connexion CISO Assistant ?")) return;
    startTransition(async () => {
      try {
        await deleteConnection();
        setToast({ kind: "ok", text: "Connexion supprimée." });
        router.refresh();
      } catch (err) {
        setToast({
          kind: "err",
          text: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };

  const onSync = () => {
    setToast(null);
    setActiveRunId(null);
    const fd = new FormData();
    fd.set("framework", framework);
    startTransition(async () => {
      try {
        const { runId } = await startSync(fd);
        setActiveRunId(runId);
      } catch (err) {
        setToast({
          kind: "err",
          text: err instanceof Error ? err.message : String(err),
        });
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* ============ Form configuration ============ */}
      <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-sm">
        <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-1">
          Configuration de la connexion
        </h2>
        <p className="text-sm text-gray-600 dark:text-gray-400 mb-5">
          Renseignez l'URL de votre instance et un jeton d'accès personnel CISO
          Assistant. La personne qui crée le jeton doit pouvoir y créer un
          folder et des evidences. Le jeton est chiffré en AES-256-GCM en base,
          et n'est jamais réaffiché.
        </p>

        {tokenMissing && (
          <div
            role="alert"
            className="mb-5 p-4 rounded-lg bg-amber-50 dark:bg-amber-900/15 border border-amber-300 dark:border-amber-800/50 text-sm text-amber-900 dark:text-amber-200"
          >
            <p className="font-bold">{TOKEN_REQUIRED_MESSAGE}</p>
            <p className="mt-1">
              Cette connexion a été enregistrée avec un compte et un mot de
              passe. La route de connexion qu'elle employait a été retirée de
              CISO Assistant à sa version 3.18.3. Tant qu'aucun jeton n'est
              saisi ci-dessous, rien n'est envoyé : ni synchronisation, ni mode
              temps réel.
            </p>
          </div>
        )}

        <form action={onSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block">
              <span className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                URL de base
              </span>
              <input
                type="url"
                name="baseUrl"
                required
                defaultValue={existing?.baseUrl ?? ""}
                placeholder="https://ciso.client.fr"
                className="w-full rounded-lg border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Nom du folder côté CISO Assistant
              </span>
              <input
                type="text"
                name="folderName"
                defaultValue={existing?.folderName ?? "Humanix Académie"}
                className="w-full rounded-lg border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
              />
            </label>
            <label className="block md:col-span-2">
              <span className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Jeton d'accès personnel
              </span>
              <input
                type="password"
                name="token"
                autoComplete="off"
                spellCheck={false}
                required={!existing?.hasToken}
                placeholder={
                  existing?.hasToken
                    ? "(inchangé si laissé vide)"
                    : "Collez ici le jeton créé dans CISO Assistant"
                }
                className="w-full rounded-lg border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm font-mono"
              />
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                Où le créer dans CISO Assistant : icône du profil, « My profile
                », « Settings », onglet « Security settings », bloc « Personal
                Access Tokens », bouton « Generate new token » (chemin relevé
                dans la version 4.3.5 ; le jeton existe depuis la version
                2.5.8). Il n'est affiché qu'une fois, à sa création. Sa durée se
                choisit de 1 à 365 jours, 30 par défaut ; une personne ne peut
                pas avoir plus de cinq jetons en cours, et un compte « tiers »
                n'y a pas droit.
              </span>
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                Le jeton expire : à l'échéance, la synchronisation s'arrête
                jusqu'à la saisie d'un nouveau jeton.
              </span>
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                Sur l'offre hébergée par l'éditeur de CISO Assistant, l'API
                n'est ouverte qu'aux adresses autorisées (« Settings », «
                Infrastructure ») : tant que l'adresse d'où part cette
                plateforme n'y figure pas, aucun appel n'aboutit.
              </span>
            </label>
            <label className="block md:col-span-2">
              <span className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Email du responsable désigné{" "}
                <span className="text-gray-400">
                  (optionnel - RSSI ou DPO du tenant)
                </span>
              </span>
              <input
                type="email"
                name="ownerEmail"
                defaultValue={existing?.ownerEmail ?? ""}
                placeholder="rssi@client.fr"
                className="w-full rounded-lg border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
              />
              <span className="block text-xs text-gray-500 dark:text-gray-400 mt-1">
                Embedded dans la description de chaque evidence - exigence audit
                ISO 27001 §7.5 (informations documentées).
              </span>
            </label>
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
            <input
              type="checkbox"
              name="verifySSL"
              defaultChecked={existing?.verifySSL ?? true}
              className="rounded border-gray-300 dark:border-slate-600 text-primary-500"
            />
            Vérifier le certificat SSL (décocher uniquement en dev local avec
            cert auto-signé)
          </label>

          {/* ============ Extensions optionnelles (v1.3) ============ */}
          <fieldset className="rounded-xl border border-gray-200 dark:border-slate-700 p-4 mt-2">
            <legend className="px-2 text-xs font-bold uppercase tracking-wider text-primary-500 dark:text-accent-300">
              Extensions optionnelles
            </legend>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-3 -mt-1">
              Désactivées par défaut. Chacune fonctionne indépendamment - la
              sync des evidences continue normalement si CISO Assistant refuse
              l'une d'elles.
            </p>
            <div className="space-y-3">
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createAppliedControls"
                  defaultChecked={existing?.createAppliedControls ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Créer un AppliedControl</strong> par framework.
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Un contrôle "Programme de sensibilisation Humanix" agrège
                    toutes les evidences poussées. Sémantique GRC plus propre
                    pour un RSSI.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createFindings"
                  defaultChecked={existing?.createFindings ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Générer des Findings</strong> pour les contrôles non
                  conformes.
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    À chaque sync, chaque contrôle en statut{" "}
                    <code>partial</code> ou <code>non_compliant</code> crée un
                    Finding actionnable côté CISO Assistant (priorité P1/P2, ETA
                    +12 mois, owner désigné).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createRiskScenarios"
                  defaultChecked={existing?.createRiskScenarios ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Générer un RiskScenario</strong> si la couche humaine
                  est sous-formée.
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Déclenché si {">"}30% des contrôles sont{" "}
                    <code>non_compliant</code> OU 2+ en <code>partial</code>.
                    Crée un scénario "Compromission via couche humaine" sous un
                    RiskAssessment Humanix (nécessite une RiskMatrix préchargée
                    côté CISO Assistant).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="syncOwnerAsActor"
                  defaultChecked={existing?.syncOwnerAsActor ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Synchroniser le responsable</strong> comme Actor CISO
                  Assistant.
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    L'<em>email du responsable</em> ci-dessus est résolu côté
                    CISO Assistant (User créé s'il n'existe pas), puis son Actor
                    est assigné comme owner sur chaque evidence et finding
                    générés. Nécessite des permissions admin sur l'instance CISO
                    Assistant pour la création de User. Si aucun Actor ne lui
                    correspond, aucun owner n'est envoyé, et le journal de
                    synchronisation le signale.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createIncidents"
                  defaultChecked={existing?.createIncidents ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Ouvrir un Incident</strong> en cas de signal critique
                  (≥1 contrôle non conforme).
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Crée un Incident SEV3 <em>"Risque humain"</em> côté CISO
                    Assistant à chaque sync où au moins un contrôle est{" "}
                    <code>non_compliant</code>. Idempotent par jour (ref_id{" "}
                    <code>
                      humanix-{"{"}framework{"}"}-YYYY-MM-DD
                    </code>
                    ). Sert d'alerte proactive type NIS2 §23, sans préjuger
                    d'une compromission effective.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="pushMetrologySamples"
                  defaultChecked={existing?.pushMetrologySamples ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Pousser les métriques dans le temps</strong>{" "}
                  (Metrology dashboards).
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    À chaque sync, crée 6 séries temporelles dans le module
                    Metrology de CISO Assistant : score de maturité humaine,
                    taux de complétion, taux de signalement phishing, nombre de
                    contrôles conformes / partiels / non conformes. Le RSSI, DSI
                    ou DPO visualise l'évolution dans les dashboards natifs CISO
                    Assistant.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="syncGroupsAsTeams"
                  defaultChecked={existing?.syncGroupsAsTeams ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Synchroniser les équipes</strong> (Groups Humanix →
                  Teams CISO Assistant).
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Crée une Team CISO Assistant par Group Humanix (Compta, RH,
                    Dev, Commercial...). Le RSSI peut ensuite assigner findings
                    et incidents par équipe nativement. Les membres ne sont pas
                    pushés automatiquement (cf. demande 1 du document roadmap
                    intuitem).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="enableLiveMode"
                  defaultChecked={existing?.enableLiveMode ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Live Mode</strong> - sync temps réel sur événements{" "}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wider">
                    v2.0
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Déclenche une mini-sync incrémentale vers CISO Assistant à
                    chaque événement métier Humanix :{" "}
                    <code>episode.completed</code>,{" "}
                    <code>phishing.reported</code>,{" "}
                    <code>phishing.user_clicked</code>. Debouncée à 5 secondes
                    pour éviter les rafales (50 utilisateurs qui terminent un
                    module en 30 s = 1 seule sync). Le RSSI voit le score
                    remonter en direct pendant une présentation COMEX. Nécessite
                    d'avoir lancé au moins une sync manuelle d'un framework au
                    préalable (sinon no-op).
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createWorkforceAsset"
                  defaultChecked={existing?.createWorkforceAsset ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Asset « Workforce »</strong> - couche humaine comme
                  asset GRC{" "}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
                    v2.2
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Crée un Asset primary{" "}
                    <em>« Personnel · Couche humaine Humanix Académie »</em>{" "}
                    dans le folder. Permet de cibler explicitement la couche
                    humaine sur les RiskScenarios, Findings et Incidents.
                    Idempotent par nom.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="syncThreats"
                  defaultChecked={existing?.syncThreats ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Catalogue de 15 menaces humaines</strong> - FOVI,
                  deepfake CEO, smishing…{" "}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
                    v2.2
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Pousse les 15 menaces humaines Humanix (spear phishing
                    finance, fraude au président, vishing CFO, smishing,
                    quishing, deepfake CEO, password reuse, shadow IT,
                    tailgating, fuite RGPD, fuite secrets dev, etc.) comme{" "}
                    <code>Threat</code> entities. Le RSSI peut les linker à ses
                    RiskScenarios (M2M <code>threats</code>) sans avoir à
                    charger la stored-library manuellement.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                <input
                  type="checkbox"
                  name="createDashboard"
                  defaultChecked={existing?.createDashboard ?? false}
                  className="rounded border-gray-300 dark:border-slate-600 text-primary-500 mt-0.5"
                />
                <span>
                  <strong>Dashboard pré-cuisiné</strong> - vue agrégée 6 widgets{" "}
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-900/30 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider">
                    v2.2
                  </span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    Crée un Dashboard <em>« Cockpit Humanix Académie »</em> avec
                    6 widgets pointant sur les MetricInstances Humanix : jauge
                    score maturité, KPI cards complétion / signalement phishing,
                    line chart évolution 90 j, sparklines conformes / non
                    conformes.{" "}
                    <strong>Nécessite pushMetrologySamples actif</strong> (sinon
                    les widgets n'ont pas de cible).
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={pending}
              className="px-4 py-2 rounded-lg bg-primary-500 hover:bg-primary-600 disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition"
            >
              Enregistrer
            </button>
            {existing && (
              <>
                <button
                  type="button"
                  onClick={onTest}
                  disabled={pending}
                  className="px-4 py-2 rounded-lg bg-white dark:bg-slate-800 border border-gray-300 dark:border-slate-600 hover:bg-gray-50 dark:hover:bg-slate-700 disabled:opacity-50 text-gray-800 dark:text-gray-200 text-sm font-medium transition"
                >
                  Tester la connexion
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  disabled={pending}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                >
                  Supprimer la connexion
                </button>
              </>
            )}
          </div>
        </form>

        {existing?.lastTestedAt && (
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-4">
            Dernier test : {dateHeureParis(existing.lastTestedAt)} -{" "}
            <span
              className={
                existing.lastTestStatus === "ok"
                  ? "text-emerald-600 dark:text-emerald-400 font-medium"
                  : "text-red-600 dark:text-red-400 font-medium"
              }
            >
              {testStatusLabels[existing.lastTestStatus ?? ""] ??
                existing.lastTestStatus}
            </span>
            {existing.lastTestError && (
              <span className="block text-red-500 dark:text-red-400 mt-0.5 font-mono">
                {existing.lastTestError}
              </span>
            )}
          </p>
        )}

        {existing?.enableLiveMode && (
          <div className="mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-900/15 border border-amber-200 dark:border-amber-800/40 flex items-center gap-3">
            <span className="relative inline-flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75"></span>
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-500"></span>
            </span>
            <div className="text-xs text-amber-900 dark:text-amber-200 flex-1">
              <span className="font-bold uppercase tracking-wider">
                Live Mode actif
              </span>
              {existing.lastLiveSyncAt ? (
                <span className="block mt-0.5">
                  Dernière mini-sync : {dateHeureParis(existing.lastLiveSyncAt)}
                  {existing.lastLiveSyncEvent && (
                    <>
                      {" "}
                      - événement{" "}
                      <code className="font-mono">
                        {existing.lastLiveSyncEvent}
                      </code>
                    </>
                  )}{" "}
                  • {existing.liveSyncCount} mini-sync(s) cumulée(s)
                </span>
              ) : (
                <span className="block mt-0.5">
                  Aucune mini-sync déclenchée pour l'instant. Lancez une sync
                  manuelle d'un framework au moins une fois, puis les événements
                  métier déclencheront automatiquement les rafraîchissements.
                </span>
              )}
            </div>
          </div>
        )}

        {toast && (
          <div
            className={`mt-4 p-3 rounded-lg text-sm ${
              toast.kind === "ok"
                ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-800 dark:text-emerald-300"
                : "bg-red-50 dark:bg-red-900/20 text-red-800 dark:text-red-300"
            }`}
          >
            <div className="font-medium">{toast.text}</div>
            {toast.detail && (
              <div className="font-mono text-xs mt-1 opacity-80">
                {toast.detail}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ============ Bouton Synchroniser ============ */}
      {existing && existing.hasToken && existing.lastTestStatus === "ok" && (
        <section className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-gray-200 dark:border-slate-700 shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white mb-1">
            Synchroniser un framework
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            Choisissez un référentiel et lancez la sync. Le déroulement
            s'affiche en live.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Framework
              </span>
              <select
                value={framework}
                onChange={(e) => setFramework(e.target.value)}
                className="rounded-lg border-gray-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white text-sm"
              >
                {frameworks.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={onSync}
              disabled={pending || activeRunId !== null}
              className="px-5 py-2 rounded-lg bg-accent-500 hover:bg-accent-600 disabled:opacity-50 text-white text-sm font-bold shadow-sm transition"
            >
              {pending ? "Démarrage…" : "Synchroniser maintenant"}
            </button>
          </div>
        </section>
      )}

      {/* ============ Terminal SSE live ============ */}
      {activeRunId && (
        <section className="space-y-2">
          <CisoSyncTerminal
            runId={activeRunId}
            onDone={() => {
              router.refresh(); // rafraichit le tableau historique
              // On garde activeRunId pour que le user puisse voir le log final.
            }}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setActiveRunId(null)}
              className="text-xs text-gray-500 dark:text-gray-400 hover:underline"
            >
              Fermer le terminal
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
