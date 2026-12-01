// SPDX-License-Identifier: AGPL-3.0-or-later
// SCIM v2 - /Users/{id} : GET / PUT / PATCH / DELETE
// RFC 7644 §3.4.1 (retrieve), §3.5.1 (replace), §3.5.2 (modify), §3.6 (delete)

import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api-auth";
import { auditLog, AuditActions } from "@/lib/audit";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { scimError } from "@/lib/scim/types";
import {
  prismaToScim,
  scimToPrismaCreate,
  applyScimPatch,
  ScimPatchError,
} from "@/lib/scim/mapper";
import { getAppBaseUrl } from "@/lib/subdomain-tenant";

export const dynamic = "force-dynamic";

const SCIM_HEADERS = { "Content-Type": "application/scim+json" };
const SCIM_WRITE_LIMIT = 100; // PUT/PATCH/DELETE : 100/min/tenant
const SCIM_RATE_WINDOW_MS = 60 * 1000;

// URL de base derivee de la config serveur, jamais du header Host client
// (evite l'injection de Host dans les meta SCIM). Cf. #739.
function baseUrlOf(): string {
  return getAppBaseUrl();
}

// Le tableau des operations d'un PATCH. Sa cle est "Operations" : c'est un
// identifiant du protocole (RFC 7644, section 3.5.2), pas un mot francais, il
// ne prend JAMAIS d'accent. Les noms d'attribut SCIM s'entendent sans casse
// (RFC 7643, section 2.1) : "operations" est accepte aussi.
function readOperations(body: unknown): unknown[] | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  for (const [key, value] of Object.entries(body)) {
    if (key.toLowerCase() === "operations") {
      return Array.isArray(value) && value.length > 0 ? value : null;
    }
  }
  return null;
}

// Une suspension ou une reactivation par l'annuaire (PUT ou PATCH) s'ecrit au
// journal d'audit, celui que la console montre (/admin/audit) : avec les memes
// actions que le bouton de la console, et la cle d'API en guise d'auteur.
function traceActivation(
  user: { id: string; tenantId: string; email: string; isActive: boolean },
  isActive: boolean | undefined,
  method: "PUT" | "PATCH",
  apiKeyId: string | undefined,
) {
  if (isActive === undefined || isActive === user.isActive) return;
  // auditLog ne leve jamais : un journal en panne ne bloque pas l'annuaire.
  void auditLog({
    action: isActive
      ? AuditActions.USER_ACTIVATED
      : AuditActions.USER_SUSPENDED,
    tenantId: user.tenantId,
    target: { type: "user", id: user.id, label: user.email },
    message: `Par l'annuaire (SCIM ${method})`,
    metadata: { source: "scim", method, apiKeyId: apiKeyId ?? null },
  });
}

async function loadScopedUser(req: Request, id: string, op: string) {
  const auth = await authenticateApiKey(req);
  if (!auth.ok) {
    return {
      response: NextResponse.json(
        scimError(401, auth.error ?? "unauthorized"),
        { status: auth.status ?? 401, headers: SCIM_HEADERS },
      ),
    };
  }

  // Rate limit opération-spécifique (read : 200/min, write : 100/min)
  const limit = op === "get" ? 200 : SCIM_WRITE_LIMIT;
  const rl = checkRateLimit(
    `scim:users-${op}:${auth.tenantId}`,
    limit,
    SCIM_RATE_WINDOW_MS,
  );
  if (!rl.ok) {
    return {
      response: NextResponse.json(
        scimError(429, `Rate limit ${limit}/min atteint.`, "tooMany"),
        {
          status: 429,
          headers: { ...SCIM_HEADERS, "Retry-After": String(rl.retryAfter) },
        },
      ),
    };
  }

  const user = await db.user.findFirst({
    where: { id, tenantId: auth.tenantId! },
  });
  if (!user) {
    return {
      response: NextResponse.json(scimError(404, `User ${id} not found`), {
        status: 404,
        headers: SCIM_HEADERS,
      }),
    };
  }
  return { auth, user };
}

// ----- GET -----
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const r = await loadScopedUser(req, id, "get");
  if ("response" in r && !r.user) return r.response;

  return NextResponse.json(prismaToScim(r.user!, baseUrlOf()), {
    headers: SCIM_HEADERS,
  });
}

// ----- PUT (replace) -----
export async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const r = await loadScopedUser(req, id, "put");
  if ("response" in r && !r.user) return r.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      scimError(400, "Invalid JSON body", "invalidSyntax"),
      { status: 400, headers: SCIM_HEADERS },
    );
  }

  const data = scimToPrismaCreate(body);
  if (!data) {
    return NextResponse.json(
      scimError(400, "Missing or invalid userName/email", "invalidValue"),
      { status: 400, headers: SCIM_HEADERS },
    );
  }

  const updated = await db.user.update({
    where: { id },
    data: {
      email: data.email,
      name: data.name,
      role: data.role as "LEARNER" | "MANAGER" | "ADMIN" | "SUPERADMIN",
      service: data.service,
      isActive: data.isActive,
    },
  });
  traceActivation(r.user!, data.isActive, "PUT", r.auth?.apiKeyId);

  return NextResponse.json(prismaToScim(updated, baseUrlOf()), {
    headers: SCIM_HEADERS,
  });
}

// ----- PATCH -----
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const r = await loadScopedUser(req, id, "patch");
  if ("response" in r && !r.user) return r.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      scimError(400, "Invalid JSON body", "invalidSyntax"),
      { status: 400, headers: SCIM_HEADERS },
    );
  }

  const operations = readOperations(body);
  if (!operations) {
    return NextResponse.json(
      scimError(400, "Missing Operations array", "invalidSyntax"),
      { status: 400, headers: SCIM_HEADERS },
    );
  }

  let update: ReturnType<typeof applyScimPatch>;
  try {
    update = applyScimPatch(r.user!, operations);
  } catch (e) {
    if (!(e instanceof ScimPatchError)) throw e;
    return NextResponse.json(scimError(400, e.message, e.scimType), {
      status: 400,
      headers: SCIM_HEADERS,
    });
  }

  if (Object.keys(update).length === 0) {
    // Aucun changement : on renvoie tel quel
    return NextResponse.json(prismaToScim(r.user!, baseUrlOf()), {
      headers: SCIM_HEADERS,
    });
  }

  const updated = await db.user.update({
    where: { id },
    data: update as Record<string, unknown>,
  });
  traceActivation(r.user!, update.isActive, "PATCH", r.auth?.apiKeyId);

  return NextResponse.json(prismaToScim(updated, baseUrlOf()), {
    headers: SCIM_HEADERS,
  });
}

// ----- DELETE -----
// SCIM DELETE = soft delete par defaut chez nous (active=false), pour ne pas
// perdre l'historique de progression. Un vrai delete reste possible en
// mettant ?hard=true (necessaire pour le RGPD droit a l'effacement).
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const r = await loadScopedUser(req, id, "delete");
  if ("response" in r && !r.user) return r.response;

  const url = new URL(req.url);
  const hard = url.searchParams.get("hard") === "true";

  if (hard) {
    await db.user.delete({ where: { id } });
  } else {
    await db.user.update({ where: { id }, data: { isActive: false } });
  }

  // Audit trail
  db.event
    .create({
      data: {
        tenantId: r.user!.tenantId,
        type: hard ? "user.scim_deleted" : "user.scim_deactivated",
        payload: { userId: id, source: "scim" },
      },
    })
    .catch(() => {});

  return new NextResponse(null, { status: 204, headers: SCIM_HEADERS });
}
