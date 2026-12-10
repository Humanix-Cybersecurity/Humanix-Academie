// SPDX-License-Identifier: AGPL-3.0-or-later
// Page resultat publique de l'audit flash.
// On affiche : score, verdict, top 3 risques, recommandation Humanix, NIS2,
// + bouton telechargement PDF + CTA contact.
//
// L'URL est devinable (cuid), donc le contenu est volontairement neutre :
// pas de données sensibles affichees au-dela de ce que le prospect a déjà saisi.

import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { db } from "@/lib/db";
import {
  buildAuditResult,
  AuditAnswers,
  CompanySize,
  Sector,
  SIZE_LABELS,
  SECTOR_LABELS,
} from "@/lib/audit-flash/scoring";
import { buildSignedPdfUrl } from "@/lib/audit-flash/signed-urls";
import { estInstanceDemo, lienDemo } from "@/lib/demo-mode/lien-demo";
import AuditResultView, {
  LienExpert,
} from "@/components/audit-flash/AuditResultView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Votre résultat d'audit cyber | Humanix Académie",
  description: "Découvrez votre score, vos risques et votre plan d'action.",
  robots: { index: false, follow: false },
};

export default async function AuditResultPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const submission = await db.auditFlashSubmission.findUnique({
    where: { id },
  });
  if (!submission) notFound();

  // On recalcule cote serveur pour rester source de verite
  const result = buildAuditResult(
    submission.answers as AuditAnswers,
    submission.size as CompanySize,
    submission.sector as Sector,
  );

  return (
    <AuditResultView
      result={result}
      demo={lienDemo(await estInstanceDemo())}
      contexte={
        <>
          Audit pour <strong>{submission.companyName}</strong> ·{" "}
          {SIZE_LABELS[submission.size as CompanySize]} ·{" "}
          {SECTOR_LABELS[submission.sector as Sector]}
        </>
      }
      actions={
        <>
          <a
            href={buildSignedPdfUrl(submission.id)}
            className="btn-primary inline-flex items-center justify-center gap-2"
            aria-label="Télécharger le rapport PDF"
          >
            📄 Télécharger mon rapport PDF
          </a>
          <LienExpert />
        </>
      }
    />
  );
}
