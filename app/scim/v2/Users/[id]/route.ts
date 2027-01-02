// SPDX-License-Identifier: AGPL-3.0-or-later
// SCIM v2 - /Users/{id} : GET / PUT / PATCH / DELETE
// RFC 7644 §3.4.1 (retrieve), §3.5.1 (replace), §3.5.2 (modify), §3.6 (delete)

import { NextResponse } from "next/server";
import { authenticateApiKey } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { isStorableText } from "@/lib/scim/storable";
import { scimError } from "@/lib/scim/types";
import { scimVisibleUsers } from "@/lib/scim/visibility";
import {
  prismaToScim,
  scimToPrismaReplace,
  applyScimPatch,
  ScimPatchError,
} from "@/lib/scim/mapper";
import {
  auditScimChange,
  auditScimRemoved,
  scimAddressChanges,
  scimAddressRefusal,
  scimTargetRefusal,
  scimWriteRefusal,
} from "@/lib/scim/access";
import { retirerMoyensDeConnexion } from "@/lib/moyens-de-connexion";
import { getAppBaseUrl } from "@/lib/subdomain-tenant";
import { supprimerCompte } from "@/lib/suppression-compte";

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

function userNotFound(id: string) {
  return NextResponse.json(scimError(404, `User ${id} not found`), {
    status: 404,
    headers: SCIM_HEADERS,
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

  // Ecrire demande une cle qui en a la portee. Le refus vient AVANT toute
  // lecture du compte : il ne dit pas si l'identifiant existe.
  if (op !== "get") {
    const refusal = scimWriteRefusal(auth);
    if (refusal) {
      return {
        response: NextResponse.json(refusal, {
          status: 403,
          headers: SCIM_HEADERS,
        }),
      };
    }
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
  // Un identifiant que la base ne sait pas ranger n'est celui d'aucun compte
  // (cf. lib/scim/storable.ts) : il est introuvable, sans y etre cherche.
  if (!isStorableText(id)) return { response: userNotFound(id) };

  // Un compte anonymise n'existe plus pour l'annuaire : il est introuvable,
  // comme un identifiant inconnu (cf. lib/scim/visibility.ts).
  const user = await db.user.findFirst({
    where: scimVisibleUsers(auth.tenantId!, { id }),
  });
  if (!user) return { response: userNotFound(id) };
  if (op !== "get") {
    const refusal = scimTargetRefusal(user);
    if (refusal) {
      return {
        response: NextResponse.json(refusal, {
          status: 403,
          headers: SCIM_HEADERS,
        }),
      };
    }
  }
  return { auth, user };
}

// Quand un PUT ou un PATCH change l'adresse, le compte passe a qui recoit
// le courrier a la nouvelle adresse (cf. lib/scim/access.ts). Deux temps :
// le refus, puis l'ecriture.
//
// Le changement garde le type que rend lib/scim/mapper.ts : les colonnes
// a ecrire s'y lisent par leur nom, jusqu'a l'ecriture en base.
type ScimChange = ReturnType<typeof applyScimPatch>;

/** Refus (403) du changement d'adresse d'un compte qui detient un acces a un autre espace. */
async function addressChangeRefusal(
  user: { id: string; email: string },
  change: ScimChange,
) {
  if (!scimAddressChanges(user, change)) return null;
  const refusal = scimAddressRefusal(
    await db.tenantMembership.count({ where: { userId: user.id } }),
  );
  return refusal
    ? NextResponse.json(refusal, { status: 403, headers: SCIM_HEADERS })
    : null;
}

/**
 * Ecrit le changement. Si l'adresse change, elle n'est plus reputee verifiee
 * et le compte perd ses moyens de connexion, dans la meme ecriture.
 */
async function writeScimChange(
  user: { id: string; email: string },
  change: ScimChange,
) {
  if (!scimAddressChanges(user, change)) {
    return db.user.update({
      where: { id: user.id },
      data: change as Record<string, unknown>,
    });
  }
  return db.$transaction(async (tx) => {
    const written = await tx.user.update({
      where: { id: user.id },
      data: { ...change, emailVerified: null } as Record<string, unknown>,
    });
    await retirerMoyensDeConnexion(tx, user.id);
    return written;
  });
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

  const data = scimToPrismaReplace(body);
  if (!data) {
    return NextResponse.json(
      scimError(400, "Missing or invalid userName/email", "invalidValue"),
      { status: 400, headers: SCIM_HEADERS },
    );
  }

  const refused = await addressChangeRefusal(r.user!, data);
  if (refused) return refused;

  // Seul ce qui est envoye est remplace (cf. scimToPrismaReplace).
  const updated = await writeScimChange(r.user!, data);
  auditScimChange(r.user!, data, "PUT", r.auth?.apiKeyId);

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

  const refused = await addressChangeRefusal(r.user!, update);
  if (refused) return refused;

  const updated = await writeScimChange(r.user!, update);
  auditScimChange(r.user!, update, "PATCH", r.auth?.apiKeyId);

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
    await supprimerCompte(id);
  } else {
    await db.user.update({ where: { id }, data: { isActive: false } });
  }

  // Journal d'audit de la console, puis l'evenement historique.
  auditScimRemoved(r.user!, hard, r.auth?.apiKeyId);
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
