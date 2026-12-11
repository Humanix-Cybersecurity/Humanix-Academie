"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Player du Mode Enqueteur.
//
// State machine :
//   - "brief"    : affiche le brief + bouton "Démarrer l'enquête"
//   - "playing"  : timer + piece + bouton submit. Deux facons de jouer :
//       * mode "piece" (mail, SMS, publication ou profil social dont tous
//         les signaux sont ancres) :
//         on marque les morceaux de la piece, avec un nombre de marqueurs
//         compte ; aucune liste ne souffle les reponses ;
//       * mode "liste" (les autres scenarios) : cases a cocher.
//     Si le scenario porte une `decision`, l'apprenant dit aussi ce
//     qu'il fait de la piece.
//   - "submitting" : appel a la server action submitInvestigation
//   - "results"  : score + breakdown + bouton "Voir le débrief"
//   - "debrief"  : explications red flags + distractors + CTA suivant
//
// La logique de scoring est partagee avec le serveur via computeScore
// (lib/investigations/types.ts) - on calcule cote client pour
// affichage immediat MAIS le serveur recompute pour eviter la
// triche par dev tools (cf. server action submitInvestigation).

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { Investigation } from "@/lib/investigations/types";
import { computeScore } from "@/lib/investigations/types";
import {
  buildPieces,
  isPieceMode,
  markerBudget,
  resolveMarks,
  type Piece,
} from "@/lib/investigations/pieces";
import MediaMockup from "./MediaMockup";
import EmailPiece from "./EmailPiece";
import SmsPiece from "./SmsPiece";
import LinkedInPiece from "./LinkedInPiece";
import FacebookPiece from "./FacebookPiece";
import XProfilePiece from "./XProfilePiece";
import InstagramProfilePiece from "./InstagramProfilePiece";
import ScenePiece from "./ScenePiece";
import MarkdownView from "@/components/MarkdownView";

const ZONE_LABELS: Record<string, string> = {
  from: "Expéditeur",
  fromEmail: "Adresse",
  to: "Destinataire",
  subject: "Objet",
  sentAt: "Date",
  receivedAt: "Date",
  body: "Message",
  attachment: "Pièce jointe",
  link: "Lien",
  detail: "Détail",
  author: "Auteur",
  headline: "Titre",
  timeAgo: "Date",
  location: "Lieu",
  photo: "Photo",
  displayName: "Nom",
  handle: "Identifiant",
  bio: "Bio",
  website: "Site",
  joinedDate: "Inscription",
  followers: "Abonnés",
  following: "Abonnements",
  post: "Publication",
  postLocation: "Lieu",
  scene: "Dans la scène",
};

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 90 ? `${flat.slice(0, 90)}…` : flat;
}

type Phase = "brief" | "playing" | "submitting" | "results" | "debrief";

type Props = {
  investigation: Investigation;
  // Server action passee en prop (Next.js 15 pattern). Permet de tester
  // le composant en isolation avec une fake function.
  submitAction: (payload: {
    scenarioSlug: string;
    foundIds: string[];
    distractorIds: string[];
    durationSeconds: number;
  }) => Promise<{
    ok: boolean;
    score?: number;
    maxScore?: number;
    passed?: boolean;
    error?: string;
  }>;
};

export default function InvestigationPlayer({
  investigation,
  submitAction,
}: Props) {
  const [phase, setPhase] = useState<Phase>("brief");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  // IDs coches par l'utilisateur (red flags ET distractors melanges
  // dans une seule liste, comme dans la UI).
  const [checked, setChecked] = useState<Set<string>>(new Set());
  // Mode "piece" : identifiants des morceaux marques.
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [decisionId, setDecisionId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Ce qui a ete envoye au serveur : sert au debrief dans les deux modes.
  const [answer, setAnswer] = useState<{
    foundIds: string[];
    distractorIds: string[];
    neutralCount: number;
  } | null>(null);

  const pieceMap = useMemo(
    () => (isPieceMode(investigation) ? buildPieces(investigation) : null),
    [investigation],
  );
  const budget = markerBudget(investigation);
  const decision = investigation.decision;
  const chosen = decision?.options.find((o) => o.id === decisionId) ?? null;
  const [serverResult, setServerResult] = useState<{
    score: number;
    maxScore: number;
    passed: boolean;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Liste melangee + memoisee : red flags + distractors melanges
  // une seule fois au mount pour eviter le shuffling a chaque render.
  const shuffledItems = useMemo(() => {
    const all = [
      ...investigation.redFlags.map((rf) => ({
        id: rf.id,
        label: rf.label,
        isRedFlag: true as const,
      })),
      ...investigation.distractors.map((d) => ({
        id: d.id,
        label: d.label,
        isRedFlag: false as const,
      })),
    ];
    // Fisher-Yates shuffle deterministe a partir du slug (seed) pour
    // que tous les users voient le meme ordre - facilite le support
    // ("clique sur la 3e case", peer learning).
    // Hash simple sur le slug pour seed pseudo-random.
    const seed = investigation.slug
      .split("")
      .reduce((acc, c) => acc + c.charCodeAt(0), 0);
    let rng = seed;
    const next = () => {
      rng = (rng * 9301 + 49297) % 233280;
      return rng / 233280;
    };
    const arr = [...all];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, [investigation]);

  // Timer
  useEffect(() => {
    if (phase !== "playing" || startedAt === null) return;
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startedAt) / 1000));
    }, 500);
    return () => window.clearInterval(id);
  }, [phase, startedAt]);

  // Chaque phase est un nouvel ecran : on le reprend par le haut. Sans
  // cela, valider en bas d'un long mail laisse l'apprenant sur le pied
  // de page.
  useEffect(() => {
    if (phase === "brief" || phase === "submitting") return;
    window.scrollTo({ top: 0 });
  }, [phase]);

  function start() {
    setStartedAt(Date.now());
    setChecked(new Set());
    setMarked(new Set());
    setDecisionId(null);
    setNotice(null);
    setAnswer(null);
    setError(null);
    setPhase("playing");
  }

  function toggle(id: string) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleMark(piece: Piece) {
    setNotice(null);
    if (!marked.has(piece.id) && marked.size >= budget) {
      setNotice(
        "Plus de marqueur disponible : retires-en un pour en poser un autre.",
      );
      return;
    }
    setMarked((prev) => {
      const next = new Set(prev);
      if (next.has(piece.id)) next.delete(piece.id);
      else next.add(piece.id);
      return next;
    });
  }

  async function submit() {
    if (phase !== "playing") return;
    if (decision && !chosen) {
      setNotice("Choisis d'abord ta décision.");
      return;
    }
    setNotice(null);
    setPhase("submitting");
    let foundIds: string[];
    let distrIds: string[];
    let neutralCount = 0;
    if (pieceMap) {
      const resolved = resolveMarks(pieceMap, marked);
      foundIds = resolved.foundIds;
      distrIds = resolved.distractorIds;
      neutralCount = resolved.neutralPieceIds.length;
    } else {
      const allIds = [...checked];
      const redFlagIds = investigation.redFlags.map((rf) => rf.id);
      const distractorIds = investigation.distractors.map((d) => d.id);
      foundIds = allIds.filter((id) => redFlagIds.includes(id));
      distrIds = allIds.filter((id) => distractorIds.includes(id));
    }
    try {
      const result = await submitAction({
        scenarioSlug: investigation.slug,
        foundIds,
        distractorIds: distrIds,
        durationSeconds: elapsedSec,
      });
      if (!result.ok) {
        setError(result.error ?? "Erreur inconnue");
        setPhase("playing");
        return;
      }
      // Fallback si le serveur n'a pas renvoye score/max (degraded mode)
      const local = computeScore(investigation, {
        foundIds,
        distractorIds: distrIds,
      });
      setAnswer({ foundIds, distractorIds: distrIds, neutralCount });
      setServerResult({
        score: result.score ?? local.score,
        maxScore: result.maxScore ?? local.maxScore,
        passed: result.passed ?? local.passed,
      });
      setPhase("results");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur inconnue");
      setPhase("playing");
    }
  }

  const nothingSelected = pieceMap ? marked.size === 0 : checked.size === 0;

  // Morceaux marques, dans l'ordre de la piece, avec le nom de leur zone.
  const markedPieces = pieceMap
    ? pieceMap.zones.flatMap((z) =>
        z.pieces
          .filter((p) => marked.has(p.id))
          .map((piece) => ({
            piece,
            where:
              piece.realHref !== undefined
                ? "Lien"
                : z.zone === "scene"
                  ? ZONE_LABELS.scene
                  : (z.name ?? ZONE_LABELS[z.zone]),
          })),
      )
    : [];

  function renderPiece(reveal: boolean) {
    if (!pieceMap) return null;
    const interaction = {
      marked,
      reveal,
      foundIds: new Set(answer?.foundIds ?? []),
      disabled: phase !== "playing",
      onToggle: toggleMark,
    };
    const media = investigation.media;
    switch (media.type) {
      case "email-mockup":
        return <EmailPiece media={media} map={pieceMap} {...interaction} />;
      case "sms-mockup":
        return <SmsPiece map={pieceMap} {...interaction} />;
      case "linkedin-mockup":
        return <LinkedInPiece media={media} map={pieceMap} {...interaction} />;
      case "facebook-mockup":
        return <FacebookPiece media={media} map={pieceMap} {...interaction} />;
      case "x-profile-mockup":
        return <XProfilePiece media={media} map={pieceMap} {...interaction} />;
      case "instagram-profile-mockup":
        return (
          <InstagramProfilePiece
            media={media}
            map={pieceMap}
            {...interaction}
          />
        );
      case "photo-office-mockup":
        return <ScenePiece media={media} map={pieceMap} {...interaction} />;
      default:
        return null;
    }
  }

  // ============== Phase: brief ==============
  if (phase === "brief") {
    return (
      <div className="max-w-4xl mx-auto space-y-6">
        <header className="text-center">
          <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-2">
            🔍 Mode Enquêteur ·{" "}
            {investigation.investigationType.toLowerCase().replace("_", " ")}
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-primary-500 dark:text-accent-300">
            {investigation.title}
          </h1>
          <div className="flex items-center justify-center gap-3 text-sm text-gray-600 dark:text-gray-300 mt-2">
            <span>{"⭐".repeat(investigation.difficulty)}</span>
            <span aria-hidden="true">·</span>
            <span>~{investigation.durationSeconds}s</span>
            <span aria-hidden="true">·</span>
            <span>+{investigation.xpReward} XP max</span>
          </div>
        </header>
        <div className="bg-accent-50 dark:bg-accent-950/30 border-2 border-accent-200 dark:border-accent-900/50 rounded-2xl p-5">
          <MarkdownView content={investigation.brief} />
        </div>
        <div className="flex justify-center">
          <button
            type="button"
            onClick={start}
            className="btn-primary text-base px-6 py-3"
          >
            Démarrer l'enquête →
          </button>
        </div>
      </div>
    );
  }

  // ============== Phase: playing / submitting ==============
  if (phase === "playing" || phase === "submitting") {
    const isOver = elapsedSec > investigation.durationSeconds;
    return (
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex items-center justify-between gap-3 flex-wrap">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-primary-500 dark:text-accent-300">
            🔍 {investigation.title}
          </h1>
          <div
            className={`flex items-center gap-2 font-mono text-sm px-3 py-1.5 rounded-lg ${
              isOver
                ? "bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-200"
                : "bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-200"
            }`}
            aria-live="polite"
          >
            <span aria-hidden="true">⏱</span>
            <span>{elapsedSec}s</span>
            <span className="opacity-50">
              / ~{investigation.durationSeconds}s
            </span>
          </div>
        </header>

        {pieceMap ? (
          <>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Clique sur tout ce qui te paraît anormal ou trop bavard. Tu as{" "}
              {budget} marqueurs : assez pour tout trouver, pas pour tout
              marquer.
            </p>
            {renderPiece(false)}
            <section
              aria-labelledby="carnet-title"
              className="bg-white dark:bg-slate-900 border-2 border-gray-200 dark:border-slate-700 rounded-2xl p-5"
            >
              <div className="flex items-baseline justify-between gap-3 flex-wrap mb-3">
                <h2
                  id="carnet-title"
                  className="font-display text-lg font-bold text-primary-500 dark:text-accent-300"
                >
                  Ton carnet d&apos;enquête
                </h2>
                <p
                  className="text-sm font-mono text-gray-600 dark:text-gray-300"
                  aria-live="polite"
                >
                  {marked.size} / {budget} marqueurs posés
                </p>
              </div>
              {markedPieces.length === 0 ? (
                <p className="text-sm text-gray-500 dark:text-gray-400">
                  Rien de marqué pour l&apos;instant.
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {markedPieces.map(({ piece, where }) => (
                    <li
                      key={piece.id}
                      className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-100"
                    >
                      <span className="shrink-0 text-xs mt-0.5 px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-gray-300">
                        {where}
                      </span>
                      <span className="flex-1 min-w-0 break-words">
                        {excerpt(piece.text)}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleMark(piece)}
                        disabled={phase === "submitting"}
                        className="shrink-0 text-xs underline text-gray-500 dark:text-gray-400 hover:text-accent-600"
                      >
                        Retirer
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        ) : (
          <>
            {/* Media */}
            <MediaMockup media={investigation.media} />

            {/* Checkboxes */}
            <section
              aria-labelledby="flags-title"
              className="bg-white dark:bg-slate-900 border-2 border-gray-200 dark:border-slate-700 rounded-2xl p-5"
            >
              <h2
                id="flags-title"
                className="font-display text-lg font-bold text-primary-500 dark:text-accent-300 mb-3"
              >
                Quels signaux suspects identifies-tu ?
              </h2>
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                Coche tout ce qui te paraît anormal. Attention aux faux positifs
                - sur-alarmer pénalise le score.
              </p>
              <ul className="space-y-2">
                {shuffledItems.map((item) => (
                  <li key={item.id}>
                    <label className="flex items-start gap-3 p-3 rounded-xl border-2 border-gray-200 dark:border-slate-700 hover:border-accent-300 dark:hover:border-accent-700 hover:bg-accent-50/50 dark:hover:bg-accent-950/20 cursor-pointer transition-colors">
                      <input
                        type="checkbox"
                        checked={checked.has(item.id)}
                        onChange={() => toggle(item.id)}
                        disabled={phase === "submitting"}
                        className="mt-0.5 w-5 h-5 rounded border-gray-300 dark:border-slate-600 text-accent-500 focus:ring-accent-500"
                      />
                      <span className="text-sm text-gray-800 dark:text-gray-100 leading-relaxed">
                        {item.label}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}

        {decision && (
          <fieldset className="bg-white dark:bg-slate-900 border-2 border-gray-200 dark:border-slate-700 rounded-2xl p-5">
            <legend className="font-display text-lg font-bold text-primary-500 dark:text-accent-300 px-1">
              {decision.question ?? "Et maintenant, que fais-tu ?"}
            </legend>
            <div className="grid gap-2 sm:grid-cols-2 mt-2">
              {decision.options.map((o) => (
                <label
                  key={o.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border-2 cursor-pointer transition-colors ${
                    decisionId === o.id
                      ? "border-accent-500 bg-accent-50 dark:bg-accent-950/40"
                      : "border-gray-200 dark:border-slate-700 hover:border-accent-300 dark:hover:border-accent-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="decision"
                    value={o.id}
                    checked={decisionId === o.id}
                    onChange={() => {
                      setDecisionId(o.id);
                      setNotice(null);
                    }}
                    disabled={phase === "submitting"}
                    className="mt-0.5 w-5 h-5 border-gray-300 dark:border-slate-600 text-accent-500 focus:ring-accent-500"
                  />
                  <span className="text-sm text-gray-800 dark:text-gray-100 leading-relaxed">
                    {o.label}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {notice && (
          <p
            role="status"
            className="text-sm text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-xl px-3 py-2"
          >
            {notice}
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="bg-red-50 dark:bg-red-950/40 border-2 border-red-300 dark:border-red-900 rounded-xl p-3 text-sm text-red-800 dark:text-red-200"
          >
            <strong>Erreur :</strong> {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {pieceMap
              ? `${marked.size} marqueur${marked.size > 1 ? "s" : ""} posé${marked.size > 1 ? "s" : ""}`
              : `${checked.size} case${checked.size > 1 ? "s" : ""} cochée${checked.size > 1 ? "s" : ""}`}
          </p>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={phase === "submitting" || (!decision && nothingSelected)}
            className="btn-primary disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {phase === "submitting"
              ? "Analyse en cours…"
              : "Valider mon analyse →"}
          </button>
        </div>
      </div>
    );
  }

  const bestOption = decision?.options.find((o) => o.best) ?? null;
  const foundSet = new Set(answer?.foundIds ?? []);
  const hitSet = new Set(answer?.distractorIds ?? []);

  // ============== Phase: results ==============
  if (phase === "results" && serverResult) {
    const ratio =
      serverResult.maxScore > 0
        ? Math.round((serverResult.score / serverResult.maxScore) * 100)
        : 0;
    const badge =
      ratio >= 90
        ? {
            label: "Cyber Sherlock",
            emoji: "🕵️‍♂️",
            color: "from-purple-500 to-purple-700",
          }
        : ratio >= 75
          ? {
              label: "Détective Confirmé",
              emoji: "🔍",
              color: "from-blue-500 to-blue-700",
            }
          : ratio >= 60
            ? {
                label: "Détective Junior",
                emoji: "🔎",
                color: "from-emerald-500 to-emerald-700",
              }
            : {
                label: "À rejouer",
                emoji: "📚",
                color: "from-amber-500 to-amber-700",
              };
    return (
      <div className="max-w-3xl mx-auto space-y-6 text-center">
        <div
          className={`mx-auto inline-flex items-center gap-3 px-6 py-3 rounded-full bg-gradient-to-r ${badge.color} text-white font-bold text-lg shadow-xl`}
        >
          <span className="text-2xl">{badge.emoji}</span>
          <span>{badge.label}</span>
        </div>
        <div>
          <p className="text-6xl font-extrabold text-primary-500 dark:text-accent-300 mb-1">
            {ratio}%
          </p>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            {serverResult.score} / {serverResult.maxScore} points · en{" "}
            {elapsedSec}s
          </p>
        </div>
        <p className="text-sm text-gray-700 dark:text-gray-300 max-w-prose mx-auto">
          {serverResult.passed
            ? "Bien joué détective. Tu as identifié assez de signaux pour qualifier ce contenu comme suspect."
            : "Pas assez de signaux identifiés cette fois. Lis le débrief, rejoue, ça rentrera vite."}
        </p>
        {chosen && (
          <div
            className={`text-left rounded-2xl border-2 p-4 ${
              chosen.best
                ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30"
                : "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30"
            }`}
          >
            <p className="text-xs uppercase tracking-wide font-bold text-gray-600 dark:text-gray-300 mb-1">
              Ta décision : {chosen.label}
            </p>
            <p className="font-bold text-gray-900 dark:text-gray-100 mb-1">
              {chosen.best
                ? "C'était le bon réflexe."
                : "Il y avait mieux à faire."}
            </p>
            <p className="text-sm text-gray-800 dark:text-gray-200">
              {chosen.outcome}
            </p>
            {!chosen.best && bestOption && (
              <p className="text-sm text-gray-800 dark:text-gray-200 mt-2">
                <strong>Le bon réflexe :</strong> {bestOption.label}.{" "}
                {bestOption.outcome}
              </p>
            )}
          </div>
        )}
        <div className="flex items-center justify-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => setPhase("debrief")}
            className="btn-primary"
          >
            Voir le débrief →
          </button>
          <Link href="/apprendre/enquetes" className="btn-secondary">
            Autres enquêtes
          </Link>
        </div>
      </div>
    );
  }

  // En mode "piece", un faux positif sans ancrage n'a pas pu etre marque :
  // on le presente comme une idee recue, sans notion de point perdu.
  const playableDistractors = pieceMap
    ? investigation.distractors.filter((d) => (d.anchors ?? []).length > 0)
    : investigation.distractors;
  const receivedIdeas = pieceMap
    ? investigation.distractors.filter((d) => (d.anchors ?? []).length === 0)
    : [];

  // ============== Phase: debrief ==============
  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <header>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-primary-500 dark:text-accent-300 mb-2">
          Débrief - {investigation.title}
        </h1>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Détails de chaque signal et faux positif.
        </p>
      </header>

      {pieceMap && (
        <section className="space-y-3" aria-labelledby="relecture-title">
          <h2
            id="relecture-title"
            className="font-display text-lg font-bold text-primary-500 dark:text-accent-300"
          >
            La pièce, relue avec les indices
          </h2>
          {renderPiece(true)}
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-gray-300">
            <li>
              <span className="inline-block w-3 h-3 align-middle rounded border border-emerald-500 bg-emerald-100 dark:bg-emerald-900/50" />{" "}
              indice trouvé
            </li>
            <li>
              <span className="inline-block w-3 h-3 align-middle rounded border border-dashed border-amber-500 bg-amber-50 dark:bg-amber-900/30" />{" "}
              indice manqué
            </li>
            <li>
              <span className="inline-block w-3 h-3 align-middle rounded border border-red-500 bg-red-100 dark:bg-red-900/50" />{" "}
              faux positif
            </li>
            <li>
              <span className="inline-block w-3 h-3 align-middle rounded border border-gray-400 bg-gray-100 dark:bg-slate-800" />{" "}
              marqué sans raison
            </li>
          </ul>
          {(answer?.neutralCount ?? 0) > 0 && (
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Tu as posé {answer?.neutralCount} marqueur
              {(answer?.neutralCount ?? 0) > 1 ? "s" : ""} sur un passage anodin
              : aucun point perdu, mais autant de marqueurs en moins pour les
              vrais indices.
            </p>
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-lg font-bold text-emerald-600 dark:text-emerald-400">
          ✅ Les signaux à repérer
        </h2>
        {investigation.redFlags.map((rf) => {
          const found = foundSet.has(rf.id);
          return (
            <div
              key={rf.id}
              className={`rounded-2xl border-2 p-4 ${
                found
                  ? "border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30"
                  : "border-gray-300 dark:border-slate-700 bg-gray-50 dark:bg-slate-900"
              }`}
            >
              <div className="flex items-start justify-between gap-3 mb-2">
                <p className="font-bold text-gray-900 dark:text-gray-100">
                  {found ? "✅" : "👁"} {rf.label}
                </p>
                <span className="shrink-0 text-xs bg-white dark:bg-slate-800 px-2 py-0.5 rounded-full font-mono">
                  +{rf.points} pts
                </span>
              </div>
              <div className="text-sm">
                <MarkdownView content={rf.explanation} />
              </div>
            </div>
          );
        })}
      </section>

      {playableDistractors.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-amber-600 dark:text-amber-400">
            ⚠️ Les faux positifs à éviter
          </h2>
          {playableDistractors.map((d) => {
            const hit = hitSet.has(d.id);
            return (
              <div
                key={d.id}
                className={`rounded-2xl border-2 p-4 ${
                  hit
                    ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30"
                    : "border-gray-300 dark:border-slate-700 bg-gray-50 dark:bg-slate-900"
                }`}
              >
                <div className="flex items-start justify-between gap-3 mb-2">
                  <p className="font-bold text-gray-900 dark:text-gray-100">
                    {hit ? "❌" : "👌"} {d.label}
                  </p>
                  <span className="shrink-0 text-xs bg-white dark:bg-slate-800 px-2 py-0.5 rounded-full font-mono">
                    −{d.penalty} pts
                  </span>
                </div>
                <div className="text-sm">
                  <MarkdownView content={d.explanation} />
                </div>
              </div>
            );
          })}
        </section>
      )}

      {receivedIdeas.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-bold text-gray-700 dark:text-gray-200">
            🧠 Les idées reçues à laisser de côté
          </h2>
          {receivedIdeas.map((d) => (
            <div
              key={d.id}
              className="rounded-2xl border-2 border-gray-300 dark:border-slate-700 bg-gray-50 dark:bg-slate-900 p-4"
            >
              <p className="font-bold text-gray-900 dark:text-gray-100 mb-2">
                {d.label}
              </p>
              <div className="text-sm">
                <MarkdownView content={d.explanation} />
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="bg-primary-50 dark:bg-primary-950/30 border-2 border-primary-200 dark:border-primary-900/50 rounded-2xl p-5">
        <h2 className="font-display text-lg font-bold text-primary-500 dark:text-accent-300 mb-3">
          💡 Synthèse
        </h2>
        <MarkdownView content={investigation.debrief} />
      </section>

      <div className="flex items-center justify-center gap-3 flex-wrap">
        <Link href="/apprendre/enquetes" className="btn-primary">
          Autres enquêtes →
        </Link>
      </div>
    </div>
  );
}
