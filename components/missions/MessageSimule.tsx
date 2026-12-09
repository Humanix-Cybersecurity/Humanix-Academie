// SPDX-License-Identifier: AGPL-3.0-or-later
// Le message que la personne a sous les yeux dans une mission publique.
//
// TOUT EST INERTE, et c'est voulu : ni lien, ni adresse cliquable, ni piece
// jointe telechargeable. La piece jointe est une etiquette. Une simulation
// de fraude ne doit rien offrir a cliquer.
import type { MissionMessage } from "@/lib/missions/types";

export default function MessageSimule({
  message,
}: {
  message: MissionMessage;
}) {
  return (
    <figure className="rounded-2xl border-2 border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm overflow-hidden">
      <figcaption className="px-5 py-3 bg-gray-50 dark:bg-slate-800 border-b border-gray-200 dark:border-slate-700 text-sm">
        <p className="text-xs uppercase tracking-widest font-bold text-gray-500 dark:text-gray-400 mb-2">
          {message.canal}
        </p>
        <dl className="space-y-1">
          <div className="flex flex-wrap gap-x-2">
            <dt className="font-semibold text-gray-600 dark:text-gray-300">
              De :
            </dt>
            <dd className="text-gray-900 dark:text-gray-100 break-words min-w-0">
              {message.expediteur}
            </dd>
          </div>
          {message.objet && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="font-semibold text-gray-600 dark:text-gray-300">
                Objet :
              </dt>
              <dd className="text-gray-900 dark:text-gray-100 break-words min-w-0">
                {message.objet}
              </dd>
            </div>
          )}
        </dl>
      </figcaption>
      <blockquote className="px-5 py-4 space-y-3 text-gray-800 dark:text-gray-100 leading-relaxed">
        {message.corps.map((paragraphe) => (
          <p key={paragraphe}>{paragraphe}</p>
        ))}
      </blockquote>
      {message.pieceJointe && (
        <p className="px-5 pb-4 text-sm text-gray-600 dark:text-gray-300">
          <span aria-hidden="true">📎 </span>
          <span className="sr-only">Pièce jointe : </span>
          <span className="inline-block rounded-lg border border-gray-300 dark:border-slate-600 bg-gray-50 dark:bg-slate-800 px-3 py-1 font-mono text-xs break-all">
            {message.pieceJointe}
          </span>
        </p>
      )}
    </figure>
  );
}
