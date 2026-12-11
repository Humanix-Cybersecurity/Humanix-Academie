// SPDX-License-Identifier: AGPL-3.0-or-later
// Renderer markdown ULTRA SIMPLE et SAFE - pas de HTML brut accepte.
// Sortie : tableau de blocks typed que React rendera proprement (pas de
// dangerouslySetInnerHTML).
// Couvre : H1, H2, H3, paragraphes, listes a puces, listes ordonnees, blockquotes.
//
// Les contenus sont ecrits avec des lignes repliees vers 66 colonnes. Deux
// regles en decoulent, a ne pas defaire :
//   - une puce ecrite sur plusieurs lignes reste UNE puce : ses lignes de
//     suite, plus indentees que son marqueur, lui sont rattachees ;
//   - des lignes « > » consecutives forment UNE citation, dont le contenu
//     est lui-meme du markdown (paragraphes, listes).
// Sans elles, la suite d'une puce devenait un paragraphe a part (liste
// coupee en deux) et un gras a cheval sur deux lignes gardait ses
// asterisques a l'ecran.

export type MdBlock =
  | { type: "h1"; text: string }
  | { type: "h2"; text: string }
  | { type: "h3"; text: string }
  | { type: "p"; text: string }
  | { type: "ul"; items: string[] }
  // `start` : numero de la premiere puce quand ce n'est pas 1 (voir olStart).
  | { type: "ol"; items: string[]; start?: number }
  | { type: "quote"; blocks: MdBlock[] }
  | { type: "code"; text: string }
  | { type: "table"; headers: string[]; rows: string[][] };

/**
 * Detecte si une ligne ressemble a un separateur de tableau GFM.
 * Format : `|---|---|` ou `| --- | :---: | ---: |` etc.
 * Au minimum 2 colonnes (sinon c'est juste une ligne avec |).
 */
function isTableSeparator(line: string): boolean {
  const t = line.trim();
  if (!t.startsWith("|")) return false;
  // Cellules : split sur | en retirant les vides de bord
  const cells = t
    .split("|")
    .slice(1, -1)
    .map((c) => c.trim());
  if (cells.length < 1) return false;
  return cells.every((c) => /^:?-{3,}:?$/.test(c));
}

/**
 * Parse une ligne de tableau GFM en cells.
 * "| a | b | c |" -> ["a", "b", "c"]
 * Tolere les | de bord manquants ("a | b | c" -> ["a", "b", "c"]).
 */
function parseTableRow(line: string): string[] {
  const t = line.trim();
  // On ne split que sur les | "non echappes" - ici on reste simple :
  // on remplace \| par un sentinel temporaire, on split, puis on remet.
  const SENTINEL = "\u0000PIPE\u0000";
  const escaped = t.replace(/\\\|/g, SENTINEL);
  const parts = escaped.split("|");
  // Si la ligne commence/finit par | les cellules de bord sont vides -> drop
  if (parts.length > 0 && parts[0].trim() === "") parts.shift();
  if (parts.length > 0 && parts[parts.length - 1].trim() === "") parts.pop();
  return parts.map((c) => c.replace(new RegExp(SENTINEL, "g"), "|").trim());
}

/** Nombre de blancs en tete de ligne. */
function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Ligne de citation (deja rognee) : « > » seul, ou « > texte ». */
function isQuoteLine(trimmed: string): boolean {
  return trimmed === ">" || trimmed.startsWith("> ");
}

/**
 * Vrai si la ligne (deja rognee) ouvre un autre bloc : puce, titre,
 * citation ou tableau. Une telle ligne ferme le paragraphe en cours et n'est
 * jamais la suite d'une puce.
 *
 * L'espace apres le marqueur est exige : un mot en italique en debut de
 * ligne (« *atteignable* ») n'est pas une puce. Sans cet espace strict, le
 * paragraphe etait coupe et la ligne silencieusement perdue (brief de
 * l'enquete du bureau de Karim, tronque a partir de `*atteignable*`).
 *
 * `inQuote` : a l'interieur d'une citation, un chevron en debut de ligne
 * est du texte (« > 50 salaries »), pas une citation dans la citation.
 */
function startsBlock(trimmed: string, inQuote: boolean): boolean {
  return (
    /^([-*]|\d+\.|#{1,6})\s/.test(trimmed) ||
    (!inQuote && isQuoteLine(trimmed)) ||
    trimmed.startsWith("|")
  );
}

/**
 * Lit une liste a partir de la ligne `start`. Chaque puce absorbe ses lignes
 * de suite : non vides, plus indentees que son marqueur, et qui n'ouvrent pas
 * un autre bloc. Une ligne au meme niveau que le marqueur ferme la liste,
 * comme avant : c'est un paragraphe.
 */
function readList(
  lines: string[],
  start: number,
  isItem: (trimmed: string) => boolean,
  strip: (trimmed: string) => string,
  inQuote: boolean,
): { items: string[]; next: number } {
  const items: string[] = [];
  let i = start;
  while (i < lines.length && isItem(lines[i].trim())) {
    const indent = indentOf(lines[i]);
    const parts = [strip(lines[i].trim())];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      indentOf(lines[i]) > indent &&
      !startsBlock(lines[i].trim(), inQuote)
    ) {
      parts.push(lines[i].trim());
      i++;
    }
    items.push(parts.filter((p) => p !== "").join(" "));
  }
  return { items, next: i };
}

/**
 * Numero ecrit devant la premiere puce d'une liste numerotee, s'il n'est pas 1.
 *
 * Des puces numerotees separees par une ligne vide donnent autant de listes
 * d'une puce : sans ce numero, chacune s'afficherait « 1. ». Dans une
 * citation, l'ancien rendu montrait le numero ecrit par l'auteur ; il ne
 * faut pas le perdre en rendant la liste (modele de lettre de l'article
 * « deces-numerique » de la librairie, numerote de 1 a 6).
 */
function olStart(trimmed: string): number | undefined {
  const n = Number(/^\d+/.exec(trimmed)?.[0]);
  return Number.isSafeInteger(n) && n !== 1 ? n : undefined;
}

export function parseMarkdown(src: string): MdBlock[] {
  return parseBlocks(src, false);
}

/**
 * `inQuote` : on lit l'interieur d'une citation. On n'y ouvre pas de
 * citation imbriquee : sur les 522 debriefs du catalogue, la seule ligne
 * « > > » est un « > 50 » (plus de 50 salaries) tombe en debut de ligne.
 */
function parseBlocks(src: string, inQuote: boolean): MdBlock[] {
  const lines = src.split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trim = line.trim();

    if (!trim) {
      i++;
      continue;
    }

    if (trim.startsWith("# ")) {
      blocks.push({ type: "h1", text: trim.slice(2).trim() });
      i++;
      continue;
    }
    if (trim.startsWith("## ")) {
      blocks.push({ type: "h2", text: trim.slice(3).trim() });
      i++;
      continue;
    }
    if (trim.startsWith("### ")) {
      blocks.push({ type: "h3", text: trim.slice(4).trim() });
      i++;
      continue;
    }
    if (!inQuote && isQuoteLine(trim)) {
      // Citation : toutes les lignes « > » qui se suivent forment un seul
      // bloc. On retire le marqueur et on relit l'interieur comme du
      // markdown : les lignes d'un meme paragraphe se recollent (un gras a
      // cheval sur deux lignes est donc referme), une ligne « > » vide
      // separe deux paragraphes, et une liste citee reste une liste.
      const inner: string[] = [];
      while (i < lines.length && isQuoteLine(lines[i].trim())) {
        const t = lines[i].trim();
        inner.push(t === ">" ? "" : t.slice(2));
        i++;
      }
      const quoted = parseBlocks(inner.join("\n"), true);
      // Des « > » sans aucun texte ne produisent rien, plutot qu'un
      // paragraphe « > ».
      if (quoted.length > 0) blocks.push({ type: "quote", blocks: quoted });
      continue;
    }
    if (trim.startsWith("- ") || trim.startsWith("* ")) {
      const { items, next } = readList(
        lines,
        i,
        (t) => t.startsWith("- ") || t.startsWith("* "),
        (t) => t.slice(2).trim(),
        inQuote,
      );
      i = next;
      blocks.push({ type: "ul", items });
      continue;
    }
    if (/^\d+\.\s/.test(trim)) {
      const { items, next } = readList(
        lines,
        i,
        (t) => /^\d+\.\s/.test(t),
        (t) => t.replace(/^\d+\.\s/, "").trim(),
        inQuote,
      );
      i = next;
      const start = olStart(trim);
      blocks.push(
        start === undefined
          ? { type: "ol", items }
          : { type: "ol", items, start },
      );
      continue;
    }

    // Tableau GFM : detecte si la ligne courante commence par | ET la ligne
    // suivante est un separateur |---|---|. On parse la 1ere ligne comme
    // headers, on saute le separateur, puis on agrege les rangees suivantes
    // tant qu'elles commencent par |.
    if (
      trim.startsWith("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(lines[i]);
      i += 2; // saute la ligne d'en-tetes + le separateur
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Paragraphe : aggregue lignes consecutives non-vides, jusqu'a la
    // premiere qui ouvre un autre bloc. ATTENTION : startsBlock exige un
    // ESPACE apres le marqueur (#, >, -, *, 1.), voir son commentaire.
    const paragLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !startsBlock(lines[i].trim(), inQuote)
    ) {
      paragLines.push(lines[i]);
      i++;
    }
    if (paragLines.length > 0) {
      blocks.push({ type: "p", text: paragLines.join(" ").trim() });
    } else {
      // Securite : si on n'a rien push et qu'on n'a pas avance, on force +1
      // pour eviter une boucle infinie sur un edge case.
      i++;
    }
  }
  return blocks;
}

/**
 * Convertit le contenu markdown en texte brut (pour TTS).
 */
export function markdownToPlainText(src: string): string {
  return src
    .replace(/^\|[\s\-:|]+\|\s*$/gm, "") // separateurs de tableau (|---|---|)
    .replace(/^\|(.+)\|\s*$/gm, (_match, inner: string) =>
      // Lignes de tableau : on remplace les | par " - " pour rester lisible
      // en TTS, et on retire les espaces de bord.
      inner
        .split("|")
        .map((c) => c.trim())
        .filter((c) => c.length > 0)
        .join(" - "),
    )
    .replace(/^#{1,6}\s/gm, "") // titres
    .replace(/^>\s/gm, "") // quotes
    .replace(/^[-*]\s/gm, "• ") // listes
    .replace(/^\d+\.\s/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // liens : [texte](url) -> texte
    .replace(/==([^=]+)==/g, "$1") // chiffre source : ==texte== -> texte
    .replace(/\*\*(.+?)\*\*/g, "$1") // gras
    .replace(/\*(.+?)\*/g, "$1") // italique
    .replace(/`([^`]+)`/g, "$1") // code inline
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * Token retourne par renderInline -- le rendu React est fait cote MarkdownView.
 * On reste pure JS ici (testable, sans dependance React).
 */
export type InlineToken =
  | string
  | { bold: string }
  | { italic: string }
  | { code: string }
  // `mark` : chiffre source, ecrit [==texte==](url). Voir sourcedText.
  | { link: { text: string; href: string; mark?: true } };

/**
 * Whitelist de protocoles autorises pour les liens markdown.
 * Interdit explicitement : javascript:, data:, vbscript:, file:, about:.
 * SECURITE : applique avant toute creation de <a href> dans le rendu React.
 */
const ALLOWED_LINK_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

function isSafeLinkUrl(raw: string): boolean {
  try {
    // Url relatives (commencant par /) sont sures
    if (raw.startsWith("/") && !raw.startsWith("//")) return true;
    // Url protocole-relative //example.com -> on parse en https
    const u = new URL(raw, "https://placeholder.invalid");
    return ALLOWED_LINK_PROTOCOLS.has(u.protocol);
  } catch {
    return false;
  }
}

/**
 * Chiffre source : un lien dont le texte est encadre de `==`, comme
 * `[==351 M EUR==](https://...)`. Il est affiche en surbrillance et mene
 * au document ou le chiffre a ete lu. Renvoie le texte sans ses marqueurs,
 * ou null si le lien est un lien ordinaire.
 *
 * La surbrillance n'existe QUE sur un lien : `==texte==` hors d'un lien
 * reste du texte brut, marqueurs compris. Un chiffre mis en avant sans sa
 * source se verrait donc a l'ecran au lieu de passer pour verifie.
 */
function sourcedText(linkText: string): string | null {
  const m = /^==([^=]+)==$/.exec(linkText.trim());
  return m ? m[1].trim() : null;
}

/**
 * Tokenizer markdown inline. Reconnait dans cet ordre de priorite :
 *   1. liens     : [texte](url)
 *   2. code      : `code`
 *   3. bold      : **texte**
 *   4. italic    : *texte* ou _texte_
 *   5. plain text reste
 *
 * Idempotent : tout pattern non reconnu reste en string brute.
 * SAFE : les liens passent par isSafeLinkUrl() -- les liens malveillants
 * (javascript:, data:, etc.) sont rendus en texte brut, pas en <a>.
 */
export function renderInline(text: string): InlineToken[] {
  // Regex unifiee : capture les 4 patterns en ordre de priorite.
  // Groupes : 1=link-text 2=link-url 3=code 4=bold 5=italic-* 6=italic-_
  const re =
    /\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|_([^_]+)_/g;

  const tokens: InlineToken[] = [];
  let lastIndex = 0;
  let m: RegExpExecArray | null;

  while ((m = re.exec(text)) !== null) {
    if (m.index > lastIndex) {
      tokens.push(text.slice(lastIndex, m.index));
    }
    if (m[1] !== undefined && m[2] !== undefined) {
      // Lien : si l'URL n'est pas safe, fallback en texte plain (m[0] = match
      // original byte-exact, evite toute surprise sur les chars echappes/parenth)
      const linkText = m[1];
      const href = m[2].trim();
      if (isSafeLinkUrl(href)) {
        const sourced = sourcedText(linkText);
        tokens.push(
          sourced === null
            ? { link: { text: linkText, href } }
            : { link: { text: sourced, href, mark: true } },
        );
      } else {
        tokens.push(m[0]); // pas exploitable : reste juste du texte brut
      }
    } else if (m[3] !== undefined) {
      tokens.push({ code: m[3] });
    } else if (m[4] !== undefined) {
      tokens.push({ bold: m[4] });
    } else if (m[5] !== undefined) {
      tokens.push({ italic: m[5] });
    } else if (m[6] !== undefined) {
      tokens.push({ italic: m[6] });
    }
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex < text.length) {
    tokens.push(text.slice(lastIndex));
  }
  return tokens;
}

/**
 * @deprecated Utilise renderInline (gere bold + italic + code + links).
 * Conserve pour retro-compat avec d'anciens consommateurs eventuels.
 */
export function renderInlineBold(text: string): (string | { bold: string })[] {
  return renderInline(text).filter(
    (t): t is string | { bold: string } =>
      typeof t === "string" || (typeof t === "object" && "bold" in t),
  );
}
