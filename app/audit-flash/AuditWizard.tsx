"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Wizard client de l'audit flash :
//  1. Contexte : effectif et secteur, rien d'autre
//  2. 15 questions OUI/NON/Je ne sais pas avec barre de progression
//  3. Le diagnostic, a l'ecran. Il est calcule ICI, dans le navigateur
//     (lib/audit-flash/scoring.ts est pur) : sans email, sans appel au
//     serveur, sans ligne en base. Ce parcours ne cree aucun prospect.
//  4. Facultatif : enregistrer le diagnostic pour obtenir le rapport PDF.
//     C'est la seule etape qui demande une adresse et qui ecrit en base
//     (server action -> /audit-flash/result/[id]). Le consentement aux
//     conseils par email est une case a part, decochee.
//
// Accessibilite :
//  - role="radiogroup" pour chaque question
//  - barre de progression aria-valuenow
//  - aria-live polite pour les erreurs
//  - bouton retour disponible

import { useEffect, useRef, useState, useTransition } from "react";
import {
  AUDIT_QUESTIONS,
  AuditQuestion,
  CATEGORY_EMOJI,
  CATEGORY_LABELS,
} from "@/lib/audit-flash/questions";
import {
  SIZE_LABELS,
  SECTOR_LABELS,
  buildAuditResult,
  type AuditResult,
  CompanySize,
  Sector,
} from "@/lib/audit-flash/scoring";
import AuditResultView, {
  LienExpert,
} from "@/components/audit-flash/AuditResultView";
import type { LienDemo } from "@/lib/demo-mode/lien-demo";
import { submitAuditFlash } from "./actions";
import { useRouter } from "next/navigation";

type Identity = {
  email: string;
  contactName: string;
  companyName: string;
  size: CompanySize | "";
  sector: Sector | "";
  consentMarketing: boolean;
};

const INITIAL_IDENTITY: Identity = {
  email: "",
  contactName: "",
  companyName: "",
  size: "",
  sector: "",
  consentMarketing: false,
};

export default function AuditWizard({ demo }: { demo: LienDemo | null }) {
  const router = useRouter();
  const [step, setStep] = useState<number>(0); // 0 = identite, 1..15 = questions
  const [identity, setIdentity] = useState<Identity>(INITIAL_IDENTITY);
  const [answers, setAnswers] = useState<
    Record<string, "yes" | "no" | "unsure">
  >({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Le diagnostic affiche : null tant que les 15 reponses ne sont pas la.
  const [result, setResult] = useState<AuditResult | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // A l'affichage du diagnostic, le focus va sur lui : au clavier et au
  // lecteur d'ecran, on arrive sur le resultat, pas sur un bouton disparu.
  useEffect(() => {
    if (!result) return;
    resultRef.current?.focus({ preventScroll: true });
    resultRef.current?.scrollIntoView({ block: "start" });
  }, [result]);

  const totalSteps = 1 + AUDIT_QUESTIONS.length; // contexte + 15 questions
  const progressPct = Math.round(((step + 1) / totalSteps) * 100);

  // Pour jouer : l'effectif et le secteur, dont le diagnostic depend.
  const isContextValid = identity.size !== "" && identity.sector !== "";
  // Pour le PDF seulement : de quoi enregistrer le rapport.
  const isIdentityValid =
    isContextValid &&
    identity.email.includes("@") &&
    identity.companyName.trim().length >= 2;

  const currentQuestion: AuditQuestion | null =
    step >= 1 && step <= AUDIT_QUESTIONS.length
      ? AUDIT_QUESTIONS[step - 1]
      : null;

  const allAnswered = AUDIT_QUESTIONS.every((q) => answers[q.id] !== undefined);

  const handleAnswer = (qId: string, value: "yes" | "no" | "unsure") => {
    setAnswers((prev) => ({ ...prev, [qId]: value }));
    setError(null);
    // Avance auto sauf sur la derniere question
    if (step < totalSteps - 1) {
      setTimeout(() => setStep((s) => s + 1), 200);
    }
  };

  const premiereManquante = () =>
    AUDIT_QUESTIONS.findIndex((q) => answers[q.id] === undefined);

  // Le diagnostic, sans rien envoyer : tout se calcule ici.
  const handleVoirResultat = () => {
    if (!isContextValid) {
      setError("Merci d'indiquer votre effectif et votre secteur.");
      setStep(0);
      return;
    }
    if (!allAnswered) {
      setError("Une réponse est manquante.");
      setStep(premiereManquante() + 1);
      return;
    }
    setError(null);
    setResult(
      buildAuditResult(
        answers,
        identity.size as CompanySize,
        identity.sector as Sector,
      ),
    );
  };

  // Facultatif : enregistrer le diagnostic pour obtenir le rapport PDF.
  const handleSubmit = () => {
    if (!isIdentityValid) {
      setError(
        "Pour le rapport PDF, indiquez le nom de l'entreprise et une adresse email.",
      );
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await submitAuditFlash({
        email: identity.email,
        contactName: identity.contactName || null,
        companyName: identity.companyName,
        size: identity.size,
        sector: identity.sector,
        consentMarketing: identity.consentMarketing,
        answers,
      });
      if (!res.ok || !res.submissionId) {
        setError(res.error ?? "Échec de la soumission.");
        return;
      }
      router.push(`/audit-flash/result/${res.submissionId}`);
    });
  };

  return (
    <div className="max-w-2xl mx-auto">
      {/* Barre de progression */}
      {!result && (
        <div className="mb-6">
          <div className="flex justify-between text-xs text-gray-500 dark:text-gray-400 mb-2">
            <span>
              Étape {step + 1} sur {totalSteps}
            </span>
            <span>{progressPct} %</span>
          </div>
          <div
            className="h-2 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden"
            role="progressbar"
            aria-valuenow={progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progression de l'audit"
          >
            <div
              className="h-full bg-accent-500 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Erreur */}
      {error && !result && (
        <div
          role="alert"
          aria-live="polite"
          className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm"
        >
          ⚠ {error}
        </div>
      )}

      {/* ==================== STEP 0 : IDENTITE ==================== */}
      {!result && step === 0 && (
        <section
          aria-labelledby="identity-title"
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-lg p-6 sm:p-8"
        >
          <h2
            id="identity-title"
            className="text-2xl font-bold text-primary-500 mb-2"
          >
            Parlons d'abord de votre entreprise
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-6">
            Deux informations suffisent : le diagnostic dépend de votre taille
            et de votre secteur. Pas de nom, pas d'adresse email.
          </p>

          <div className="space-y-4">
            <Field label="Effectif *" htmlFor="size">
              <select
                id="size"
                value={identity.size}
                onChange={(e) =>
                  setIdentity({
                    ...identity,
                    size: e.target.value as CompanySize,
                  })
                }
                className="input"
                required
              >
                <option value="">Sélectionner…</option>
                {(Object.keys(SIZE_LABELS) as CompanySize[]).map((k) => (
                  <option key={k} value={k}>
                    {SIZE_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Secteur d'activité *" htmlFor="sector">
              <select
                id="sector"
                value={identity.sector}
                onChange={(e) =>
                  setIdentity({ ...identity, sector: e.target.value as Sector })
                }
                className="input"
                required
              >
                <option value="">Sélectionner…</option>
                {(Object.keys(SECTOR_LABELS) as Sector[]).map((k) => (
                  <option key={k} value={k}>
                    {SECTOR_LABELS[k]}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="mt-6 flex justify-between items-center">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Rien n'est enregistré pendant le diagnostic.
            </p>
            <button
              type="button"
              onClick={() => {
                if (!isContextValid) {
                  setError("Merci de remplir tous les champs marqués *.");
                  return;
                }
                setError(null);
                setStep(1);
              }}
              className="btn-primary"
              disabled={!isContextValid}
            >
              Démarrer l'audit →
            </button>
          </div>
        </section>
      )}

      {/* ==================== STEPS 1-15 : QUESTIONS ==================== */}
      {!result && currentQuestion && (
        <section
          aria-labelledby={`q-${currentQuestion.id}-title`}
          className="bg-white dark:bg-slate-900 rounded-2xl shadow-lg p-6 sm:p-8"
        >
          <p className="text-xs uppercase tracking-wider text-accent-500 font-bold mb-2">
            {CATEGORY_EMOJI[currentQuestion.category]}{" "}
            {CATEGORY_LABELS[currentQuestion.category]}
          </p>
          <h2
            id={`q-${currentQuestion.id}-title`}
            className="text-xl sm:text-2xl font-bold text-primary-500 dark:text-accent-300 mb-3"
          >
            {currentQuestion.text}
          </h2>
          {currentQuestion.hint && (
            <p className="text-sm text-gray-600 dark:text-gray-300 mb-6 italic">
              💡 {currentQuestion.hint}
            </p>
          )}

          <div
            role="radiogroup"
            aria-labelledby={`q-${currentQuestion.id}-title`}
            className="space-y-3"
          >
            {(["yes", "no", "unsure"] as const).map((value) => {
              const selected = answers[currentQuestion.id] === value;
              const labels = {
                yes: { icon: "✅", text: "Oui" },
                no: { icon: "❌", text: "Non" },
                unsure: { icon: "🤷", text: "Je ne sais pas" },
              };
              return (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleAnswer(currentQuestion.id, value)}
                  className={`w-full text-left flex items-center gap-3 p-4 rounded-xl border-2 transition ${
                    selected
                      ? "border-accent-500 bg-accent-50 dark:bg-accent-900/20"
                      : "border-gray-200 dark:border-slate-700 hover:border-accent-300 hover:bg-gray-50 dark:hover:bg-slate-800"
                  }`}
                >
                  <span className="text-2xl" aria-hidden="true">
                    {labels[value].icon}
                  </span>
                  <span className="font-medium">{labels[value].text}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-6 flex justify-between items-center">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="text-sm text-gray-500 hover:text-primary-500"
            >
              ← Précédent
            </button>
            {step === totalSteps - 1 && (
              <button
                type="button"
                onClick={handleVoirResultat}
                className="btn-primary"
                disabled={!allAnswered}
              >
                Voir mon résultat 🎯
              </button>
            )}
            {step < totalSteps - 1 && answers[currentQuestion.id] && (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="text-sm text-accent-500 hover:text-accent-600 font-medium"
              >
                Suivant →
              </button>
            )}
          </div>
        </section>
      )}

      {/* ==================== DIAGNOSTIC A L'ECRAN ==================== */}
      {result && (
        <div
          ref={resultRef}
          tabIndex={-1}
          aria-label="Votre diagnostic"
          className="-mx-4 outline-none scroll-mt-24"
        >
          <AuditResultView
            result={result}
            niveauTitre="h2"
            enregistre={false}
            demo={demo}
            contexte={
              <>
                Diagnostic pour une organisation de{" "}
                {SIZE_LABELS[identity.size as CompanySize]} ·{" "}
                {SECTOR_LABELS[identity.sector as Sector]}
              </>
            }
            actions={
              <>
                <a
                  href="#garder-le-diagnostic"
                  className="btn-primary inline-flex items-center justify-center gap-2"
                >
                  📄 Obtenir le rapport PDF (facultatif)
                </a>
                <LienExpert />
              </>
            }
            apresRisques={
              <section
                id="garder-le-diagnostic"
                aria-labelledby="garder-title"
                className="mb-10 scroll-mt-24 bg-white dark:bg-slate-900 rounded-2xl p-6 sm:p-8 border border-gray-200 dark:border-slate-700"
              >
                <h2
                  id="garder-title"
                  className="text-xl font-bold text-primary-500 dark:text-accent-300 mb-2"
                >
                  Garder ce diagnostic en PDF (facultatif)
                </h2>
                <p className="text-sm text-gray-600 dark:text-gray-300 mb-4">
                  Ce que vous voyez n'a pas quitté votre navigateur. Pour
                  produire le rapport PDF, nous devons enregistrer vos réponses
                  avec un nom d'entreprise et une adresse de contact. Aucun
                  email n'est envoyé : le PDF se télécharge sur la page
                  suivante.
                </p>
                <div className="space-y-4">
                  <Field label="Nom de l'entreprise" htmlFor="companyName">
                    <input
                      id="companyName"
                      type="text"
                      value={identity.companyName}
                      onChange={(e) =>
                        setIdentity({
                          ...identity,
                          companyName: e.target.value,
                        })
                      }
                      className="input"
                      placeholder="ACME SAS"
                      maxLength={200}
                    />
                  </Field>

                  <Field label="Adresse email de contact" htmlFor="email">
                    <input
                      id="email"
                      type="email"
                      value={identity.email}
                      onChange={(e) =>
                        setIdentity({ ...identity, email: e.target.value })
                      }
                      className="input"
                      placeholder="contact@entreprise.example"
                      maxLength={200}
                    />
                  </Field>

                  <Field label="Votre nom (optionnel)" htmlFor="contactName">
                    <input
                      id="contactName"
                      type="text"
                      value={identity.contactName}
                      onChange={(e) =>
                        setIdentity({
                          ...identity,
                          contactName: e.target.value,
                        })
                      }
                      className="input"
                      placeholder="Prénom Nom"
                      maxLength={120}
                    />
                  </Field>

                  <label className="flex items-start gap-2 text-xs text-gray-600 dark:text-gray-400 mt-1">
                    <input
                      type="checkbox"
                      checked={identity.consentMarketing}
                      onChange={(e) =>
                        setIdentity({
                          ...identity,
                          consentMarketing: e.target.checked,
                        })
                      }
                      className="mt-1"
                    />
                    <span>
                      J'accepte de recevoir occasionnellement des conseils cyber
                      et des actualités Humanix (1-2 emails / mois max,
                      désabonnement libre).
                    </span>
                  </label>
                </div>
                {/* L'erreur s'affiche ici, pres du bouton : en haut du
                    diagnostic, personne ne la verrait. */}
                {error && (
                  <div
                    role="alert"
                    className="mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm"
                  >
                    ⚠ {error}
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleSubmit}
                  className="btn-primary mt-5"
                  disabled={pending}
                >
                  {pending
                    ? "Enregistrement…"
                    : "Enregistrer et obtenir le PDF"}
                </button>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
                  Données hébergées en France. Effacement sur demande à
                  rgpd@humanix-cybersecurity.fr.
                </p>
              </section>
            }
          />
          <p className="text-center mt-2">
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setStep(1);
              }}
              className="text-sm text-gray-500 hover:text-primary-500 underline underline-offset-4"
            >
              Revoir mes réponses
            </button>
          </p>
        </div>
      )}

      {/* Mention rassurante en bas */}
      <p className="text-center text-xs text-gray-500 dark:text-gray-400 mt-6">
        ⏱ Temps estimé : 5 minutes · 🆓 100 % gratuit · ✉️ Sans email · 📄 PDF
        facultatif
      </p>
    </div>
  );
}

function Field({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-sm font-medium mb-1">
        {label}
      </label>
      {children}
    </div>
  );
}
