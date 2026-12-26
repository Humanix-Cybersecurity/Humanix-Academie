// SPDX-License-Identifier: AGPL-3.0-or-later
"use client";

import { useState, useTransition } from "react";
import { signOut } from "next-auth/react";
import HexBackdrop from "@/components/HexBackdrop";
import HexMascot from "@/components/HexMascot";
import { TotpEnrollmentBox } from "@/components/SecurityPanel";
import {
  startMfaEnrollment,
  confirmMfaEnrollment,
} from "@/app/profil/securite/actions";
import { verifierCodeStepUp, ouvrirApresEnrolement } from "./actions";

type Props = {
  email: string;
  mfaEnabled: boolean;
  backupCodesRestants: number;
  next: string;
};

// Navigation pleine page apres succes : le nouveau cookie mfa_fresh part avec
// la requete et le garde du layout racine le relit cote serveur.
function continuer(next: string) {
  window.location.assign(next);
}

export default function StepUpClient(props: Props) {
  // On fige le mode a l'arrivee. Pendant l'enrolement force, l'action pose
  // mfaEnabled=true et rafraichit la route : sans ce gel, props.mfaEnabled
  // basculerait et l'ecran des codes de secours disparaitrait.
  const [verifier] = useState(props.mfaEnabled);
  return (
    <main id="main-content" className="overflow-x-hidden animate-fadeIn">
      <HexBackdrop intensity="soft" className="bg-humanix-soft">
        <section className="max-w-md mx-auto px-4 pt-12 pb-16 sm:pt-20 sm:pb-24">
          <div className="mb-4 flex justify-center">
            <HexMascot mood="curious" size="lg" animated />
          </div>
          <p className="text-center text-xs sm:text-sm uppercase tracking-[0.25em] font-bold text-accent-500 mb-2">
            🔐 Dernière étape
          </p>
          {verifier ? (
            <VerifierCode email={props.email} next={props.next} />
          ) : (
            <Enroler next={props.next} email={props.email} />
          )}

          <p className="mt-8 text-center text-[11px] text-gray-500 dark:text-gray-400">
            Ce n&apos;est pas toi ?{" "}
            <button
              type="button"
              onClick={() => signOut({ redirectTo: "/connexion" })}
              className="underline hover:text-accent-700 dark:hover:text-accent-300"
            >
              Se déconnecter
            </button>
          </p>
        </section>
      </HexBackdrop>
    </main>
  );
}

// =====================================================
// Cas 1 : la 2FA est deja active, on verifie un code.
// =====================================================
function VerifierCode({ email, next }: { email: string; next: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    fd.set("code", code);
    startTransition(async () => {
      const res = await verifierCodeStepUp(fd);
      if (res.ok) {
        continuer(next);
      } else {
        setError(res.error ?? "Code invalide.");
      }
    });
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-gray-200 dark:border-slate-700 shadow-xl p-5 sm:p-6">
      <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-primary-500 dark:text-accent-300 text-center mb-2">
        Confirme avec ton code
      </h1>
      <p className="text-sm text-gray-700 dark:text-gray-200 text-center mb-5">
        Tu es connecté comme <strong className="break-all">{email}</strong>.
        Ouvre ton application d&apos;authentification et saisis le code.
      </p>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 text-sm p-3 mb-4"
        >
          {error}
        </div>
      )}

      <form onSubmit={onSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="stepup-code"
            className="block text-sm font-medium text-gray-800 dark:text-gray-200 mb-2"
          >
            Code à 6 chiffres, ou un code de secours
          </label>
          <input
            id="stepup-code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 A-Za-z\-]{6,11}"
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123 456"
            className="block w-full rounded-xl border-2 border-accent-500 p-3 focus:border-accent-600 focus:outline-none tracking-widest text-center font-mono"
          />
        </div>
        <button
          type="submit"
          disabled={pending}
          aria-busy={pending}
          className="btn-primary w-full"
        >
          {pending ? "Vérification…" : "Continuer"}
        </button>
      </form>
    </div>
  );
}

// =====================================================
// Cas 2 : la 2FA est imposee mais pas encore configuree.
// On la fait installer ici (TOTP), puis on ouvre l'acces.
// =====================================================
function Enroler({ next, email }: { next: string; email: string }) {
  const [enrollment, setEnrollment] = useState<{
    secret: string;
    otpauthUri: string;
  } | null>(null);
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onStart = () => {
    setError(null);
    startTransition(async () => {
      const res = await startMfaEnrollment();
      if (res.ok && res.secret && res.otpauthUri) {
        setEnrollment({ secret: res.secret, otpauthUri: res.otpauthUri });
      } else {
        setError(res.error ?? "Impossible de préparer la 2FA.");
      }
    });
  };

  const onConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    fd.set("code", code);
    startTransition(async () => {
      const res = await confirmMfaEnrollment(fd);
      if (res.ok && res.backupCodes) {
        setBackupCodes(res.backupCodes);
      } else {
        setError(res.error ?? "Code invalide.");
      }
    });
  };

  const onContinuer = () => {
    setError(null);
    startTransition(async () => {
      const res = await ouvrirApresEnrolement();
      if (res.ok) {
        continuer(next);
      } else {
        setError(res.error ?? "Impossible de continuer.");
      }
    });
  };

  if (backupCodes) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-gray-200 dark:border-slate-700 shadow-xl p-5 sm:p-6">
        <h1 className="font-display text-2xl font-extrabold text-primary-500 dark:text-accent-300 text-center mb-2">
          Double authentification activée
        </h1>
        <div className="mt-2 bg-amber-50 dark:bg-amber-900/20 border-2 border-amber-300 dark:border-amber-700 rounded-xl p-4">
          <p className="font-bold text-amber-900 dark:text-amber-200 mb-2">
            ⚠️ Codes de secours - copie-les maintenant
          </p>
          <p className="text-xs text-amber-800 dark:text-amber-300 mb-3">
            Ils ne seront plus jamais affichés. Range-les dans un gestionnaire
            de mots de passe. Chaque code s&apos;utilise une seule fois.
          </p>
          <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
            {backupCodes.map((c) => (
              <li
                key={c}
                className="bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded px-2 py-1 text-center"
              >
                {c}
              </li>
            ))}
          </ul>
        </div>
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 text-sm p-3 mt-4"
          >
            {error}
          </div>
        )}
        <button
          type="button"
          onClick={onContinuer}
          disabled={pending}
          className="btn-primary w-full mt-5"
        >
          {pending ? "…" : "J'ai sauvegardé mes codes, continuer"}
        </button>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-3xl border-2 border-gray-200 dark:border-slate-700 shadow-xl p-5 sm:p-6">
      <h1 className="font-display text-2xl font-extrabold text-primary-500 dark:text-accent-300 text-center mb-2">
        Active ta double authentification
      </h1>
      <p className="text-sm text-gray-700 dark:text-gray-200 text-center mb-5">
        Ton organisation l&apos;impose. Deux minutes suffisent, on te guide.
      </p>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 text-sm p-3 mb-4"
        >
          {error}
        </div>
      )}

      {!enrollment ? (
        <button
          type="button"
          onClick={onStart}
          disabled={pending}
          className="btn-primary w-full"
        >
          {pending ? "Préparation…" : "Commencer"}
        </button>
      ) : (
        <div className="space-y-4">
          <TotpEnrollmentBox
            secret={enrollment.secret}
            otpauthUri={enrollment.otpauthUri}
            email={email}
          />
          <form onSubmit={onConfirm} className="space-y-2">
            <label
              htmlFor="stepup-enroll-code"
              className="block text-sm font-medium"
            >
              Saisis le code à 6 chiffres affiché par ton application
            </label>
            <input
              id="stepup-enroll-code"
              name="code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="block w-full rounded-xl border-2 border-accent-500 p-3 text-center font-mono tracking-widest text-lg"
            />
            <button
              type="submit"
              disabled={pending || code.length !== 6}
              className="btn-primary w-full"
            >
              {pending ? "Activation…" : "Activer et continuer"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
