// SPDX-License-Identifier: AGPL-3.0-or-later
// Decoupe d'une piece (mail, SMS, publication ou profil d'un reseau social,
// scene dessinee) en morceaux cliquables.
//
// Le lecteur d'enquete affichait la piece comme un decor, puis une liste de
// cases qui enoncait les reponses. Ici la piece elle-meme devient le terrain :
// chaque zone (expediteur, objet, corps, liens, details) est decoupee en
// morceaux, et chaque morceau sait quels signaux et quels faux positifs il
// porte. Un morceau qui ne porte rien reste cliquable : rien ne distingue a
// l'ecran un indice d'un passage anodin.
//
// Fonction pure, partagee par le lecteur (client) et par les tests de
// contenu : un ancrage introuvable ou ambigu est une erreur d'ecriture du
// scenario, et le lecteur retombe alors sur la liste de cases.

import {
  SCENE_KIND_NAMES,
  type Anchor,
  type AnchorZone,
  type InvestigationFrontmatter,
} from "./types";

export type Piece = {
  // Identifiant stable dans le scenario, ex. "body:3", "link0:0".
  id: string;
  text: string;
  // false : blancs ou ponctuation, rendus tels quels, non cliquables.
  clickable: boolean;
  flagIds: string[];
  distractorIds: string[];
  // Renseigne pour un lien : la cible reelle, a comparer au texte affiche.
  realHref?: string;
};

export type PieceZone = {
  // Cle unique de la zone, ex. "subject", "link0", "detail:Répondre à".
  key: string;
  zone: AnchorZone;
  // Nom de la ligne pour une zone "detail".
  name?: string;
  pieces: Piece[];
};

export type PieceMap = {
  zones: PieceZone[];
  errors: string[];
};

// Zones qui existent en plusieurs exemplaires, distinguees par `index`.
const INDEXED_ZONES: readonly AnchorZone[] = ["link", "post", "postLocation"];

type SplitMode = "none" | "paragraph" | "line";

type Carrier = { kind: "flag" | "distractor"; id: string; anchor: Anchor };

type Span = {
  start: number;
  end: number;
  flagIds: string[];
  distractorIds: string[];
  realHref?: string;
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Cherche un fragment en tolerant les differences de blancs : un corps de
// mail est coupe a 60 colonnes dans le YAML, l'auteur de l'ancrage ne doit
// pas avoir a reproduire les retours a la ligne.
function findAll(haystack: string, needle: string): [number, number][] {
  const pattern = needle.trim().split(/\s+/).map(escapeRegExp).join("\\s+");
  if (!pattern) return [];
  const re = new RegExp(pattern, "g");
  const out: [number, number][] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(haystack)) !== null) {
    out.push([m.index, m.index + m[0].length]);
    if (m[0].length === 0) re.lastIndex++;
  }
  return out;
}

const HAS_CONTENT = /[\p{L}\p{N}]/u;

// Decoupe le texte laisse libre entre deux fragments ancres. Dans un corps
// de message, on coupe aux lignes vides : chaque paragraphe est un morceau.
// Dans une bio, chaque ligne est une information a part.
function splitFree(text: string, mode: SplitMode): string[] {
  if (mode === "none") return [text];
  const cut = mode === "line" ? /(\n\s*)/ : /(\n[ \t]*\n\s*)/;
  return text.split(cut).filter((t) => t.length > 0);
}

/** Ce que le carnet et les lecteurs d'ecran disent d'un objet de scene. */
export function sceneItemText(item: {
  kind: keyof typeof SCENE_KIND_NAMES;
  name?: string;
  text?: string;
}): string {
  const name = item.name ?? SCENE_KIND_NAMES[item.kind];
  return item.text ? `${name} : « ${item.text} »` : name;
}

/** Nombre entier a la francaise, sans dependre de la locale du moteur. */
export function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
}

function cutZone(
  key: string,
  text: string,
  spans: Span[],
  mode: SplitMode,
): Piece[] {
  const pieces: Piece[] = [];
  let n = 0;
  const push = (t: string, span?: Span) => {
    if (t.length === 0) return;
    if (span) {
      // Les blancs en bord de fragment restent hors du morceau cliquable.
      pieces.push({
        id: `${key}:${n++}`,
        text: t,
        clickable: true,
        flagIds: span.flagIds,
        distractorIds: span.distractorIds,
        ...(span.realHref ? { realHref: span.realHref } : {}),
      });
      return;
    }
    for (const part of splitFree(t, mode)) {
      const lead = part.match(/^\s*/)?.[0] ?? "";
      const trail =
        lead.length === part.length ? "" : (part.match(/\s*$/)?.[0] ?? "");
      const core = part.slice(lead.length, part.length - trail.length);
      const inert = (s: string) => {
        if (s.length === 0) return;
        pieces.push({
          id: `${key}:${n++}`,
          text: s,
          clickable: false,
          flagIds: [],
          distractorIds: [],
        });
      };
      inert(lead);
      if (core.length > 0) {
        pieces.push({
          id: `${key}:${n++}`,
          text: core,
          clickable: HAS_CONTENT.test(core),
          flagIds: [],
          distractorIds: [],
        });
      }
      inert(trail);
    }
  };
  let cursor = 0;
  for (const span of spans) {
    push(text.slice(cursor, span.start));
    push(text.slice(span.start, span.end), span);
    cursor = span.end;
  }
  push(text.slice(cursor));
  return pieces;
}

function sameTarget(
  a: Anchor,
  zone: AnchorZone,
  index?: number,
  name?: string,
) {
  if (a.zone !== zone) return false;
  if (INDEXED_ZONES.includes(zone)) return (a.index ?? 0) === index;
  if (zone === "detail" || zone === "scene") return a.name === name;
  return true;
}

/**
 * Construit la carte des morceaux d'une enquete mail ou SMS.
 * `errors` est vide quand tous les ancrages ont ete resolus.
 */
export function buildPieces(
  inv: Pick<InvestigationFrontmatter, "media" | "redFlags" | "distractors">,
): PieceMap {
  const errors: string[] = [];
  const media = inv.media;

  const carriers: Carrier[] = [
    ...inv.redFlags.flatMap((rf) =>
      (rf.anchors ?? []).map((anchor): Carrier => ({
        kind: "flag",
        id: rf.id,
        anchor,
      })),
    ),
    ...inv.distractors.flatMap((d) =>
      (d.anchors ?? []).map((anchor): Carrier => ({
        kind: "distractor",
        id: d.id,
        anchor,
      })),
    ),
  ];
  const used = new Set<Carrier>();

  const zones: PieceZone[] = [];

  const addZone = (
    zone: AnchorZone,
    text: string | undefined,
    opts: {
      index?: number;
      name?: string;
      realHref?: string;
      reserved?: Span[];
      split?: SplitMode;
    } = {},
  ) => {
    if (text === undefined || text.length === 0) return;
    const key = INDEXED_ZONES.includes(zone)
      ? `${zone}${opts.index}`
      : zone === "detail" || zone === "scene"
        ? `${zone}:${opts.name}`
        : zone;
    const mine = carriers.filter((c) =>
      sameTarget(c.anchor, zone, opts.index, opts.name),
    );
    const spans: Span[] = [...(opts.reserved ?? [])];
    const add = (start: number, end: number, c: Carrier) => {
      const same = spans.find((s) => s.start === start && s.end === end);
      const target = same ?? {
        start,
        end,
        flagIds: [],
        distractorIds: [],
      };
      if (!same) {
        const clash = spans.find((s) => start < s.end && s.start < end);
        if (clash) {
          errors.push(
            `${c.id} : l'ancrage chevauche un autre fragment dans ${key}`,
          );
          return;
        }
        spans.push(target);
      }
      const list = c.kind === "flag" ? target.flagIds : target.distractorIds;
      if (!list.includes(c.id)) list.push(c.id);
    };
    for (const c of mine) {
      used.add(c);
      if (zone === "scene" && c.anchor.text !== undefined) {
        errors.push(`${c.id} : un ancrage de scene porte sur l'objet entier`);
        continue;
      }
      if (c.anchor.text === undefined) {
        if (zone === "body") {
          errors.push(`${c.id} : un ancrage dans le corps exige un fragment`);
          continue;
        }
        add(0, text.length, c);
        continue;
      }
      const found = findAll(text, c.anchor.text);
      if (found.length !== 1) {
        errors.push(
          `${c.id} : « ${c.anchor.text} » trouve ${found.length} fois dans ${key}`,
        );
        continue;
      }
      add(found[0][0], found[0][1], c);
    }
    spans.sort((a, b) => a.start - b.start);
    const whole = spans.find((s) => s.start === 0 && s.end === text.length);
    if (whole && opts.realHref) whole.realHref = opts.realHref;
    const pieces =
      spans.length === 0 && opts.realHref
        ? cutZone(
            key,
            text,
            [
              {
                start: 0,
                end: text.length,
                flagIds: [],
                distractorIds: [],
                realHref: opts.realHref,
              },
            ],
            "none",
          )
        : cutZone(
            key,
            text,
            spans,
            opts.split ?? (zone === "body" ? "paragraph" : "none"),
          );
    zones.push({
      key,
      zone,
      ...(opts.name ? { name: opts.name } : {}),
      pieces,
    });
  };

  if (media.type === "email-mockup") {
    const m = media.data;
    addZone("subject", m.subject);
    addZone("from", m.from);
    addZone("fromEmail", m.fromEmail);
    addZone("to", m.to);
    addZone("sentAt", m.sentAt);
    // Un lien dont le libelle figure dans le corps se joue la ou il est
    // ecrit ; les autres sont listes sous le corps.
    const links = m.links ?? [];
    const inline: Span[] = [];
    const inlined = new Set<number>();
    links.forEach((link, index) => {
      const found = findAll(m.body, link.label);
      if (found.length !== 1) return;
      const span: Span = {
        start: found[0][0],
        end: found[0][1],
        flagIds: [],
        distractorIds: [],
        realHref: link.realHref,
      };
      for (const c of carriers) {
        if (!sameTarget(c.anchor, "link", index)) continue;
        used.add(c);
        if (c.anchor.text !== undefined) {
          errors.push(`${c.id} : un ancrage de lien porte sur le lien entier`);
          continue;
        }
        const list = c.kind === "flag" ? span.flagIds : span.distractorIds;
        if (!list.includes(c.id)) list.push(c.id);
      }
      inline.push(span);
      inlined.add(index);
    });
    addZone("body", m.body, { reserved: inline });
    links.forEach((link, index) => {
      if (inlined.has(index)) return;
      addZone("link", link.label, { index, realHref: link.realHref });
    });
    if (m.hasAttachment) {
      addZone("attachment", m.attachmentName ?? "Pièce jointe");
    }
    (m.details ?? []).forEach((d) => {
      addZone("detail", d.value, { name: d.name });
    });
  } else if (media.type === "sms-mockup") {
    const m = media.data;
    addZone("from", m.from);
    addZone("receivedAt", m.receivedAt);
    addZone("body", m.body);
    (m.details ?? []).forEach((d) => {
      addZone("detail", d.value, { name: d.name });
    });
  } else if (media.type === "linkedin-mockup") {
    const m = media.data;
    addZone("author", m.author);
    addZone("headline", m.authorHeadline);
    addZone("timeAgo", m.timeAgo);
    addZone("body", m.body);
    const p = m.profileSummary;
    if (p) {
      addZone("detail", p.connections, { name: "Relations" });
      addZone("detail", p.experience, { name: "Expérience" });
      addZone("detail", p.city, { name: "Ville" });
      if (p.sharedConnections !== undefined) {
        addZone(
          "detail",
          p.sharedConnections === 0
            ? "Aucune relation en commun"
            : `${p.sharedConnections} relation${p.sharedConnections > 1 ? "s" : ""} en commun`,
          { name: "Relations en commun" },
        );
      }
    }
  } else if (media.type === "facebook-mockup") {
    const m = media.data;
    addZone("author", m.author);
    addZone("timeAgo", m.timeAgo);
    addZone("location", m.location);
    addZone("body", m.body);
    if (m.photo) addZone("photo", "Photo jointe à la publication");
  } else if (media.type === "photo-office-mockup") {
    // Un objet de la scene = un morceau. Son texte est son nom neutre,
    // suivi de ce qui est ecrit dessus : c'est ce que montre le carnet.
    const seen = new Set<string>();
    for (const item of media.data.scene) {
      if (seen.has(item.id)) {
        errors.push(`${item.id} : deux objets de la scene portent cet id`);
        continue;
      }
      seen.add(item.id);
      addZone("scene", sceneItemText(item), { name: item.id });
    }
    (media.data.details ?? []).forEach((d) => {
      addZone("detail", d.value, { name: d.name });
    });
  } else {
    const m = media.data;
    addZone("displayName", m.displayName);
    addZone("handle", `@${m.handle}`);
    addZone("bio", m.bio, { split: "line" });
    if (media.type === "x-profile-mockup") {
      addZone("location", media.data.location);
    }
    addZone("website", m.website);
    if (media.type === "x-profile-mockup") {
      const j = media.data.joinedDate;
      addZone("joinedDate", j ? `Inscrit en ${j}` : undefined);
    }
    if (m.following !== undefined) {
      addZone("following", `${formatCount(m.following)} abonnements`);
    }
    if (m.followers !== undefined) {
      addZone("followers", `${formatCount(m.followers)} abonnés`);
    }
    if (media.type === "x-profile-mockup") {
      media.data.recentPosts.forEach((post, index) => {
        addZone("post", post.text, { index, split: "paragraph" });
        addZone("postLocation", post.location, { index });
      });
    } else {
      media.data.grid.forEach((post, index) => {
        addZone("post", post.caption, { index });
        addZone("postLocation", post.location, { index });
      });
    }
  }

  for (const c of carriers) {
    if (!used.has(c)) {
      errors.push(`${c.id} : la zone ${c.anchor.zone} n'existe pas ici`);
    }
  }
  return { zones, errors };
}

/**
 * Vrai quand l'enquete se joue sur la piece : tous les signaux ancres,
 * aucun ancrage en erreur. Sinon le lecteur garde la liste de cases.
 */
export function isPieceMode(
  inv: Pick<InvestigationFrontmatter, "media" | "redFlags" | "distractors">,
): boolean {
  if (!inv.redFlags.every((rf) => (rf.anchors ?? []).length > 0)) return false;
  return buildPieces(inv).errors.length === 0;
}

/** Nombre de marqueurs accordes : assez pour tout trouver, pas pour tout marquer. */
export function markerBudget(
  inv: Pick<InvestigationFrontmatter, "redFlags">,
): number {
  return inv.redFlags.length + 2;
}

/** Ramene un ensemble de morceaux marques aux identifiants que note le serveur. */
export function resolveMarks(
  map: PieceMap,
  markedIds: Iterable<string>,
): { foundIds: string[]; distractorIds: string[]; neutralPieceIds: string[] } {
  const marked = new Set(markedIds);
  const found = new Set<string>();
  const distractors = new Set<string>();
  const neutral: string[] = [];
  for (const zone of map.zones) {
    for (const piece of zone.pieces) {
      if (!marked.has(piece.id)) continue;
      piece.flagIds.forEach((id) => found.add(id));
      piece.distractorIds.forEach((id) => distractors.add(id));
      if (piece.flagIds.length === 0 && piece.distractorIds.length === 0) {
        neutral.push(piece.id);
      }
    }
  }
  return {
    foundIds: [...found],
    distractorIds: [...distractors],
    neutralPieceIds: neutral,
  };
}
