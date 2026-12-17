// SPDX-License-Identifier: AGPL-3.0-or-later
// Se deconnecter et revenir sur la page en cours.
//
// Pour les demandes recues par lien (/impersonate, /transferer), ouvertes
// avec un autre compte que celui a qui elles s'adressent : une fois la
// session fermee, la meme page propose de se connecter avec le bon.
//
// Un bouton et non un lien : il n'existe pas de page de deconnexion, et une
// simple visite d'adresse ne doit pas pouvoir fermer une session.
"use client";

import { signOut } from "next-auth/react";

export default function BoutonDeconnexion({
  className,
}: {
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      onClick={() =>
        signOut({
          redirectTo: window.location.pathname + window.location.search,
        })
      }
    >
      Se déconnecter
    </button>
  );
}
