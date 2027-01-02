"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// =============================================================================
// AdminSidebar - Navigation console dirigeant (refonte juin 2026).
//
// Pattern : barre slim 56px (icônes) qui s'étend à 240px au survol, avec
// sections accordéon ; tiroir plein écran sous lg.
//   - Chaque section est un bouton (icône + titre + chevron) cliquable.
//   - Open / close fluide via grid-template-rows transition (pas de
//     max-height fragile).
//   - Multi-open : on peut garder plusieurs sections ouvertes.
//   - Auto-open : au survol, la section qui contient la page courante
//     s'ouvre ; tout se replie quand le pointeur sort.
//   - Tactile sans survol (iPad) : la barre s'épingle au toucher
//     (`pinned` / `data-expanded`), cf. plus bas.
// =============================================================================

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import type { Role } from "@prisma/client";
import clsx from "clsx";
import {
  SECTIONS,
  SUPERADMIN_SECTIONS,
  type NavItem,
  type Section,
} from "@/lib/admin/menu";
import { ROLE_RANK } from "@/lib/role-hierarchy";

// Les sections du menu, leurs pages et le nom de chacune sont dans
// lib/admin/menu.ts : le fil d'Ariane (lib/admin/fil-ariane.ts) y prend
// aussi le nom des pages.

function isActive(path: string | null, href: string): boolean {
  if (!path) return false;
  return path === href || (href !== "/admin" && path.startsWith(href + "/"));
}

/**
 * Trouve la section qui contient la page courante. Renvoie son id (ou null
 * si aucun match -- cas /admin racine, qui matche le 1er item de Pilotage).
 */
function findActiveSectionId(
  path: string | null,
  sections: Section[],
): string | null {
  if (!path) return null;
  for (const s of sections) {
    if (s.items.some((i) => isActive(path, i.href))) return s.id;
  }
  return null;
}

// =============================================================================
// Composant principal
// =============================================================================

export default function AdminSidebar() {
  const path = usePathname();
  const { data: session } = useSession();
  // Rang numerique du role courant (defaut : MANAGER = 1 si pas de session
  // ou role inconnu, ce qui est conservateur - pendant le tres bref temps
  // de chargement de useSession on n'affiche que les items MANAGER+).
  const currentRole = (session?.user?.role as Role) ?? "MANAGER";
  const currentRank = ROLE_RANK[currentRole] ?? ROLE_RANK.MANAGER;
  const isSuperAdmin = currentRole === "SUPERADMIN";

  // Filtre les sections : on garde un item si son minRole (default MANAGER)
  // est <= au rang courant. Si une section finit vide apres filtrage, on
  // ne la rend pas du tout (evite les accordeons fantomes).
  const sections = useMemo(() => {
    const all = isSuperAdmin ? [...SECTIONS, ...SUPERADMIN_SECTIONS] : SECTIONS;
    return all
      .map((section) => ({
        ...section,
        items: section.items.filter((it) => {
          const minRank = ROLE_RANK[it.minRole ?? "MANAGER"];
          return currentRank >= minRank;
        }),
      }))
      .filter((section) => section.items.length > 0);
  }, [currentRank, isSuperAdmin]);

  const [drawerOpen, setDrawerOpen] = useState(false);

  // Set des sections ouvertes. Comportement : a l'arrivee sur la console
  // (et a chaque changement de route), TOUTES les sections sont repliees.
  // L'auto-ouverture se fait uniquement au hover desktop (cf.
  // handleSidebarEnter) ou par clic explicite de l'utilisateur. Cela donne
  // une console visuellement calme au premier coup d'oeil.
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(),
  );

  const toggleSection = (id: string) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // === Epinglage de la barre (ecrans tactiles) ===
  // Tailwind v4 n'applique `hover:` que sous `@media (hover: hover)` : sur
  // un iPad sans trackpad, la barre slim ne s'etendait jamais et ses items
  // (hidden / grid-rows-[0fr] hors survol) restaient inaccessibles. `pinned`
  // pose `data-expanded` sur l'aside, et chaque classe `group-hover:` a son
  // jumeau `group-data-expanded:`. Toucher le titre ou une section de la
  // barre repliee l'epingle ; toucher hors de la barre, Echap ou un
  // changement de route la replie. A la souris rien ne change : le survol
  // suffit, et le clic sur le titre maintient la barre ouverte.
  const [pinned, setPinned] = useState(false);
  const pin = (sectionId?: string) => {
    setPinned(true);
    const target = sectionId ?? findActiveSectionId(path, sections);
    setOpenSections(target ? new Set([target]) : new Set());
  };
  // Replier referme aussi les sections, comme la sortie du pointeur a la
  // souris : une section laissee ouverte dans la barre repliee y laissait
  // ses items (icones decalees, labels invisibles) sur tactile.
  const unpin = () => {
    setPinned(false);
    setOpenSections(new Set());
  };

  // === Sync de l'etat openSections avec le hover de la sidebar (desktop) ===
  // Comportement souhaite :
  //   - Souris quitte la sidebar (slim 56px) -> on referme TOUTES les
  //     sections en state (les chevrons / items reapparaitront repliees
  //     a la prochaine ouverture).
  //   - Souris entre sur la sidebar (expand 240px) -> on auto-ouvre
  //     UNIQUEMENT la section qui contient la page courante.
  //
  // Permet a l'utilisateur d'avoir un menu "frais" a chaque visite,
  // sans perdre les togglages manuels qu'il fait pendant qu'il survole
  // (l'etat est conserve tant qu'il reste dans la sidebar).
  const handleSidebarEnter = () => {
    if (pinned || !canHover()) return;
    const active = findActiveSectionId(path, sections);
    setOpenSections(active ? new Set([active]) : new Set());
  };
  const handleSidebarLeave = () => {
    if (pinned || !canHover()) return;
    setOpenSections(new Set());
  };

  // Fermeture drawer mobile : ESC + changement de route
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  // Barre epinglee : Echap la replie.
  useEffect(() => {
    if (!pinned) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPinned(false);
        setOpenSections(new Set());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pinned]);

  // Changement de route : le tiroir mobile se ferme ; si la barre etait
  // epinglee, elle se replie et ses sections se referment. Le ref evite de
  // dependre de `pinned` : l'effet ne doit tourner qu'au changement de
  // route, pas a chaque epinglage.
  const pinnedRef = useRef(false);
  useEffect(() => {
    pinnedRef.current = pinned;
  }, [pinned]);
  useEffect(() => {
    setDrawerOpen(false);
    if (pinnedRef.current) {
      setPinned(false);
      setOpenSections(new Set());
    }
  }, [path]);

  // Expose le toggle drawer mobile à la TopBar via window event
  useEffect(() => {
    const handler = () => setDrawerOpen((v) => !v);
    window.addEventListener("admin-toggle-sidebar", handler);
    return () => window.removeEventListener("admin-toggle-sidebar", handler);
  }, []);

  return (
    <>
      {/* =====================================================================
          DESKTOP - sidebar slim 56px qui s'agrandit a 240px au hover.
          Pattern Linear / Notion : icones-only par defaut, labels +
          chevrons + items reveles a l'hover (transition opacity 200ms).
          La sidebar etant fixed, le contenu principal est offset de 56px
          (lg:pl-14 du layout) et la version expanded passe par-dessus en
          overlay -- pas besoin de pousser le contenu.

          `top` vient de --app-chrome-h (cf. app/globals.css) et NON d'un
          top-20 en dur : en mode demo le DemoBanner s'insere au-dessus du
          header, et la sidebar se retrouvait masquee derriere lui.
          ===================================================================== */}
      <aside
        onMouseEnter={handleSidebarEnter}
        onMouseLeave={handleSidebarLeave}
        data-expanded={pinned || undefined}
        className="group hidden lg:flex fixed top-[var(--app-chrome-h)] left-0 bottom-0 z-30 w-14 hover:w-60 data-expanded:w-60 flex-col bg-white dark:bg-slate-950 border-r border-gray-200 dark:border-slate-800 transition-[width] duration-200 ease-out shadow-[2px_0_0_0_transparent] hover:shadow-[2px_0_8px_-2px_rgba(0,0,0,0.08)] data-expanded:shadow-[2px_0_8px_-2px_rgba(0,0,0,0.08)]"
        aria-label="Navigation console"
      >
        {/* Le titre est un bouton : il epingle / replie la barre (seul moyen
            de l'ouvrir sans survol, cf. `pinned`). */}
        <button
          type="button"
          onClick={() => (pinned ? unpin() : pin())}
          aria-expanded={pinned}
          aria-controls="admin-nav-desktop"
          aria-label={pinned ? "Replier le menu" : "Déplier le menu"}
          title={pinned ? "Replier le menu" : "Déplier le menu"}
          className="w-full text-left px-4 pt-4 pb-2 whitespace-nowrap overflow-hidden"
        >
          <span className="text-[10px] uppercase tracking-widest font-bold text-accent-500 flex items-center gap-2">
            <span aria-hidden="true">🎛</span>
            <span className="opacity-0 group-hover:opacity-100 group-data-expanded:opacity-100 transition-opacity duration-150">
              Console
            </span>
          </span>
        </button>

        {/* La nav peut scroller si l'ensemble des sections ouvertes excede
            la hauteur. scrollbar-gutter: stable evite le decalage des items
            quand la scrollbar apparait/disparait. */}
        <nav
          id="admin-nav-desktop"
          aria-label="Sections console admin"
          className="flex-1 overflow-y-auto overflow-x-hidden admin-nav-scroll px-2 py-2 space-y-1"
          style={{ scrollbarGutter: "stable" }}
        >
          {sections.map((section) => (
            <Accordion
              key={section.id}
              section={section}
              path={path}
              isOpen={openSections.has(section.id)}
              onToggle={() => {
                // Barre repliee sur un ecran sans survol : toucher une
                // section epingle la barre et ouvre cette section.
                if (!pinned && !canHover()) pin(section.id);
                else toggleSection(section.id);
              }}
            />
          ))}
        </nav>
      </aside>

      {/* Barre epinglee : un voile referme au toucher hors de la barre,
          comme le tiroir mobile. Sous l'aside (z-30), au-dessus du contenu. */}
      {pinned && (
        <div
          className="hidden lg:block fixed top-[var(--app-chrome-h)] left-0 right-0 bottom-0 z-20 bg-black/20"
          onClick={unpin}
          aria-hidden="true"
        />
      )}

      {/* =====================================================================
          MOBILE - drawer plein écran avec accordeon
          ===================================================================== */}
      {drawerOpen && (
        <>
          <div
            className="lg:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm animate-fadeIn"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Menu console dirigeant"
            className="lg:hidden fixed inset-y-0 left-0 z-50 w-72 bg-white dark:bg-slate-950 shadow-2xl overflow-y-auto animate-slide-up"
          >
            <header className="sticky top-0 bg-white dark:bg-slate-950 border-b border-gray-200 dark:border-slate-800 p-4 flex items-center justify-between z-10">
              <p className="font-bold text-primary-500 dark:text-accent-300 flex items-center gap-2">
                <span aria-hidden="true">🎛</span>
                <span>Console dirigeant</span>
              </p>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fermer le menu"
                className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </header>

            <nav className="p-2 space-y-1">
              {sections.map((section) => (
                <Accordion
                  key={section.id}
                  section={section}
                  path={path}
                  isOpen={openSections.has(section.id)}
                  onToggle={() => toggleSection(section.id)}
                  variant="mobile"
                />
              ))}
            </nav>
          </aside>
        </>
      )}
    </>
  );
}

// Tailwind v4 n'applique `hover:` que sous `@media (hover: hover)` : sur un
// ecran tactile sans pointeur fin (iPad sans trackpad), rien ne survole et la
// barre doit s'epingler au toucher. Evalue a l'evenement, jamais au rendu
// (pas de window cote serveur, pas de desaccord d'hydratation).
function canHover(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(hover: hover)").matches
  );
}

// =============================================================================
// Accordion section : header cliquable + liste d'items revelee a l'ouverture
// =============================================================================

function Accordion({
  section,
  path,
  isOpen,
  onToggle,
  variant = "desktop",
}: {
  section: Section;
  path: string | null;
  isOpen: boolean;
  onToggle: () => void;
  variant?: "desktop" | "mobile";
}) {
  // Section "active" si l'un de ses items matche le path courant (highlight).
  const sectionActive = section.items.some((i) => isActive(path, i.href));

  // En mode desktop slim (parent .group non hover), title et chevron sont
  // mis en `hidden` (vraiment out-of-flow, pas juste opacity:0) pour que
  // l'icone se centre proprement dans la sidebar 56px. Avec
  // `justify-center` au repos et `justify-start` au hover, l'icone est
  // pile au milieu en slim et alignee a gauche en mode large.
  const isDesktop = variant === "desktop";

  return (
    <div className="rounded-xl">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        aria-controls={`section-${section.id}`}
        title={isDesktop ? section.title : undefined}
        className={clsx(
          "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl transition-colors",
          sectionActive
            ? "text-primary-500 dark:text-accent-300"
            : "text-gray-700 dark:text-gray-300",
          "hover:bg-gray-100 dark:hover:bg-slate-800/60",
          isDesktop &&
            "justify-center group-hover:justify-start group-data-expanded:justify-start",
        )}
      >
        <span aria-hidden="true" className="text-base shrink-0 w-5 text-center">
          {section.icon}
        </span>
        <span
          className={clsx(
            "text-left text-sm font-bold truncate whitespace-nowrap",
            isDesktop
              ? "hidden group-hover:block group-data-expanded:block flex-1"
              : "flex-1",
          )}
        >
          {section.title}
        </span>
        <span
          aria-hidden="true"
          className={clsx(
            "shrink-0 text-xs text-gray-500 dark:text-gray-500 transition-transform duration-200",
            isOpen ? "rotate-90" : "rotate-0",
            isDesktop &&
              "hidden group-hover:inline-block group-data-expanded:inline-block",
          )}
        >
          ▶
        </span>
      </button>

      {/* Animation grid-template-rows : passe de 0fr a 1fr pour deplier
          sans avoir besoin de connaitre la hauteur en pixels.
          En mode desktop slim (sans hover) on force grid-rows-[0fr] pour
          que les items des sections ouvertes ne debordent pas en hauteur
          tant que l'user n'expand pas la sidebar. */}
      <div
        id={`section-${section.id}`}
        className={clsx(
          "grid transition-[grid-template-rows] duration-200 ease-out",
          // Bureau : la base est toujours 0fr, seules les variantes survol et
          // epinglage passent a 1fr. Ne jamais emettre grid-rows-[1fr] nu
          // ici : a specificite egale, l'ordre d'emission de Tailwind
          // tranche, et les items d'une section ouverte debordent de la
          // barre repliee.
          isDesktop
            ? isOpen
              ? "grid-rows-[0fr] group-hover:grid-rows-[1fr] group-data-expanded:grid-rows-[1fr]"
              : "grid-rows-[0fr]"
            : isOpen
              ? "grid-rows-[1fr]"
              : "grid-rows-[0fr]",
        )}
      >
        <div className="overflow-hidden">
          <ul className="pl-3 pr-1 pt-1 pb-2 space-y-0.5">
            {section.items.map((item) => (
              <li key={item.href}>
                <NavLink
                  item={item}
                  active={isActive(path, item.href)}
                  variant={variant}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// NavLink : item ordinaire dans une section
// =============================================================================

function NavLink({
  item,
  active,
  variant,
}: {
  item: NavItem;
  active: boolean;
  variant: "desktop" | "mobile";
}) {
  const isDesktop = variant === "desktop";
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={isDesktop ? item.label : undefined}
      className={clsx(
        "relative flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors",
        active
          ? variant === "mobile"
            ? "bg-accent-500 text-white font-bold shadow-sm"
            : "bg-accent-500/10 text-accent-500 dark:bg-accent-500/15 dark:text-accent-300 font-semibold"
          : "text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-slate-800/60 hover:text-primary-500 dark:hover:text-accent-300",
      )}
    >
      {active && variant === "desktop" && (
        <span
          aria-hidden="true"
          className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full bg-accent-500"
        />
      )}
      <span aria-hidden="true" className="text-base shrink-0 w-4 text-center">
        {item.icon}
      </span>
      <span
        className={clsx(
          "flex-1 truncate whitespace-nowrap",
          isDesktop &&
            "opacity-0 group-hover:opacity-100 group-data-expanded:opacity-100 transition-opacity duration-150",
        )}
      >
        {item.label}
      </span>
      {item.gate && (
        <span
          className={clsx(
            "shrink-0 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full",
            active && variant === "mobile"
              ? "bg-white/20 text-white"
              : "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300",
            isDesktop &&
              "opacity-0 group-hover:opacity-100 group-data-expanded:opacity-100 transition-opacity duration-150",
          )}
          title={`Inclus à partir de l'offre ${item.gate}`}
        >
          {item.gate}
        </span>
      )}
    </Link>
  );
}
