// SPDX-License-Identifier: AGPL-3.0-or-later
// Types + validation Zod pour le Mode Enqueteur.
//
// Source de verite : le frontmatter MDX de chaque enquete sous
// `content/enquetes-demo/*.mdx` (OSS) ou `content-pro/content/enquetes/*.mdx`
// (payant). Le `loader.ts` parse et valide via ce schema.
//
// Cf. ROADMAP_MODE_ENQUETEUR.md (hors repo) pour le contexte produit.

import { z } from "zod";

// Aligne sur l'enum Prisma InvestigationType (cf. schema.prisma).
// On garde une copie en TypeScript pour pouvoir charger le MDX sans
// importer @prisma/client en environnement edge / build statique.
export const INVESTIGATION_TYPES = [
  "EMAIL",
  "SMS",
  "LINKEDIN",
  "FACEBOOK",
  "PROFILE_PUBLIC",
  "PHOTO_OFFICE",
  "PHOTO_PIGGYBACK",
  "TRASH_BIN",
  "PUBLIC_WIFI",
] as const;
export type InvestigationType = (typeof INVESTIGATION_TYPES)[number];

// Ancrage d'un signal ou d'un faux positif dans la piece. Quand tous les
// signaux d'une enquete mail ou SMS sont ancres, le lecteur passe en mode
// "piece cliquable" : on marque les morceaux de la piece au lieu de cocher
// une liste qui donne les reponses (cf. lib/investigations/pieces.ts).
//   - zone seule : toute la zone (ex. l'adresse de l'expediteur) ;
//   - text : un fragment exact de la zone, qui doit s'y trouver une seule
//     fois (les blancs et retours a la ligne sont compares souplement) ;
//   - index : rang du lien pour la zone "link", de la publication pour
//     les zones "post" et "postLocation" ;
//   - name : nom de la ligne pour la zone "detail".
export const ANCHOR_ZONES = [
  "from",
  "fromEmail",
  "to",
  "subject",
  "sentAt",
  "receivedAt",
  "body",
  "attachment",
  "link",
  "detail",
  // Reseaux sociaux : publication unique (LinkedIn, Facebook)...
  "author",
  "headline",
  "timeAgo",
  "location",
  "photo",
  // ... et profil public (X, Instagram).
  "displayName",
  "handle",
  "bio",
  "website",
  "joinedDate",
  "followers",
  "following",
  "post",
  "postLocation",
  // Scene dessinee : un objet, designe par son `id` dans `name`.
  "scene",
] as const;
export type AnchorZone = (typeof ANCHOR_ZONES)[number];

const AnchorSchema = z
  .object({
    zone: z.enum(ANCHOR_ZONES),
    text: z.string().min(1).max(300).optional(),
    index: z.number().int().min(0).max(9).optional(),
    name: z.string().min(1).max(60).optional(),
  })
  .strict();
export type Anchor = z.infer<typeof AnchorSchema>;

const AnchorsSchema = z.array(AnchorSchema).min(1).max(4).optional();

// Ligne du panneau "details" d'un mail ou d'un SMS : ce qu'on ne voit
// qu'en allant le chercher (adresse de reponse, numero reel, historique).
const DetailsSchema = z
  .array(
    z.object({
      name: z.string().min(1).max(60),
      value: z.string().min(1).max(200),
    }),
  )
  .max(8)
  .optional();

// Objets d'une scene. Les premiers datent du rendu en emojis ; la scene
// dessinee en a ajoute pour ne plus detourner un objet en un autre (un
// tableau blanc ecrit comme un ordinateur, une voiture comme une porte).
export const SCENE_KINDS = [
  // Bureau
  "laptop_unlocked",
  "sticky_note_password",
  "paper_confidential",
  "phone_visible",
  "open_drawer",
  "trash_bin",
  "window_view",
  "coffee_mug",
  "office_chair",
  "desk_lamp",
  // Sas d'entree
  "badge_reader",
  "open_door",
  "polite_holder",
  "unbadged_intruder",
  "security_camera",
  "tailgate_notice",
  // Poubelle
  "loose_papers",
  "envelope_confidential",
  "missing_shredder",
  "id_card_thrown",
  "post_it_sensitive",
  "broken_lock",
  "cups",
  // Salle de reunion
  "whiteboard",
  "folder",
  "usb_key",
  "notepad",
  "phone_off",
  "water_carafe",
  "chairs_moved",
  "glass_wall",
  // Parking
  "barrier",
  "car",
  "delivery_truck",
  "sign",
  "roundabout",
  "puddle",
  // Lieu public
  "wifi_network",
  "info_screen",
  "backstage",
  "crowd",
  "kakemono",
] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

// Nom neutre de chaque objet : il nomme, il ne juge pas.
export const SCENE_KIND_NAMES: Record<SceneKind, string> = {
  laptop_unlocked: "Ordinateur portable",
  sticky_note_password: "Post-it",
  paper_confidential: "Document papier",
  phone_visible: "Téléphone",
  open_drawer: "Tiroir",
  trash_bin: "Poubelle",
  window_view: "Fenêtre",
  coffee_mug: "Mug",
  office_chair: "Chaise",
  desk_lamp: "Lampe",
  badge_reader: "Lecteur de badge",
  open_door: "Porte",
  polite_holder: "Personne à la porte",
  unbadged_intruder: "Personne qui attend",
  security_camera: "Caméra",
  tailgate_notice: "Affiche",
  loose_papers: "Papiers",
  envelope_confidential: "Enveloppe",
  missing_shredder: "Imprimante",
  id_card_thrown: "Photocopie",
  post_it_sensitive: "Post-it",
  broken_lock: "Cadenas",
  cups: "Gobelets et bouteilles",
  whiteboard: "Tableau blanc",
  folder: "Dossier",
  usb_key: "Clé USB",
  notepad: "Bloc-notes",
  phone_off: "Téléphone",
  water_carafe: "Carafe",
  chairs_moved: "Chaises",
  glass_wall: "Baie vitrée",
  barrier: "Barrière",
  car: "Voiture",
  delivery_truck: "Camion",
  sign: "Panneau",
  roundabout: "Rond-point",
  puddle: "Flaques",
  wifi_network: "Réseau Wi-Fi",
  info_screen: "Écran d'affichage",
  backstage: "Coulisses",
  crowd: "File d'attente",
  kakemono: "Kakémono",
};

// Un signal (red flag) que l'apprenant doit reperer.
// `points` est positif et reflete la subtilite du signal (5-25 typiquement).
const RedFlagSchema = z.object({
  id: z
    .string()
    .regex(/^[a-z0-9_-]+$/, "id doit etre alpha-num-tirets-underscores"),
  label: z.string().min(5).max(200),
  points: z.number().int().min(1).max(50),
  // Phrase pedagogique affichee apres validation. Repond a "pourquoi
  // c'est un signal ?". Contraint > 20 chars pour eviter les explications
  // trop courtes type "c'est suspect".
  explanation: z.string().min(20).max(600),
  // Zone visuelle a surligner sur le media (optionnel). Coordonnees
  // en % pour rester resolution-independent. Si absent : pas de surlignage.
  zone: z
    .object({
      x: z.number().min(0).max(100),
      y: z.number().min(0).max(100),
      w: z.number().min(0).max(100),
      h: z.number().min(0).max(100),
    })
    .optional(),
  anchors: AnchorsSchema,
});
export type RedFlag = z.infer<typeof RedFlagSchema>;

// Un faux positif (distractor) qu'on s'attend a voir coche par les
// debutants. La penalite mesure la DISCRIMINATION : un bon detective
// sait NE PAS sur-alarmer. Typiquement 5-10 points de penalite.
const DistractorSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]+$/),
  label: z.string().min(5).max(200),
  penalty: z.number().int().min(1).max(20),
  // Pourquoi ce n'est PAS un signal. Pedagogique : on contre l'idee recue.
  explanation: z.string().min(20).max(600),
  // Sans ancrage, un faux positif n'est pas jouable en mode "piece
  // cliquable" : il est rappele au debrief comme idee recue.
  anchors: AnchorsSchema,
});
export type Distractor = z.infer<typeof DistractorSchema>;

// Media + donnees a injecter dans le composant Mockup. Le shape varie
// selon le type d'enquete. On garde `data` comme un objet libre pour
// laisser la liberte aux auteurs MDX, mais chaque mockup valide ce qu'il
// attend cote rendu (defensive programming).
const MediaSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("email-mockup"),
    data: z.object({
      from: z.string(),
      fromEmail: z.string(),
      to: z.string().optional(),
      subject: z.string(),
      sentAt: z.string().optional(), // libre, ex: "Mardi 16h47"
      body: z.string(),
      hasAttachment: z.boolean().optional(),
      attachmentName: z.string().optional(),
      links: z
        .array(
          z.object({
            label: z.string(),
            displayedHref: z.string(),
            realHref: z.string(),
          }),
        )
        .optional(),
      details: DetailsSchema,
    }),
  }),
  z.object({
    type: z.literal("linkedin-mockup"),
    data: z.object({
      author: z.string(),
      authorHeadline: z.string(),
      authorAvatarUrl: z.string().optional(),
      timeAgo: z.string(),
      body: z.string(),
      reactions: z.number().optional(),
      comments: z.number().optional(),
      // Ce qu'on lit en ouvrant le profil de l'auteur avant de repondre a
      // un message prive. Jouable par la zone "detail" (noms : "Relations",
      // "Expérience", "Ville", "Relations en commun").
      profileSummary: z
        .object({
          connections: z.string().optional(),
          experience: z.string().optional(),
          city: z.string().optional(),
          sharedConnections: z.number().int().min(0).optional(),
        })
        .optional(),
    }),
  }),
  z.object({
    type: z.literal("facebook-mockup"),
    data: z.object({
      author: z.string(),
      timeAgo: z.string(),
      body: z.string(),
      photo: z.string().optional(),
      location: z.string().optional(),
    }),
  }),
  z.object({
    type: z.literal("sms-mockup"),
    data: z.object({
      from: z.string(),
      body: z.string(),
      receivedAt: z.string().optional(),
      details: DetailsSchema,
    }),
  }),
  // Profil X / Twitter - page profil publique avec bio + recent posts.
  // Audience cible : reconnaissance d'OSINT social (compte perso qui en
  // dit trop, recruteurs, journalistes, fictif lookalike).
  z.object({
    type: z.literal("x-profile-mockup"),
    data: z.object({
      handle: z.string(), // sans le @ devant
      displayName: z.string(),
      verified: z.boolean().optional(),
      bio: z.string(),
      location: z.string().optional(),
      website: z.string().optional(),
      joinedDate: z.string().optional(), // libre, ex: "Janvier 2019"
      // Stats sociales pour la credibilite visuelle
      following: z.number().optional(),
      followers: z.number().optional(),
      // 3-5 derniers posts visibles sur la page profil
      recentPosts: z
        .array(
          z.object({
            timeAgo: z.string(),
            text: z.string(),
            // Emoji placeholder pour "photo attached" (ex: "🏖️", "🚗")
            photoEmoji: z.string().optional(),
            location: z.string().optional(),
          }),
        )
        .min(1)
        .max(6),
    }),
  }),
  // Profil Instagram - grille de posts + bio. Format classique :
  // 9 vignettes 3x3 + bio + stats.
  z.object({
    type: z.literal("instagram-profile-mockup"),
    data: z.object({
      handle: z.string(), // sans le @
      displayName: z.string(),
      bio: z.string(),
      website: z.string().optional(),
      posts: z.number().optional(), // nb total de posts
      followers: z.number().optional(),
      following: z.number().optional(),
      // Grille 3x3 (jusqu'a 9 posts). Emoji = placeholder photo.
      grid: z
        .array(
          z.object({
            id: z.string(),
            photoEmoji: z.string(),
            caption: z.string().optional(),
            location: z.string().optional(),
          }),
        )
        .min(3)
        .max(9),
    }),
  }),
  z.object({
    type: z.literal("photo-office-mockup"),
    data: z.object({
      // Description textuelle de la scene rendue en SVG/JSX cote mockup.
      // Liste des elements et leur position (% relatif).
      // Aussi utilise pour les scenes piggyback (badge reader, porte
      // tenue) et trash bin (papiers visibles, broyeur absent).
      sceneType: z
        .enum([
          "office",
          "piggyback",
          "trash_bin",
          "public_wifi",
          "meeting_room",
          "parking",
        ])
        .default("office"),
      scene: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(SCENE_KINDS),
          x: z.number().min(0).max(100),
          y: z.number().min(0).max(100),
          label: z.string().optional(), // texte affiche, ex: "MdP : Soleil2026!"
          // Scene dessinee (cf. ScenePiece) : nom neutre de l'objet, lu
          // au survol et par les lecteurs d'ecran. Il ne doit pas dire
          // si l'objet pose probleme. Par defaut, le nom du `kind`.
          name: z.string().min(1).max(60).optional(),
          // Ce qui est ecrit sur l'objet et qu'on lirait sur place
          // (post-it, titre d'un dossier, nom d'un reseau Wi-Fi).
          text: z.string().min(1).max(90).optional(),
          scale: z.number().min(0.5).max(2.5).optional(),
          // Reseau Wi-Fi : cadenas et force du signal.
          secured: z.boolean().optional(),
          signal: z.number().int().min(1).max(4).optional(),
        }),
      ),
      // Ce qu'on ne remarque qu'en regardant de plus pres : l'heure,
      // la tenue d'une personne, ce qui manque dans la piece.
      details: DetailsSchema,
    }),
  }),
]);
export type Media = z.infer<typeof MediaSchema>;

// Decision finale : apres avoir marque les indices, l'apprenant dit ce
// qu'il fait de la piece. Une seule option est la bonne (`best`). La
// decision ne change pas le score : elle raconte la suite au debrief.
const DecisionSchema = z
  .object({
    question: z.string().min(5).max(200).optional(),
    options: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9_-]+$/),
          label: z.string().min(3).max(80),
          // Ce qui se passe ensuite si l'apprenant fait ce choix.
          outcome: z.string().min(20).max(600),
          best: z.boolean().default(false),
        }),
      )
      .min(2)
      .max(4),
  })
  .refine((d) => d.options.filter((o) => o.best).length === 1, {
    message: "une seule option doit porter best: true",
  })
  .refine(
    (d) => new Set(d.options.map((o) => o.id)).size === d.options.length,
    {
      message: "les id des options doivent etre uniques",
    },
  );
export type Decision = z.infer<typeof DecisionSchema>;

// Frontmatter complet d'une enquete.
export const InvestigationFrontmatterSchema = z.object({
  title: z.string().min(5).max(200),
  kind: z.literal("investigation"),
  investigationType: z.enum(INVESTIGATION_TYPES),
  // Difficulte 1-5 etoiles. Sert au tri + au scoring du rank Detective.
  difficulty: z.number().int().min(1).max(5),
  // Duree recommandee en secondes (sert au mode chronometre + a la UX).
  durationSeconds: z.number().int().min(15).max(600),
  xpReward: z.number().int().min(1).max(500),
  // True = enquete libre, dispo dans content/enquetes-demo/ (OSS).
  // False = enquete premium, dispo dans content-pro/content/enquetes/ (paye).
  isFree: z.boolean().default(false),
  media: MediaSchema,
  // Brief affiche avant le start. Mise en scene narrative pour engager
  // l'apprenant ("Tu es detective stagiaire chez Acme, on te confie...").
  brief: z.string().min(20).max(2000),
  redFlags: z.array(RedFlagSchema).min(1).max(15),
  distractors: z.array(DistractorSchema).min(0).max(10),
  // Debrief affiche apres validation. Synthese pedagogique.
  debrief: z.string().min(20).max(5000),
  decision: DecisionSchema.optional(),
  // Tags pour le tri / filtres (ex: "rgpd", "ingenierie-sociale").
  tags: z.array(z.string()).default([]),
});
export type InvestigationFrontmatter = z.infer<
  typeof InvestigationFrontmatterSchema
>;

// Enquete deja parsee + enrichie d'info de runtime (slug derive du nom de
// fichier, sourcePath pour le debug, isPaid derive de l'inverse de isFree).
export type Investigation = InvestigationFrontmatter & {
  slug: string; // ex: "email-faux-microsoft-365"
  sourcePath: string; // chemin relatif depuis cwd, pour debug
};

// Resultat d'un user pour une enquete donnee. Mirroir du modele Prisma
// InvestigationResult, mais avec les types JSON typés. On le passe entre
// la server action et le composant client.
export type InvestigationResultPayload = {
  scenarioSlug: string;
  foundIds: string[];
  distractorIds: string[];
  durationSeconds: number;
};

// Compute le score d'une enquete. EXPORTEE pour testabilite (cf.
// lib/investigations/scoring.test.ts).
export function computeScore(
  scenario: Pick<InvestigationFrontmatter, "redFlags" | "distractors">,
  result: { foundIds: string[]; distractorIds: string[] },
): { score: number; maxScore: number; passed: boolean; passRatio: number } {
  const maxScore = scenario.redFlags.reduce((acc, rf) => acc + rf.points, 0);
  const foundPoints = scenario.redFlags
    .filter((rf) => result.foundIds.includes(rf.id))
    .reduce((acc, rf) => acc + rf.points, 0);
  const penaltyPoints = scenario.distractors
    .filter((d) => result.distractorIds.includes(d.id))
    .reduce((acc, d) => acc + d.penalty, 0);
  const score = Math.max(0, foundPoints - penaltyPoints);
  const passRatio = maxScore > 0 ? score / maxScore : 0;
  return {
    score,
    maxScore,
    passed: passRatio >= 0.6, // seuil 60% pour valider
    passRatio,
  };
}

// Calcule le rank Detective d'un user a partir de l'historique de ses
// resultats. Le rank = niveau le plus haut atteint sur ≥3 enquetes
// distinctes (anti-luck : pas de rank gagne sur 1 seul scenario).
export type DetectiveRank =
  | "aspirant"
  | "detective-junior"
  | "detective-confirme"
  | "cyber-sherlock"
  | "maitre-detective";

export const DETECTIVE_RANK_LABELS: Record<DetectiveRank, string> = {
  aspirant: "Aspirant",
  "detective-junior": "Détective Junior",
  "detective-confirme": "Détective Confirmé",
  "cyber-sherlock": "Cyber Sherlock",
  "maitre-detective": "Maître Détective",
};

export const DETECTIVE_RANK_THRESHOLDS: {
  rank: DetectiveRank;
  minRatio: number; // ratio de score min
  minPassed: number; // nb d'enquetes valides distinctes min
}[] = [
  { rank: "maitre-detective", minRatio: 1.0, minPassed: 50 },
  { rank: "cyber-sherlock", minRatio: 0.9, minPassed: 25 },
  { rank: "detective-confirme", minRatio: 0.75, minPassed: 10 },
  { rank: "detective-junior", minRatio: 0.6, minPassed: 3 },
];

export function computeDetectiveRank(
  results: { score: number; maxScore: number; passed: boolean }[],
): DetectiveRank {
  const passed = results.filter((r) => r.passed);
  for (const { rank, minRatio, minPassed } of DETECTIVE_RANK_THRESHOLDS) {
    const qualifying = passed.filter(
      (r) => r.maxScore > 0 && r.score / r.maxScore >= minRatio,
    );
    if (qualifying.length >= minPassed) {
      return rank;
    }
  }
  return "aspirant";
}
