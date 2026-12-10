// SPDX-License-Identifier: AGPL-3.0-or-later
// Page /demo : choix de l'offre + role pour les demos live (salons, ventes, RDV)
// Active uniquement quand DEMO_MODE=true
"use client";

import {
  CHEMIN_CONSOLE,
  CHEMIN_DIRECTION,
  CHEMIN_EXPLORATION_APPRENANT,
  cheminSituationApprenant,
} from "@/lib/demo-mode/parcours-guide";
import { useEffect, useState } from "react";
import { getCsrfToken } from "next-auth/react";
import { switchDemoPlan, getDemoCurrentPlan } from "@/app/demo/actions";
import { PLAN_LABEL, PLAN_EMOJI, type PlanId } from "@/lib/plans";

type RoleId = "learner" | "admin" | "moderator";

// Aligne sur la nouvelle grille mai 2026 (3 paliers cloud + community).
// Les `id` correspondent aux PlanId canoniques.
const PLAN_OPTIONS: { id: PlanId; tagline: string; price: string }[] = [
  {
    id: "starter",
    tagline: "TPE 1-15 personnes (gratuit jusqu'à 5)",
    price: "Gratuit ≤5 · 19 €/mois 6-15",
  },
  {
    id: "pro",
    tagline: "PME industrialisée (16 à 250 sièges)",
    price: "3 €/user/mois",
  },
  {
    id: "enterprise",
    tagline: "ETI / multi-sites / secteur réglementé",
    price: "Sur devis",
  },
];

const ROLES: {
  id: RoleId;
  emoji: string;
  title: string;
  who: string;
  description: string;
  email: string;
  target: string;
  /** Libelle du bouton ; par defaut « Entrer comme <role> ». */
  cta?: string;
  /** Une seconde entree, sous la carte : meme compte, autre arrivee. */
  secondaire?: { label: string; target: string };
  color: "accent" | "primary" | "amber";
}[] = [
  {
    id: "learner",
    emoji: "🎮",
    title: "Apprenant",
    who: "Yanis · Commercial",
    description:
      "Commence par une situation : un email arrive, tu décides, Hex débriefe. Le catalogue, les quiz, les badges et la boutique restent ouverts ensuite.",
    email: "yanis@demo-pme.fr",
    target: cheminSituationApprenant(),
    cta: "Jouer une situation",
    secondaire: {
      label: "Explorer librement le parcours",
      target: CHEMIN_EXPLORATION_APPRENANT,
    },
    color: "accent",
  },
  {
    id: "admin",
    emoji: "👔",
    title: "Dirigeant",
    who: "Sophie · CEO PME Démo",
    description:
      "Commence par un exercice d'équipe : le résultat sans aucun nom, puis un exemple de rapport. La console, avec le tableau de bord, le score de risque et le rapport de conformité PDF, reste ouverte ensuite.",
    email: "sophie@demo-pme.fr",
    target: CHEMIN_DIRECTION,
    cta: "Voir un exercice d'équipe",
    secondaire: {
      label: "Entrer directement dans la console",
      target: CHEMIN_CONSOLE,
    },
    color: "primary",
  },
  {
    id: "moderator",
    emoji: "⚖️",
    title: "Modérateur",
    who: "Florian · Humanix",
    description:
      "SUPERADMIN : modération du marketplace, validation/refus des contributions communauté.",
    email: "contact@humanix-cybersecurity.fr",
    target: "/admin/moderation",
    color: "amber",
  },
];

export default function DemoPage() {
  const [selectedPlan, setSelectedPlan] = useState<PlanId>("pro");
  const [loading, setLoading] = useState<RoleId | null>(null);
  const [planSyncing, setPlanSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sync le plan stocke en DB au chargement (pour pre-cocher le bon)
  useEffect(() => {
    getDemoCurrentPlan()
      .then((p) => setSelectedPlan(p))
      .catch(() => {});
  }, []);

  const onPickPlan = async (plan: PlanId) => {
    setError(null);
    setSelectedPlan(plan);
    setPlanSyncing(true);
    try {
      await switchDemoPlan(plan);
    } catch {
      setError(
        "Impossible de changer d'offre. Le mode démo est-il bien activé ?",
      );
    } finally {
      setPlanSyncing(false);
    }
  };

  const loginAs = async (role: RoleId, email: string, target: string) => {
    setLoading(role);
    setError(null);
    // Forcer le plan une derniere fois avant connexion (au cas ou l'user
    // n'a pas cliqu sur un bouton mais juste lance la demo direct)
    try {
      await switchDemoPlan(selectedPlan);
    } catch {
      // si ca foire, on continue quand même avec le plan en place
    }
    // NextAuth 5.0.0-beta.32 : le `signIn()` de `next-auth/react` a un bug
    // avec les Credentials providers en `redirect: false` qui provoque
    // "MissingCSRF: CSRF token was missing during an action callback".
    // Workaround : POST manuel sur /api/auth/callback/{provider} avec le
    // csrfToken recupere explicitement. Pattern officiel Auth.js pour les
    // flows programmatiques (cf. authjs.dev/reference/nextjs#credentials).
    try {
      const csrfToken = await getCsrfToken();
      if (!csrfToken) throw new Error("CSRF token indisponible");
      const body = new URLSearchParams({
        csrfToken,
        email,
        callbackUrl: target,
        json: "true", // demande a next-auth de renvoyer JSON au lieu de rediriger
      });
      const res = await fetch("/api/auth/callback/demo", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          // Sans cet en-tete, Auth.js repond par une redirection 302 vers
          // la cible, que `fetch` suit : selon le navigateur, ce suivi
          // echoue (« Failed to fetch ») alors que la session est posee, et
          // la personne reste sur /demo avec une erreur. Avec lui, la
          // reponse est un JSON 200 : c'est ce qu'envoie `signIn()` de
          // next-auth/react.
          "X-Auth-Return-Redirect": "1",
        },
        body: body.toString(),
        // `same-origin` pour inclure le cookie __Secure-authjs.csrf-token
        credentials: "same-origin",
      });
      if (res.ok || res.redirected) {
        // La session cookie est desormais posee. On peut naviguer.
        // Chargement complet, pas une navigation client : on vient de
        // changer de compte, et l'en-tete garderait sinon le nom du role
        // precedent jusqu'au prochain rechargement.
        window.location.assign(target);
      } else {
        setError("Connexion demo echouee. Verifie que le compte existe.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de connexion");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-10">
      <div className="max-w-5xl w-full">
        {/* Header */}
        <div className="text-center mb-10">
          <div className="text-7xl mb-4 animate-bounce-slow">🦊</div>
          <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-500 mb-3">
            Mode Démo Humanix Académie
          </h1>
          <p className="text-gray-600 dark:text-gray-300 max-w-xl mx-auto">
            1. Choisis l'offre que tu veux découvrir
            <br />
            2. Choisis ton rôle pour entrer dans l'expérience
          </p>
        </div>

        {/* ETAPE 1 : Selecteur d'offre.
            Aligne sur le layout de l'etape 2 (3 cards roles) :
            grid-cols-1 mobile -> grid-cols-3 a partir de sm.
            Avant : grid-cols-4 alors qu'on n'a plus que 3 plans -> 75% de
            largeur seulement, blocs deequilibres. */}
        <div className="mb-10">
          <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3 text-center">
            Étape 1 - L'offre que tu veux tester
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 items-stretch">
            {PLAN_OPTIONS.map((p) => {
              const active = selectedPlan === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() => onPickPlan(p.id)}
                  disabled={planSyncing}
                  className={`card text-left flex flex-col h-full transition-all hover:scale-[1.02] disabled:opacity-50 ${
                    active
                      ? "ring-4 ring-accent-500 border-accent-500 bg-gradient-to-br from-accent-50 to-cyan-50 dark:from-slate-800 dark:to-slate-700"
                      : "hover:ring-2 hover:ring-gray-300"
                  }`}
                  aria-pressed={active}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-3xl">{PLAN_EMOJI[p.id]}</span>
                    <span className="font-bold text-primary-500 text-lg">
                      {PLAN_LABEL[p.id]}
                    </span>
                    {active && (
                      <span className="ml-auto text-base text-accent-500 font-bold">
                        ✓
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-gray-600 dark:text-gray-300 mb-2 flex-1">
                    {p.tagline}
                  </p>
                  <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 mt-auto">
                    {p.price}
                  </p>
                </button>
              );
            })}
          </div>
          {error && (
            <p className="mt-3 text-sm text-warn text-center">{error}</p>
          )}
        </div>

        {/* ETAPE 2 : Choix du role */}
        <div className="mb-6">
          <p className="text-xs uppercase tracking-widest text-accent-500 font-bold mb-3 text-center">
            Étape 2 - Le rôle que tu veux incarner
          </p>
          {/* 3 col >=sm (3 roles -> 3 cards alignees), 1 col en mobile.
              items-stretch + h-full sur les cards = hauteurs identiques même
              si descriptions de longueurs differentes. */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 items-stretch">
            {ROLES.map((r) => (
              <div key={r.id} className="flex flex-col gap-2">
                <DemoCard
                  emoji={r.emoji}
                  title={r.title}
                  who={r.who}
                  description={r.description}
                  cta={
                    loading === r.id
                      ? "Connexion…"
                      : (r.cta ?? `Entrer comme ${r.title.toLowerCase()}`)
                  }
                  onClick={() => loginAs(r.id, r.email, r.target)}
                  loading={loading !== null}
                  color={r.color}
                />
                {r.secondaire && (
                  <button
                    type="button"
                    onClick={() => loginAs(r.id, r.email, r.secondaire!.target)}
                    disabled={loading !== null}
                    className="text-sm text-primary-600 dark:text-accent-300 underline underline-offset-4 hover:no-underline disabled:opacity-50 py-2"
                  >
                    {r.secondaire.label}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 text-center text-xs text-gray-500">
          Données de démo locales · Aucune donnée n'est envoyée à l'extérieur
          <br />
          Plan actif : <strong>{PLAN_LABEL[selectedPlan]}</strong>
        </div>
      </div>
    </div>
  );
}

function DemoCard({
  emoji,
  title,
  who,
  description,
  cta,
  onClick,
  loading,
  color,
}: {
  emoji: string;
  title: string;
  who: string;
  description: string;
  cta: string;
  onClick: () => void;
  loading: boolean;
  color: "accent" | "primary" | "amber";
}) {
  const ringClass =
    color === "accent"
      ? "hover:ring-accent-500"
      : color === "primary"
        ? "hover:ring-primary-500"
        : "hover:ring-amber-500";
  const accentClass =
    color === "accent"
      ? "from-accent-50 to-white dark:from-accent-950/30 dark:to-slate-900"
      : color === "primary"
        ? "from-primary-50 to-white dark:from-primary-950/30 dark:to-slate-900"
        : "from-amber-50 to-white dark:from-amber-950/30 dark:to-slate-900";
  const btnClass =
    color === "accent"
      ? "btn-primary"
      : color === "primary"
        ? "btn-secondary"
        : "btn-secondary border-amber-500 text-amber-700 hover:bg-amber-50";
  // flex flex-col + h-full pour egaliser les hauteurs (sinon descriptions
  // de longueurs differentes -> CTA mal alignes).
  // mt-auto sur le CTA pour le coller au bas de la card.
  return (
    <button
      onClick={onClick}
      disabled={loading}
      className={`card text-left flex flex-col h-full flex-1 bg-gradient-to-br ${accentClass} transition-all hover:scale-[1.02] hover:ring-4 ${ringClass} disabled:opacity-50 disabled:cursor-wait`}
    >
      <div className="text-5xl mb-3" aria-hidden="true">
        {emoji}
      </div>
      <h2 className="text-xl sm:text-2xl font-bold text-primary-500 mb-1 leading-tight">
        {title}
      </h2>
      <p className="text-sm text-accent-500 font-medium mb-3">{who}</p>
      <p className="text-gray-600 dark:text-gray-300 text-sm leading-relaxed flex-1 mb-5">
        {description}
      </p>
      <div className={`${btnClass} w-full pointer-events-none mt-auto`}>
        {cta}
      </div>
    </button>
  );
}
