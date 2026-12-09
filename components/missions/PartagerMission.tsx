"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// Partage du lien d'une mission ou de sa fiche. Rien n'est envoye a nos
// serveurs : le partage passe par la feuille de partage du systeme quand
// elle existe, sinon par le presse-papiers. Aucun compteur, aucun
// identifiant.
import { useState } from "react";

export default function PartagerMission({
  chemin,
  titre,
  texte,
}: {
  /** Chemin a partager, depuis la racine du site (« /jouer/… »). */
  chemin: string;
  titre: string;
  texte: string;
}) {
  const [etat, setEtat] = useState<"repos" | "copie" | "echec">("repos");

  const url = () => `${window.location.origin}${chemin}`;

  const copier = async () => {
    try {
      await navigator.clipboard.writeText(url());
      setEtat("copie");
    } catch {
      setEtat("echec");
    }
  };

  const partager = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: titre, text: texte, url: url() });
      } catch {
        // Partage annule : rien a faire.
      }
      return;
    }
    await copier();
  };

  return (
    <div className="flex flex-col sm:flex-row gap-3 print:hidden">
      <button type="button" onClick={partager} className="btn-secondary">
        Partager la fiche
      </button>
      <button type="button" onClick={copier} className="btn-secondary">
        Copier le lien
      </button>
      <p role="status" aria-live="polite" className="self-center text-sm">
        {etat === "copie" && (
          <span className="text-green-700 dark:text-green-300 font-semibold">
            Lien copié.
          </span>
        )}
        {etat === "echec" && (
          <span className="text-amber-700 dark:text-amber-300">
            Copie impossible ici : recopie l&apos;adresse de la page.
          </span>
        )}
      </p>
    </div>
  );
}
