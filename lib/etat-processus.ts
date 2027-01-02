// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Un état unique par processus.
//
// Next compile le code du serveur en plusieurs ensembles séparés : les
// routes, les pages et leurs actions, l'instrumentation. Chaque ensemble
// reçoit sa propre copie de chaque module qu'il importe. Une variable
// déclarée au niveau d'un module existe donc en plusieurs exemplaires dans le
// même processus, en production comme en développement.
//
// C'est sans conséquence pour un cache qui se reconstruit. Ce ne l'est pas
// pour ce qui doit être unique : un client de base (une réserve de connexions
// par copie), un compteur (un compte par copie), un drapeau « en cours » (un
// passage par copie), un réglage posé au démarrage (vu de sa seule copie).
//
// `globalThis` est commun à tous ces ensembles, et `Symbol.for` rend le même
// symbole à chaque copie de ce fichier.
//
// En développement, l'état survit aussi au rechargement à chaud : après en
// avoir changé la forme, il faut redémarrer le serveur.

/**
 * Rend l'état rangé sous `nom`, le même pour tout le processus. Le premier
 * appel le fabrique avec `creer` ; ensuite, toute copie du module appelant
 * reçoit ce même objet.
 *
 * `nom` est une clé : court, stable, propre à l'état qu'il désigne.
 * L'état doit être un objet que l'on modifie en place (Map, Set, objet,
 * client) : une valeur que l'on réaffecterait ne serait pas partagée.
 */
export function etatDuProcessus<T extends object>(
  nom: string,
  creer: () => T,
): T {
  const cle = Symbol.for(`humanix.${nom}`);
  const partage = globalThis as unknown as Record<symbol, T | undefined>;
  return (partage[cle] ??= creer());
}
