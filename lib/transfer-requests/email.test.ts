// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le courriel de demande de rattachement dit à la personne ce qu'elle
// accepte : l'espace rejoint, le rôle qu'elle y aura, et ce qu'elle quitte.

import { describe, expect, it } from "vitest";
import {
  renderTransferRequestHTML,
  renderTransferRequestText,
  type TransferRequestEmailContext,
} from "./email";

const contexte: TransferRequestEmailContext = {
  requestedByUserName: "Camille Martin",
  requestedByTenantName: "Société",
  roleLabel: "Manager",
  personalMessage: null,
  acceptUrl: "https://humanix.example/transferer/jeton?action=accept",
  rejectUrl: "https://humanix.example/transferer/jeton?action=reject",
  expiresAt: new Date("2027-01-15T12:00:00Z"),
};

describe("courriel de demande de rattachement", () => {
  it.each([
    ["HTML", renderTransferRequestHTML],
    ["texte", renderTransferRequestText],
  ])(
    "version %s : nomme le rôle et dit ce qui n'est pas conservé",
    (_nom, rendre) => {
      const corps = rendre(contexte);

      expect(corps).toContain("Manager");
      expect(corps).toContain("Vous quittez votre espace actuel");
      expect(corps).toContain("ne sont pas conservés");
      expect(corps).toContain("un refus ne change rien à votre compte actuel");
    },
  );

  it("échappe le libellé du rôle dans la version HTML", () => {
    const corps = renderTransferRequestHTML({
      ...contexte,
      roleLabel: "<b>Admin</b>",
    });

    expect(corps).toContain("&lt;b&gt;Admin&lt;/b&gt;");
    expect(corps).not.toContain("<b>Admin</b>");
  });
});
