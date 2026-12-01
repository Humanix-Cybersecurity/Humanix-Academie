// SPDX-License-Identifier: AGPL-3.0-or-later
// Vérifie rapidement que toutes les evidences du folder Humanix Académie
// dans CISO Assistant ont bien un attachment PDF.
// Usage : docker exec humanix-app npx tsx scripts/check-ciso-attachments.ts
//
// Connexion par jeton d'acces personnel CISO Assistant (CISO_TOKEN), envoye
// dans « Authorization: Token <jeton> » : c'est le seul mode de connexion du
// connecteur. Le corps d'une reponse d'erreur n'est jamais affiche (il peut
// recopier le jeton) ; seul le code HTTP l'est.

type Evidence = { name?: string; attachment?: unknown; link?: string };

export async function main(): Promise<number> {
  const baseUrl = (process.env.CISO_BASE_URL ?? "http://backend:8000").replace(
    /\/+$/,
    "",
  );
  const token = (process.env.CISO_TOKEN ?? "").trim();
  const folderId =
    process.env.CISO_FOLDER_ID ?? "3a16f5af-8c88-49ca-8f7b-cb73ab169380";

  if (!token) {
    console.error(
      "CISO_TOKEN manquant : ce contrôle se connecte par un jeton d'accès " +
        "personnel CISO Assistant.",
    );
    return 1;
  }

  const r = await fetch(
    `${baseUrl}/api/evidences/?folder=${encodeURIComponent(folderId)}`,
    { headers: { Authorization: `Token ${token}` } },
  );
  if (r.status === 401 || r.status === 403) {
    console.error(
      `Jeton refusé, expiré ou révoqué (HTTP ${r.status}) : créez-en un ` +
        "nouveau dans CISO Assistant et placez-le dans CISO_TOKEN.",
    );
    return 1;
  }
  if (!r.ok) {
    console.error(`Réponse inattendue de l'instance : HTTP ${r.status}.`);
    return 1;
  }
  const data = (await r.json()) as { results?: Evidence[] } | Evidence[];
  const items: Evidence[] = Array.isArray(data) ? data : (data.results ?? []);
  let withAtt = 0;
  for (const e of items) {
    const hasAtt = !!e.attachment;
    if (hasAtt) withAtt += 1;
    console.log(
      `${(e.name ?? "(no name)").slice(0, 55).padEnd(55)} ` +
        `attachment=${hasAtt ? "✓ " + String(e.attachment).slice(-40) : "✗ AUCUN"} ` +
        `link=${(e.link ?? "").slice(0, 40)}`,
    );
  }
  console.log(
    `\nTotal : ${withAtt}/${items.length} evidences avec PDF attaché`,
  );
  return 0;
}

// Lance seulement quand le fichier est execute, pas quand un test l'importe.
if (process.argv[1] && process.argv[1].includes("check-ciso-attachments")) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    });
}
