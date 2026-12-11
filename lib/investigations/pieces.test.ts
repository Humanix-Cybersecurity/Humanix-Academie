// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import {
  InvestigationFrontmatterSchema,
  computeScore,
  type InvestigationFrontmatter,
} from "./types";
import { buildPieces, isPieceMode, markerBudget, resolveMarks } from "./pieces";

const EXPLICATION = "Une explication assez longue pour le schema.";

function mail(
  over: Partial<
    Pick<InvestigationFrontmatter, "redFlags" | "distractors">
  > = {},
  data: Record<string, unknown> = {},
) {
  return {
    media: {
      type: "email-mockup" as const,
      data: {
        from: "Service Paie",
        fromEmail: "paie@exemple-rh.example",
        to: "toi@entreprise.example",
        subject: "Action requise sous 2h",
        sentAt: "Mardi 16h47",
        body: "Bonjour,\n\nMerci de valider vos coordonnées\nbancaires avant demain.\n\n→ Valider maintenant\n\nCordialement,\nLe service",
        links: [
          {
            label: "→ Valider maintenant",
            displayedHref: "https://intranet.entreprise.example/paie",
            realHref: "https://exemple-rh.example/auth",
          },
        ],
        ...data,
      },
    },
    redFlags: over.redFlags ?? [
      {
        id: "domaine",
        label: "Domaine externe",
        points: 25,
        explanation: EXPLICATION,
        anchors: [{ zone: "fromEmail" as const }],
      },
      {
        id: "urgence",
        label: "Urgence artificielle",
        points: 20,
        explanation: EXPLICATION,
        anchors: [
          { zone: "subject" as const, text: "sous 2h" },
          { zone: "body" as const, text: "avant demain" },
        ],
      },
      {
        id: "rib",
        label: "Demande de coordonnées bancaires",
        points: 30,
        explanation: EXPLICATION,
        // Le fragment enjambe un retour a la ligne du corps.
        anchors: [{ zone: "body" as const, text: "vos coordonnées bancaires" }],
      },
      {
        id: "lien",
        label: "Lien trompeur",
        points: 25,
        explanation: EXPLICATION,
        anchors: [{ zone: "link" as const, index: 0 }],
      },
    ],
    distractors: over.distractors ?? [
      {
        id: "heure",
        label: "Heure de bureau",
        penalty: 5,
        explanation: EXPLICATION,
        anchors: [{ zone: "sentAt" as const }],
      },
      {
        id: "francais",
        label: "Le français est trop bon",
        penalty: 5,
        explanation: EXPLICATION,
      },
    ],
  };
}

const pieceOf = (map: ReturnType<typeof buildPieces>, text: string) => {
  const found = map.zones
    .flatMap((z) => z.pieces)
    .filter((p) => p.text.replace(/\s+/g, " ") === text);
  expect(found, `morceau « ${text} »`).toHaveLength(1);
  return found[0];
};

describe("buildPieces", () => {
  it("résout tous les ancrages d'un mail", () => {
    const map = buildPieces(mail());
    expect(map.errors).toEqual([]);
    expect(pieceOf(map, "paie@exemple-rh.example").flagIds).toEqual([
      "domaine",
    ]);
    expect(pieceOf(map, "sous 2h").flagIds).toEqual(["urgence"]);
    expect(pieceOf(map, "avant demain").flagIds).toEqual(["urgence"]);
    expect(pieceOf(map, "Mardi 16h47").distractorIds).toEqual(["heure"]);
  });

  it("retrouve un fragment coupé par un retour à la ligne", () => {
    const map = buildPieces(mail());
    expect(pieceOf(map, "vos coordonnées bancaires").flagIds).toEqual(["rib"]);
  });

  it("joue le lien là où son libellé est écrit dans le corps", () => {
    const map = buildPieces(mail());
    const lien = pieceOf(map, "→ Valider maintenant");
    expect(lien.id.startsWith("body:")).toBe(true);
    expect(lien.flagIds).toEqual(["lien"]);
    expect(lien.realHref).toBe("https://exemple-rh.example/auth");
    expect(map.zones.some((z) => z.zone === "link")).toBe(false);
  });

  it("liste sous le corps un lien absent du corps", () => {
    const map = buildPieces(mail({}, { body: "Bonjour,\n\nValidez vite." }));
    const zone = map.zones.find((z) => z.zone === "link");
    expect(zone?.pieces[0].flagIds).toEqual(["lien"]);
    expect(zone?.pieces[0].realHref).toBe("https://exemple-rh.example/auth");
    // Les deux ancrages du corps ne se resolvent plus : c'est signale.
    expect(map.errors).toHaveLength(2);
  });

  it("recompose exactement le texte de chaque zone", () => {
    const inv = mail();
    const map = buildPieces(inv);
    const text = (key: string) =>
      map.zones
        .find((z) => z.key === key)
        ?.pieces.map((p) => p.text)
        .join("");
    expect(text("body")).toBe(inv.media.data.body);
    expect(text("subject")).toBe(inv.media.data.subject);
  });

  it("laisse cliquables les passages anodins, pas les blancs", () => {
    const map = buildPieces(mail());
    const bonjour = pieceOf(map, "Bonjour,");
    expect(bonjour.clickable).toBe(true);
    expect(bonjour.flagIds).toEqual([]);
    const blancs = map.zones
      .flatMap((z) => z.pieces)
      .filter((p) => p.text.trim() === "");
    expect(blancs.length).toBeGreaterThan(0);
    expect(blancs.every((p) => !p.clickable)).toBe(true);
  });

  it("ne donne aucun indice dans les identifiants des morceaux", () => {
    const map = buildPieces(mail());
    for (const p of map.zones.flatMap((z) => z.pieces)) {
      expect(p.id).toMatch(/^(subject|from|fromEmail|to|sentAt|body):\d+$/);
    }
  });

  it("réunit deux signaux ancrés sur le même fragment", () => {
    const inv = mail({
      redFlags: [
        {
          id: "a",
          label: "Premier signal",
          points: 10,
          explanation: EXPLICATION,
          anchors: [{ zone: "body", text: "avant demain" }],
        },
        {
          id: "b",
          label: "Second signal",
          points: 10,
          explanation: EXPLICATION,
          anchors: [{ zone: "body", text: "avant demain" }],
        },
      ],
    });
    const map = buildPieces(inv);
    expect(map.errors).toEqual([]);
    expect(pieceOf(map, "avant demain").flagIds).toEqual(["a", "b"]);
  });

  it.each([
    ["un fragment absent", { zone: "body", text: "introuvable" }, "0 fois"],
    ["un fragment présent deux fois", { zone: "body", text: "de" }, "fois"],
    ["le corps sans fragment", { zone: "body" }, "exige un fragment"],
    ["une zone absente", { zone: "attachment" }, "n'existe pas"],
    [
      "un détail absent",
      { zone: "detail", name: "Répondre à" },
      "n'existe pas",
    ],
  ] as const)("signale %s", (_nom, anchor, message) => {
    const inv = mail({
      redFlags: [
        {
          id: "x",
          label: "Signal mal ancré",
          points: 10,
          explanation: EXPLICATION,
          anchors: [anchor],
        },
      ],
      distractors: [],
    });
    const map = buildPieces(inv);
    expect(map.errors.join(" | ")).toContain(message);
    expect(isPieceMode(inv)).toBe(false);
  });

  it("signale deux fragments qui se chevauchent", () => {
    const inv = mail({
      redFlags: [
        {
          id: "a",
          label: "Premier signal",
          points: 10,
          explanation: EXPLICATION,
          anchors: [{ zone: "body", text: "valider vos coordonnées" }],
        },
        {
          id: "b",
          label: "Second signal",
          points: 10,
          explanation: EXPLICATION,
          anchors: [{ zone: "body", text: "vos coordonnées bancaires" }],
        },
      ],
    });
    expect(buildPieces(inv).errors.join(" ")).toContain("chevauche");
  });

  it("ancre un signal dans les détails et dans un SMS", () => {
    const sms = {
      media: {
        type: "sms-mockup" as const,
        data: {
          from: "BANQUE-INFO",
          receivedAt: "Aujourd'hui 19h53",
          body: "Carte bloquee, validez ici :\nhttp://banque.example/urg",
          details: [{ name: "Historique", value: "Premier message" }],
        },
      },
      redFlags: [
        {
          id: "lien",
          label: "Lien dans un SMS",
          points: 30,
          explanation: EXPLICATION,
          anchors: [
            { zone: "body" as const, text: "http://banque.example/urg" },
          ],
        },
        {
          id: "premier",
          label: "Premier message de cet expéditeur",
          points: 10,
          explanation: EXPLICATION,
          anchors: [{ zone: "detail" as const, name: "Historique" }],
        },
      ],
      distractors: [],
    };
    const map = buildPieces(sms);
    expect(map.errors).toEqual([]);
    expect(isPieceMode(sms)).toBe(true);
    expect(pieceOf(map, "Premier message").flagIds).toEqual(["premier"]);
  });
});

describe("publications et profils sociaux", () => {
  const flag = (id: string, anchors: Record<string, unknown>[]) => ({
    id,
    label: "Un signal de test",
    points: 10,
    explanation: EXPLICATION,
    anchors: anchors as never,
  });

  it("ancre un message privé et la fiche de profil de son auteur", () => {
    const inv = {
      media: {
        type: "linkedin-mockup" as const,
        data: {
          author: "Thomas Lemoine",
          authorHeadline: "Consultant · Ex-Grand Cabinet",
          timeAgo: "à l'instant",
          body: "Hello !\n\nQuel est ton WhatsApp ?",
          profileSummary: {
            connections: "498 relations",
            experience: "Indépendant · depuis 2024",
            sharedConnections: 0,
          },
        },
      },
      redFlags: [
        flag("whatsapp", [{ zone: "body", text: "Quel est ton WhatsApp ?" }]),
        flag("recent", [{ zone: "detail", name: "Expérience" }]),
        flag("commun", [{ zone: "detail", name: "Relations en commun" }]),
      ],
      distractors: [
        {
          id: "cabinet",
          label: "Un ancien employeur connu",
          penalty: 3,
          explanation: EXPLICATION,
          anchors: [{ zone: "headline" as const, text: "Ex-Grand Cabinet" }],
        },
      ],
    };
    const map = buildPieces(inv);
    expect(map.errors).toEqual([]);
    expect(isPieceMode(inv)).toBe(true);
    expect(pieceOf(map, "Aucune relation en commun").flagIds).toEqual([
      "commun",
    ]);
    expect(pieceOf(map, "Ex-Grand Cabinet").distractorIds).toEqual(["cabinet"]);
  });

  it("ancre la bio ligne par ligne, les compteurs et les publications d'un profil", () => {
    const inv = {
      media: {
        type: "x-profile-mockup" as const,
        data: {
          handle: "Marc_Pro",
          displayName: "Marc L.",
          bio: "Conseiller certifié\nParis 8ème\nDM ouverts",
          website: "conseil.example",
          joinedDate: "novembre 2025",
          following: 12,
          followers: 4287,
          recentPosts: [
            { timeAgo: "2 h", text: "Rendement : 28% en 6 mois.\n\nDM." },
            { timeAgo: "5 j", text: "Petit déjeuner.", location: "Paris" },
          ],
        },
      },
      redFlags: [
        flag("promesse", [{ zone: "post", index: 0, text: "28% en 6 mois" }]),
        flag("recent", [{ zone: "joinedDate" }]),
        flag("ratio", [{ zone: "following" }, { zone: "followers" }]),
        flag("lieu", [{ zone: "postLocation", index: 1 }]),
      ],
      distractors: [],
    };
    const map = buildPieces(inv);
    expect(map.errors).toEqual([]);
    expect(pieceOf(map, "28% en 6 mois").flagIds).toEqual(["promesse"]);
    expect(pieceOf(map, "Inscrit en novembre 2025").flagIds).toEqual([
      "recent",
    ]);
    expect(pieceOf(map, "4 287 abonnés").flagIds).toEqual(["ratio"]);
    expect(pieceOf(map, "12 abonnements").flagIds).toEqual(["ratio"]);
    // Chaque ligne de la bio est un morceau a part.
    expect(pieceOf(map, "Paris 8ème").clickable).toBe(true);
    expect(pieceOf(map, "DM ouverts").clickable).toBe(true);
    expect(pieceOf(map, "@Marc_Pro").clickable).toBe(true);
  });

  it("ancre la légende et le lieu de chaque photo, et la photo d'une publication", () => {
    const insta = {
      media: {
        type: "instagram-profile-mockup" as const,
        data: {
          handle: "emma.13",
          displayName: "Emma",
          bio: "Collège Jean Moulin\nDanse",
          grid: [
            { id: "1", photoEmoji: "🎂", caption: "Anniversaire" },
            { id: "2", photoEmoji: "🏫", caption: "Devant", location: "Lyon" },
            { id: "3", photoEmoji: "🐱" },
          ],
        },
      },
      redFlags: [
        flag("college", [
          { zone: "bio", text: "Collège Jean Moulin" },
          { zone: "postLocation", index: 1 },
        ]),
        flag("legende", [{ zone: "post", index: 1 }]),
      ],
      distractors: [],
    };
    const map = buildPieces(insta);
    expect(map.errors).toEqual([]);
    expect(pieceOf(map, "Devant").flagIds).toEqual(["legende"]);
    expect(pieceOf(map, "Lyon").flagIds).toEqual(["college"]);

    const fb = {
      media: {
        type: "facebook-mockup" as const,
        data: {
          author: "Sandra D.",
          timeAgo: "il y a 2 heures",
          location: "Héraklion",
          photo: "vacation-beach",
          body: "On rentre le 28 août.",
        },
      },
      redFlags: [flag("dates", [{ zone: "body", text: "le 28 août" }])],
      distractors: [
        {
          id: "photo",
          label: "Une photo de plage",
          penalty: 5,
          explanation: EXPLICATION,
          anchors: [{ zone: "photo" as const }],
        },
      ],
    };
    const fbMap = buildPieces(fb);
    expect(fbMap.errors).toEqual([]);
    expect(
      fbMap.zones.find((z) => z.zone === "photo")?.pieces[0].distractorIds,
    ).toEqual(["photo"]);
  });

  it("signale une publication qui n'existe pas", () => {
    const inv = {
      media: {
        type: "x-profile-mockup" as const,
        data: {
          handle: "a",
          displayName: "A",
          bio: "Bio",
          recentPosts: [{ timeAgo: "1 h", text: "Un seul post." }],
        },
      },
      redFlags: [flag("absent", [{ zone: "post", index: 3 }])],
      distractors: [],
    };
    expect(buildPieces(inv).errors.join(" ")).toContain("n'existe pas");
  });
});

describe("scènes dessinées", () => {
  const scene = (anchors: Record<string, unknown>[], extra = {}) => ({
    media: {
      type: "photo-office-mockup" as const,
      data: {
        sceneType: "piggyback" as const,
        scene: [
          { id: "door", kind: "open_door" as const, x: 50, y: 50 },
          {
            id: "notice",
            kind: "tailgate_notice" as const,
            x: 10,
            y: 20,
            text: "Chacun badge",
          },
          {
            id: "visitor",
            kind: "unbadged_intruder" as const,
            x: 70,
            y: 60,
            name: "Personne qui attend",
          },
        ],
        details: [{ name: "Heure", value: "Lundi, 8 h 47." }],
        ...extra,
      },
    },
    redFlags: [
      {
        id: "badge",
        label: "Aucun badge visible",
        points: 30,
        explanation: EXPLICATION,
        anchors: anchors as never,
      },
      {
        id: "heure",
        label: "Heure de pointe",
        points: 10,
        explanation: EXPLICATION,
        anchors: [{ zone: "detail" as const, name: "Heure" }],
      },
    ],
    distractors: [
      {
        id: "affiche",
        label: "Une affiche au mur",
        penalty: 3,
        explanation: EXPLICATION,
        anchors: [{ zone: "scene" as const, name: "notice" }],
      },
    ],
  });

  it("fait de chaque objet un morceau cliquable, nommé sans rien révéler", () => {
    const inv = scene([{ zone: "scene", name: "visitor" }]);
    const map = buildPieces(inv);
    expect(map.errors).toEqual([]);
    expect(isPieceMode(inv)).toBe(true);
    const objets = map.zones.filter((z) => z.zone === "scene");
    expect(objets.map((z) => z.key)).toEqual([
      "scene:door",
      "scene:notice",
      "scene:visitor",
    ]);
    // Nom du type par defaut, nom du scenario sinon, texte lisible a la suite.
    expect(objets.map((z) => z.pieces[0].text)).toEqual([
      "Porte",
      "Affiche : « Chacun badge »",
      "Personne qui attend",
    ]);
    expect(objets.every((z) => z.pieces[0].clickable)).toBe(true);
    expect(objets[2].pieces[0].flagIds).toEqual(["badge"]);
    expect(objets[1].pieces[0].distractorIds).toEqual(["affiche"]);
    expect(objets[0].pieces[0].flagIds).toEqual([]);
    expect(pieceOf(map, "Lundi, 8 h 47.").flagIds).toEqual(["heure"]);
    expect(
      resolveMarks(map, ["scene:visitor:0", "scene:door:0"]),
    ).toMatchObject({ foundIds: ["badge"], neutralPieceIds: ["scene:door:0"] });
  });

  it("signale un objet absent de la scène", () => {
    const map = buildPieces(scene([{ zone: "scene", name: "camera" }]));
    expect(map.errors.join(" ")).toContain("n'existe pas");
  });

  it("refuse un fragment de texte sur un objet", () => {
    const map = buildPieces(
      scene([{ zone: "scene", name: "notice", text: "badge" }]),
    );
    expect(map.errors.join(" ")).toContain("objet entier");
  });

  it("refuse deux objets de même id", () => {
    const inv = scene([{ zone: "scene", name: "visitor" }]);
    inv.media.data.scene.push({
      id: "door",
      kind: "open_door" as const,
      x: 20,
      y: 50,
    });
    expect(buildPieces(inv).errors.join(" ")).toContain("deux objets");
  });
});

describe("isPieceMode", () => {
  it("exige que tous les signaux soient ancrés", () => {
    const inv = mail();
    expect(isPieceMode(inv)).toBe(true);
    const sans = mail({
      redFlags: inv.redFlags.map((rf, i) =>
        i === 0 ? { ...rf, anchors: undefined } : rf,
      ),
    });
    expect(isPieceMode(sans)).toBe(false);
  });

  it("garde la liste de cases pour une scène dont les signaux ne sont pas ancrés", () => {
    const inv = {
      ...mail(),
      media: {
        type: "photo-office-mockup" as const,
        data: { sceneType: "office" as const, scene: [] },
      },
    };
    expect(isPieceMode(inv)).toBe(false);
  });
});

describe("resolveMarks", () => {
  it("donne au serveur les mêmes identifiants que la liste de cases", () => {
    const inv = mail();
    const map = buildPieces(inv);
    const marks = [
      pieceOf(map, "paie@exemple-rh.example").id,
      pieceOf(map, "avant demain").id,
      pieceOf(map, "Mardi 16h47").id,
      pieceOf(map, "Bonjour,").id,
    ];
    const r = resolveMarks(map, marks);
    expect(r.foundIds.sort()).toEqual(["domaine", "urgence"]);
    expect(r.distractorIds).toEqual(["heure"]);
    expect(r.neutralPieceIds).toHaveLength(1);
    // 25 + 20 - 5 sur 100 : le calcul du score n'a pas change.
    expect(computeScore(inv, r).score).toBe(40);
  });

  it("ne compte qu'une fois un signal marqué à deux endroits", () => {
    const map = buildPieces(mail());
    const r = resolveMarks(map, [
      pieceOf(map, "sous 2h").id,
      pieceOf(map, "avant demain").id,
    ]);
    expect(r.foundIds).toEqual(["urgence"]);
  });

  it("accorde deux marqueurs de plus que de signaux", () => {
    expect(markerBudget(mail())).toBe(6);
  });
});

// Contenu reel : tout scenario doit se jouer sur la piece.
// Le contenu pro n'est present que chez l'editeur : le test le lit s'il
// est la, et se contente des scenarios de demo sinon.
describe("scénarios jouables sur la pièce", () => {
  const dirs = ["content/enquetes-demo", "content-pro/content/enquetes"]
    .map((d) => path.resolve(process.cwd(), d))
    .filter((d) => fs.existsSync(d));
  const files = dirs.flatMap((d) =>
    fs
      .readdirSync(d)
      .filter((f) => f.endsWith(".mdx"))
      .map((f) => path.join(d, f)),
  );
  const scenarios = files.map((f) => ({
    name: path.basename(f, ".mdx"),
    raw: fs.readFileSync(f, "utf-8"),
    parsed: InvestigationFrontmatterSchema.safeParse(
      matter(fs.readFileSync(f, "utf-8")).data,
    ),
  }));

  // Organismes dont un document a ete lu pour appuyer un chiffre. Ajouter
  // un hote ici, c'est affirmer qu'on a lu le chiffre dans le document lie.
  const SOURCES_LUES = new Set([
    "www.cybermalveillance.gouv.fr",
    "www.vie-publique.fr",
    "www.banque-france.fr",
    "www.amf-france.org",
    "www.cnil.fr",
    "statistiques.interieur.gouv.fr",
    "www.enisa.europa.eu",
    "www.ic3.gov",
    "www.ftc.gov",
    "docs.apwg.org",
    "www.knowbe4.com",
    "facilitiesdive.com",
  ]);

  it("en trouve au moins un", () => {
    expect(scenarios.length).toBeGreaterThan(0);
  });

  // Un scenario invalide ne doit pas sortir du controle en silence.
  it("lit un frontmatter valide dans chaque fichier", () => {
    expect(
      scenarios.filter((s) => !s.parsed.success).map((s) => s.name),
    ).toEqual([]);
  });

  // Un chiffre en surbrillance s'ecrit [==texte==](url). La surbrillance
  // dit « verifie » : elle n'existe donc que sur un lien, en https, vers
  // un organisme dont le document a ete lu.
  it.each(scenarios.map((s) => [s.name, s] as const))(
    "%s ne surligne que des chiffres sourcés",
    (_name, s) => {
      const hotes: string[] = [];
      const reste = s.raw.replace(
        /\[==[^=\]]+==\]\((https:\/\/[^)\s]+)\)/g,
        (_m, url: string) => {
          hotes.push(new URL(url).hostname);
          return "";
        },
      );
      expect(reste, "surbrillance sans lien").not.toContain("==");
      expect(hotes.filter((h) => !SOURCES_LUES.has(h))).toEqual([]);
    },
  );

  it.each(scenarios.map((s) => [s.name, s] as const))(
    "%s se joue sur la pièce",
    (_name, s) => {
      if (!s.parsed.success) throw new Error("frontmatter invalide");
      const inv = s.parsed.data;
      expect(buildPieces(inv).errors).toEqual([]);
      expect(isPieceMode(inv)).toBe(true);
      expect(inv.decision, "décision finale").toBeDefined();
      // Tous les signaux restent atteignables avec les marqueurs accordes.
      const map = buildPieces(inv);
      const porteurs = map.zones
        .flatMap((z) => z.pieces)
        .filter((p) => p.flagIds.length > 0);
      const atteints = new Set<string>();
      let poses = 0;
      for (const p of porteurs) {
        if (p.flagIds.every((id) => atteints.has(id))) continue;
        p.flagIds.forEach((id) => atteints.add(id));
        poses++;
      }
      expect(atteints.size).toBe(inv.redFlags.length);
      expect(poses).toBeLessThanOrEqual(markerBudget(inv));
    },
  );
});
