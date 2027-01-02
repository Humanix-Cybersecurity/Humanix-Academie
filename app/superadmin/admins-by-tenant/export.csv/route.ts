// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Export CSV de l'inventaire des comptes a privileges.
//
// Une route ne passe pas par le gabarit ni par une page : elle appelle la
// garde de la console en première instruction, comme elles
// (lib/acces-console.ts).

import { NextResponse } from "next/server";
import { exigerSuperAdmin } from "@/lib/acces-console";
import { listPrivilegedAccounts, toCsv } from "@/lib/anssi/admins-inventory";

export const dynamic = "force-dynamic";

export async function GET() {
  await exigerSuperAdmin();

  const accounts = await listPrivilegedAccounts();
  const csv = toCsv(accounts);

  const now = new Date();
  const dateStr = now.toISOString().slice(0, 10); // YYYY-MM-DD
  const filename = `humanix-comptes-privilegies-${dateStr}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
