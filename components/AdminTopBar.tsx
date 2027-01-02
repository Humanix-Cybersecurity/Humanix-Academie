"use client";

// SPDX-License-Identifier: AGPL-3.0-or-later
// =============================================================================
// AdminTopBar - Barre supérieure de la console dirigeant.
//
// Style Linear/Vercel : sticky top, hauteur compacte, breadcrumb dynamique.
//
// Contenu :
//   - Burger mobile (ouvre le drawer sidebar via window event)
//   - Breadcrumb contextuel
//   - Trigger de la palette de commandes globale (ctrl/cmd+K)
//
// Ce qu'on n'a PAS (intentionnellement) :
//   - Pas de menu utilisateur (déjà dans HeaderBar global du site)
//   - Pas de notifications (placeholder inutile)
//   - Pas de theme toggle (déjà dans HeaderBar)
// =============================================================================

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminSearchTrigger } from "@/components/admin/AdminSearchBox";
import { filDeLaConsole, type Maillon } from "@/lib/admin/fil-ariane";

type Props = {
  // Conservé dans la signature pour rétro-compat layout.tsx, mais non utilisé.
  user?: { name?: string; email?: string };
};

// =============================================================================
// Composant principal
// =============================================================================

export default function AdminTopBar(_props: Props) {
  const pathname = usePathname() ?? "/admin";
  const breadcrumb = filDeLaConsole(pathname);

  // Burger mobile : déclenche un event qui ouvre le drawer de la sidebar
  const toggleSidebar = () => {
    window.dispatchEvent(new Event("admin-toggle-sidebar"));
  };

  return (
    <header
      className="sticky top-0 z-20 h-12 lg:h-14 flex items-center gap-3 px-3 lg:px-6 border-b border-gray-200 dark:border-slate-800 bg-white/80 dark:bg-slate-950/80 backdrop-blur-md"
      aria-label="Barre supérieure console"
    >
      {/* Mobile burger (déclenche drawer sidebar) */}
      <button
        type="button"
        onClick={toggleSidebar}
        className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-600 dark:text-gray-300"
        aria-label="Ouvrir le menu"
      >
        <span aria-hidden="true" className="text-lg">
          ☰
        </span>
      </button>

      {/* Breadcrumb - seul élément utile de cette barre */}
      <Breadcrumb items={breadcrumb} />

      {/* Spacer pour pousser le trigger SearchBox a droite */}
      <div className="flex-1" />

      {/* Trigger palette de commandes (ctrl/cmd+K).
          Cache en mobile (le ctrl-K reste fonctionnel). */}
      <AdminSearchTrigger />
    </header>
  );
}

// =============================================================================
// Sous-composants
// =============================================================================

function Breadcrumb({ items }: { items: Maillon[] }) {
  return (
    <nav
      aria-label="Fil d'Ariane"
      className="flex items-center gap-1.5 text-sm min-w-0 overflow-hidden"
    >
      {items.map((item, i) => {
        const isLast = i === items.length - 1;
        // Le rang entre dans la clé : sur /admin, « Console » et « Tableau de
        // bord » mènent à la même adresse, le href seul ne les distingue pas.
        return (
          <span
            key={`${i}:${item.href}`}
            className="flex items-center gap-1.5 min-w-0"
          >
            {i > 0 && (
              <span
                aria-hidden="true"
                className="text-gray-300 dark:text-slate-600 shrink-0"
              >
                /
              </span>
            )}
            {isLast ? (
              <span className="font-semibold text-gray-900 dark:text-gray-100 truncate">
                {item.label}
              </span>
            ) : (
              <Link
                href={item.href}
                className="text-gray-500 hover:text-primary-500 dark:text-gray-400 dark:hover:text-accent-300 transition-colors truncate"
              >
                {item.label}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
