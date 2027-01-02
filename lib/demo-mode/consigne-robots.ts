// SPDX-License-Identifier: AGPL-3.0-or-later
// Consigne d'indexation que app/layout.tsx donne aux pages qui n'en posent
// pas elles-memes.
//
// La demo sert les memes pages que la production : proxy.ts l'ecarte des
// moteurs par l'en-tete `X-Robots-Tag: noindex`. La balise des pages dit ici
// la meme chose, pour qu'un moteur ne lise pas deux consignes contraires.
// Google ecrit qu'il retient alors la plus stricte (« Robots meta tag,
// data-nosnippet, and X-Robots-Tag specifications ») ; rien ne dit que tous
// les moteurs font de meme.
//
// Deux limites connues. Les pages construites avec l'image (`force-static`)
// gardent la balise de la construction, ou DEMO_MODE n'existe pas. Une page
// qui pose son propre `robots` garde le sien. L'en-tete, lui, couvre tout.
import type { Metadata } from "next";
import { estInstanceDeDemo } from "./instance";

export function consigneRobotsParDefaut(): NonNullable<Metadata["robots"]> {
  // Meme mot que l'en-tete, rien de plus.
  if (estInstanceDeDemo()) return { index: false };
  return {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-snippet": -1,
      "max-image-preview": "large",
      "max-video-preview": -1,
    },
  };
}
