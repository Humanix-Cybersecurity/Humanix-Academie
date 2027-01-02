// SPDX-License-Identifier: AGPL-3.0-or-later
// Auth.js v5 + Prisma adapter
// Modes supportés :
//  - Production : magic link via Scaleway TEM (souverain FR) + login mot de passe
//  - Demo (DEMO_MODE=true) : Credentials provider sans mot de passe (1-clic)
//  - SSO Google : si AUTH_GOOGLE_ID + AUTH_GOOGLE_SECRET configurés
//  - SSO Microsoft : si AUTH_MICROSOFT_ENTRA_ID_ID + ID_SECRET + ID_ISSUER
//  - Login mot de passe + 2FA TOTP : actif dès qu'un user a defini un mdp
//
// Le user qui se connecte via SSO doit deja exister en BDD (matche par email).
// Cela evite la creation sauvage de comptes - l'admin doit avoir invite l'user
// au prealable. Si on veut auto-create plus tard, c'est dans le callback signIn.
import NextAuth from "next-auth";
import type { Session } from "next-auth";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { PrismaAdapter } from "@auth/prisma-adapter";
import EmailProvider from "next-auth/providers/nodemailer";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Apple from "next-auth/providers/apple";
import type { Provider } from "next-auth/providers";
import { db } from "@/lib/db";
import { verifyPassword } from "@/lib/password";
import { fireAndForgetAutoAssign } from "@/lib/onboarding/auto-assign";
import { verifyTotpCode } from "@/lib/totp";
import { consumeBackupCode } from "@/lib/password";
import { sessionSuitLeCompte } from "@/lib/session-compte";
import {
  auditLog,
  AuditActions,
  AuditOutcomes,
  readIpFromHeaders,
} from "@/lib/audit";
import {
  checkMagicLinkRateLimit,
  checkPasswordRateLimit,
} from "@/lib/auth-rate-limit";
import { ErreurConnexion } from "@/lib/auth-erreur-connexion";
import { sendEmail, isEmailConfigured } from "@/lib/email";
import { versPageDeConfirmation } from "@/lib/magic-link/confirmation";
import {
  COMMUNITY_TENANT_SLUG,
  getCommunityTenant,
} from "@/lib/tenant-community";
import { readInscriptionIntent } from "@/lib/inscription-intent";
import { isDevMode } from "@/lib/dev-mode";
import {
  needsMfaStepUp,
  renvoiVersLeSecondFacteur,
  MFA_FRESH_COOKIE,
} from "@/lib/mfa/step-up";
import { effacerPreuvesDeSession } from "@/lib/mfa/cookie";
import { garderSession } from "@/lib/mfa/session-gardee";
import { jetonDeSession } from "@/lib/session-jeton";

const isDemoMode = process.env.DEMO_MODE === "true";

/**
 * Chemin vers la page de connexion adaptee a l'environnement.
 * - DEMO_MODE=true  -> "/demo"     (selecteur de comptes fictifs)
 * - DEMO_MODE=false -> "/connexion" (formulaire email/password reel)
 *
 * A utiliser dans les server components qui font `redirect(...)` quand
 * la session est absente. NE JAMAIS hardcoder "/demo" : en prod
 * commerciale (DEMO_MODE off), /demo renvoie 404 (cf. app/demo/layout.tsx).
 */
export function getSignInPath(): string {
  return isDemoMode ? "/demo" : "/connexion";
}

// Lockout : 5 echecs en 15 min => verrouille 15 min
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

const providers: Provider[] = [];

// SSO Google - actif si la config est presente
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      // On ne demande que profile + email
      authorization: {
        params: { scope: "openid email profile", prompt: "select_account" },
      },
    }),
  );
}

// SSO Microsoft / Entra ID - actif si la config est presente
if (
  process.env.AUTH_MICROSOFT_ENTRA_ID_ID &&
  process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET
) {
  providers.push(
    MicrosoftEntraID({
      clientId: process.env.AUTH_MICROSOFT_ENTRA_ID_ID,
      clientSecret: process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET,
      // "common" = multi-tenant, "organizations" = comptes pro uniquement.
      // Pour PME on prefere "organizations" pour eviter les comptes perso.
      issuer:
        process.env.AUTH_MICROSOFT_ENTRA_ID_ISSUER ??
        "https://login.microsoftonline.com/organizations/v2.0",
    }),
  );
}

// SSO Apple - actif si la config est presente.
// Apple "Sign in with Apple" : la `clientSecret` est un JWT signé ES256 que
// l'admin doit régénérer périodiquement (validité max 6 mois cf. Apple Dev
// Portal). Soit on injecte un JWT pré-généré via AUTH_APPLE_SECRET, soit
// on le calcule au runtime à partir de la clé .p8 - pour l'instant on
// reste sur un JWT statique (cohérent avec Google/Microsoft).
if (process.env.AUTH_APPLE_ID && process.env.AUTH_APPLE_SECRET) {
  providers.push(
    Apple({
      clientId: process.env.AUTH_APPLE_ID,
      clientSecret: process.env.AUTH_APPLE_SECRET,
    }),
  );
}

// Demo provider : connecte sans mot de passe pour les démos live
if (isDemoMode) {
  providers.push(
    Credentials({
      id: "demo",
      name: "Démo",
      credentials: { email: { label: "Email", type: "email" } },
      async authorize(credentials: any) {
        const email = credentials?.email as string | undefined;
        if (!email) return null;
        const user = await db.user.findUnique({ where: { email } });
        if (!user) return null;
        // Refuse les comptes suspendus
        if (!user.isActive) return null;
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}

// Dev-bypass provider : utilise par les flows inscription / souscription
// quand DEV_MODE=true (jamais en prod, cf. lib/dev-mode.ts). Permet de
// simuler le clic sur le magic link sans envoyer d'email, et de finaliser
// la souscription Mollie sans configurer de compte provider.
//
// SECURITE : la verification NODE_ENV != "production" est dans isDevMode().
// Ici on rajoute un garde-fou de creation : un user ne peut etre cree par
// ce provider que si le cookie d'intention d'inscription est valide
// (community-learner). Sinon on refuse, exactement comme le PrismaAdapter
// override pour les autres providers.
if (isDevMode()) {
  providers.push(
    Credentials({
      id: "dev-bypass",
      name: "Dev bypass",
      credentials: { email: { label: "Email", type: "email" } },
      async authorize(credentials: any) {
        const email = String(credentials?.email ?? "")
          .toLowerCase()
          .trim();
        if (!email || !email.includes("@")) return null;

        let user = await db.user.findUnique({ where: { email } });

        if (!user) {
          // User inconnu : on ne cree que dans le contexte d'une inscription
          // explicite (cookie d'intention pose par /inscription). Pour une
          // souscription Mollie en DEV_MODE, le tenant + admin sont crees
          // par /api/payments/checkout/start AVANT signIn -> user existe deja.
          const intent = await readInscriptionIntent();
          if (intent !== "community-learner") {
            console.warn(
              "[dev-bypass] user inconnu sans cookie d'inscription → refus",
            );
            return null;
          }
          const community = await getCommunityTenant();
          if (!community) {
            console.error(
              `[dev-bypass] Tenant '${COMMUNITY_TENANT_SLUG}' absent. Run npm run db:seed.`,
            );
            return null;
          }
          user = await db.user.create({
            data: {
              email,
              tenantId: community.id,
              role: "LEARNER",
              isActive: true,
              emailVerified: new Date(),
            },
          });
          console.warn(
            `[dev-bypass] user LEARNER cree pour ${email} (tenant Communaute)`,
          );
        } else if (!user.isActive) {
          return null;
        }

        return {
          id: user.id,
          email: user.email,
          name: user.name,
        };
      },
    }),
  );
}

// =====================================================
// CREDENTIALS PROVIDER : login mot de passe + 2FA TOTP
// =====================================================
// Toujours actif (hors demo mode). N'authentifie que les users qui ont
// effectivement defini un passwordHash. Ce provider est universellement
// disponible : les autres voies (magic link, SSO) restent en parallele.
//
// Champ "mfaCode" (optionnel) pour la 2FA :
//  - Si mfaEnabled=false → ignore
//  - Si mfaEnabled=true → exige soit un code TOTP, soit un code de secours
//
// Lockout : on incremente failedLoginAttempts a chaque echec, on verrouille
// 15 minutes apres MAX_FAILED_ATTEMPTS echecs consecutifs.
if (!isDemoMode) {
  providers.push(
    Credentials({
      id: "password",
      name: "Email + mot de passe",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Mot de passe", type: "password" },
        mfaCode: { label: "Code 2FA", type: "text" },
      },
      async authorize(credentials: any, request: any) {
        const email = String(credentials?.email ?? "")
          .toLowerCase()
          .trim();
        const password = String(credentials?.password ?? "");
        const mfaCode = String(credentials?.mfaCode ?? "").trim();
        if (!email || !password) return null;

        // Frein anti password-spraying (#737) : par IP + par email, AVANT
        // tout travail (lookup BDD + scrypt). Le lockout par-compte ne voit
        // pas un spray distribué sur plusieurs comptes depuis une même IP.
        const ip = readIpFromHeaders(request?.headers ?? new Headers());
        if (!checkPasswordRateLimit(ip, email)) {
          throw new ErreurConnexion("RateLimited");
        }

        const user = await db.user.findUnique({ where: { email } });
        if (!user) return null;
        if (!user.isActive) return null;
        if (!user.passwordHash) return null;

        // Lockout
        const now = new Date();
        if (user.lockedUntil && user.lockedUntil > now) {
          throw new ErreurConnexion("AccountLocked");
        }

        const passwordOk = verifyPassword(password, user.passwordHash);
        if (!passwordOk) {
          await registerFailedLogin(user.id, user.failedLoginAttempts);
          return null;
        }

        // Mot de passe OK. Maintenant la 2FA si activee.
        if (user.mfaEnabled && user.mfaSecret) {
          if (!mfaCode) {
            // Premier passage : on signale a l'ecran qu'il faut un code.
            // Une erreur ordinaire arriverait au navigateur sous le nom
            // « Configuration » : seule ErreurConnexion porte son code
            // jusqu'a lui (cf. lib/auth-erreur-connexion.ts).
            throw new ErreurConnexion("MfaRequired");
          }
          const totpOk = verifyTotpCode(user.mfaSecret, mfaCode);
          if (!totpOk) {
            // Tentative code de secours (10 chars formattes XXXXX-XXXXX)
            const isBackupShape = /^[0-9A-Z]{5}-?[0-9A-Z]{5}$/i.test(mfaCode);
            if (isBackupShape && user.mfaBackupCodesHash) {
              const consumed = consumeBackupCode(
                mfaCode,
                user.mfaBackupCodesHash,
              );
              if (!consumed) {
                await registerFailedLogin(user.id, user.failedLoginAttempts);
                throw new ErreurConnexion("MfaInvalid");
              }
              await db.user.update({
                where: { id: user.id },
                data: { mfaBackupCodesHash: consumed.newHashedJson },
              });
            } else {
              await registerFailedLogin(user.id, user.failedLoginAttempts);
              throw new ErreurConnexion("MfaInvalid");
            }
          }
        }

        // Succes : reset compteur + lastLogin
        await db.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: new Date(),
          },
        });
        await auditLog({
          action: AuditActions.USER_LOGIN_SUCCESS,
          outcome: AuditOutcomes.SUCCESS,
          actor: {
            userId: user.id,
            email: user.email,
            role: user.role,
          },
          tenantId: user.tenantId,
          target: { type: "user", id: user.id, label: user.email },
          message: `Connexion par mot de passe${user.mfaEnabled ? " + 2FA" : ""}`,
        });
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}

// =====================================================
// WEBAUTHN PROVIDER
// =====================================================
// Pour finaliser une session NextAuth apres une auth FIDO2 reussie
// (cf. /api/webauthn/login/verify qui a deja valide la cle et pose
// le cookie wac_fresh).
//
// Le client appelle signIn("webauthn", { email }) APRES avoir confirme
// la cle, en passant l'email + le freshToken signe (recu du verify).
// On revalide ici cote server le freshToken pour eviter qu'un attaquant
// court-circuite cette etape.
import { verifyFreshAuth } from "@/lib/webauthn";

if (!isDemoMode) {
  providers.push(
    Credentials({
      id: "webauthn",
      name: "Clé de sécurité",
      credentials: {
        email: { label: "Email", type: "email" },
        // Le token "fresh-auth" recu via cookie HTTPOnly est lu cote
        // server dans le callback signIn. On expose l'email + un marker
        // pour que ce provider fonctionne avec signIn().
        marker: { label: "Marker", type: "text" },
      },
      async authorize(credentials: any, request: any) {
        const email = String(credentials?.email ?? "")
          .toLowerCase()
          .trim();
        if (!email) return null;
        const user = await db.user.findUnique({ where: { email } });
        if (!user || !user.isActive) return null;

        // On lit le cookie fresh-auth a la main car ce provider est appele
        // depuis le serveur (request.headers.cookie).
        const cookieHeader =
          (request?.headers?.get?.("cookie") as string | null) ?? "";
        const match = cookieHeader.match(/wac_fresh=([^;]+)/);
        const freshToken = match ? decodeURIComponent(match[1]) : "";
        if (!freshToken || !verifyFreshAuth(freshToken, user.id)) {
          return null;
        }

        await db.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: null,
            lastLoginAt: new Date(),
          },
        });
        await auditLog({
          action: AuditActions.USER_WEBAUTHN_LOGIN,
          outcome: AuditOutcomes.SUCCESS,
          actor: { userId: user.id, email: user.email, role: user.role },
          tenantId: user.tenantId,
          target: { type: "user", id: user.id, label: user.email },
          message: "Connexion par cle FIDO2",
        });
        return { id: user.id, email: user.email, name: user.name };
      },
    }),
  );
}

async function registerFailedLogin(userId: string, current: number) {
  const next = current + 1;
  const data: { failedLoginAttempts: number; lockedUntil?: Date } = {
    failedLoginAttempts: next,
  };
  const willLock = next >= MAX_FAILED_ATTEMPTS;
  if (willLock) {
    data.lockedUntil = new Date(Date.now() + LOCKOUT_MS);
  }
  const updated = await db.user.update({
    where: { id: userId },
    data,
    select: { email: true, tenantId: true },
  });
  await auditLog({
    action: AuditActions.USER_LOGIN_FAILED,
    outcome: AuditOutcomes.FAILURE,
    actor: { userId, email: updated.email },
    tenantId: updated.tenantId,
    target: { type: "user", id: userId, label: updated.email },
    message: `Tentative ${next}/${MAX_FAILED_ATTEMPTS}${willLock ? " - compte verrouillé" : ""}`,
  });
  if (willLock) {
    await auditLog({
      action: AuditActions.USER_LOCKED,
      outcome: AuditOutcomes.SUCCESS,
      actor: { userId, email: updated.email },
      tenantId: updated.tenantId,
      target: { type: "user", id: userId, label: updated.email },
      message: `Verrouillage automatique après ${MAX_FAILED_ATTEMPTS} échecs`,
    });
  }
}

// Magic link en prod (envoi via Scaleway TEM, cf. lib/email/)
// On utilise le provider Email "nodemailer" de NextAuth comme harness pour
// les VerificationToken, mais on bypass le SMTP via sendVerificationRequest
// custom qui appelle notre facade lib/email.
if (isEmailConfigured()) {
  providers.push(
    EmailProvider({
      from: process.env.EMAIL_FROM!,
      // server est requis par le typing mais jamais utilise puisqu'on
      // overrides sendVerificationRequest. On passe un objet vide.
      server: { host: "smtp.invalid", port: 25, auth: { user: "", pass: "" } },
      sendVerificationRequest: async (params) => {
        const { identifier, url, request } = params;

        // Frein anti email-bombing (#737) : ce hook déclenche un VRAI envoi
        // via Scaleway TEM vers une adresse arbitraire non authentifiée.
        // Par IP + par email, AVANT le lookup BDD et l'envoi.
        const ip = readIpFromHeaders(request?.headers ?? new Headers());
        if (!checkMagicLinkRateLimit(ip, identifier)) {
          throw new Error("RateLimited");
        }
        // Verifier que l'utilisateur n'est pas suspendu avant l'envoi.
        // On recupere AUSSI le slug du tenant home pour reecrire le
        // callbackUrl du lien (cf. ci-dessous).
        const u = await db.user.findUnique({
          where: { email: identifier },
          select: {
            isActive: true,
            tenantId: true,
            tenant: { select: { slug: true } },
          },
        });
        if (u && !u.isActive) {
          throw new Error("Compte suspendu : contactez votre administrateur.");
        }

        // ====================================================================
        // REECRITURE DU MAGIC LINK : pointer le callbackUrl sur le sous-domaine
        // du tenant home du user.
        //
        // CONTEXTE (bug Florian 2026-05-23) : NextAuth construit l'URL du
        // magic link comme suit :
        //   ${AUTH_URL}/api/auth/callback/nodemailer?token=...&callbackUrl=${callbackUrl}
        //
        // Le `callbackUrl` est le path/URL passé par le caller (signIn ou
        // server action). Cote client UI on a fixé pour passer l'URL absolue
        // avec window.location.origin. Mais cote server (inscription Server
        // Action, webhook Mollie) on n'a pas le host browser, et les
        // callbackUrl relatifs sont resolus via AUTH_URL = root.
        //
        // Resultat AVANT ce fix : magic links pointent vers
        // https://humanix-academie.fr/post-login (root), pas vers le
        // sous-domaine du tenant. L'user atterrit sur root et reste perdu.
        //
        // CE FIX : on reecrit le callbackUrl en construisant l'URL absolue
        // vers le sous-domaine du tenant HOME du user (lookup BDD). Comme
        // ca, quel que soit le flow declencheur, le lien envoie l'user sur
        // SON tenant.
        //
        // Le callback NextAuth lui-meme reste sur root (rate inevitable :
        // NextAuth utilise AUTH_URL pour construire son endpoint). Mais ce
        // n'est pas un probleme : le browser hit root, NextAuth valide le
        // token, pose le cookie domain-shared (.humanix-academie.fr cf. #600),
        // puis redirige vers le callbackUrl reecrit = sous-domaine tenant.
        // L'user atterrit sur son sous-domaine avec session active.
        // ====================================================================
        let finalUrl = url;
        if (u?.tenant?.slug) {
          try {
            const urlObj = new URL(url);
            const authUrl =
              process.env.AUTH_URL ?? process.env.NEXT_PUBLIC_APP_URL;
            if (authUrl) {
              const rootDomain = new URL(authUrl).hostname.replace(
                /^www\./,
                "",
              );
              // Ne pas reecrire en dev (localhost / IP) - pas de routage par
              // sous-domaine possible.
              const isDevHost =
                rootDomain === "localhost" ||
                /^\d+\.\d+\.\d+\.\d+$/.test(rootDomain);
              if (!isDevHost) {
                const newCallback = `https://${u.tenant.slug}.${rootDomain}/post-login`;
                urlObj.searchParams.set("callbackUrl", newCallback);
                finalUrl = urlObj.toString();
              }
            }
          } catch {
            // En cas d'erreur de parsing, on garde l'URL originale (degrade
            // gracieusement plutot que d'echouer l'envoi).
          }
        }

        // Le mail pointe sur la page de confirmation, pas sur le callback :
        // le jeton est à usage unique et les messageries d'entreprise
        // (Microsoft 365, Safe Links) ouvrent les liens avant l'utilisateur,
        // ce qui le consommait. Le bouton de la page envoie le jeton au
        // callback en POST. Cf. lib/magic-link/confirmation.ts.
        finalUrl = versPageDeConfirmation(finalUrl);

        const result = await sendEmail({
          to: identifier,
          subject: "🦊 Hex t'invite à entrer dans Humanix Académie",
          html: magicLinkEmailHTML(finalUrl),
          // Le magic link est transactionnel (l'utilisateur l'a explicitement
          // demande en se loguant ou en s'inscrivant). On injecte un header
          // List-Unsubscribe avec un mailto: pour satisfaire les checks
          // mail-tester / Gmail Postmaster sans casser la fonction (pas de
          // one-click, l'user ne peut pas se "desinscrire" d'un mail
          // d'authentification, sinon il ne pourrait plus se connecter).
          unsubscribe: { kind: "transactional" },
        });
        if (!result.ok) {
          throw new Error(`magic_link_send_failed:${result.reason}`);
        }
      },
    }) as Provider,
  );
}

// PrismaAdapter override : injecte tenantId + role lors de l'auto-création
// d'un user (SSO ou magic link inconnu).
//
// SECURITE :
//   - Refuse l'auto-création si AUCUN cookie d'intention valide n'est posé.
//     Ça maintient la sécurité existante : un employé ACME qui clique « Sign
//     in with Google » sur /connexion sans avoir été invité reste rejeté.
//   - Si cookie d'intention valide (posé par /inscription), l'user est
//     créé sur le tenant Communauté avec role LEARNER (le seul niveau d'accès
//     autorisé pour un signup non-payant).
const baseAdapter = PrismaAdapter(db);
const adapter: typeof baseAdapter = {
  ...baseAdapter,
  async createUser(data) {
    const intent = await readInscriptionIntent();
    if (intent !== "community-learner") {
      throw new Error(
        "Création de compte non autorisée sans flow d'inscription valide.",
      );
    }
    const community = await getCommunityTenant();
    if (!community) {
      throw new Error(
        `Tenant '${COMMUNITY_TENANT_SLUG}' absent. Exécute 'npm run db:seed'.`,
      );
    }
    const created = await db.user.create({
      data: {
        email: data.email,
        name: data.name ?? null,
        emailVerified: data.emailVerified ?? null,
        tenantId: community.id,
        role: "LEARNER",
        isActive: true,
      },
    });
    // Auto-assignation parcours obligatoire (fire-and-forget : on ne
    // bloque pas le signup public si l'auto-assign rate)
    void fireAndForgetAutoAssign(created.id, community.id);
    // Cast vers le type attendu par next-auth (notre User a des champs en plus
    // que le type AdapterUser, et tenantId / role / isActive ne sont pas dans
    // sa surface publique).
    return created as unknown as Awaited<
      ReturnType<NonNullable<typeof baseAdapter.createUser>>
    >;
  },
};

// Session strategy : "jwt" partout.
//
// HISTOIRE : on visait initialement "database" en prod (revocation immediate
// via DELETE FROM Session WHERE id=...). MAIS le provider password
// (Credentials) en prod est incompatible avec les sessions DB d'Auth.js v5 :
// l'authorize callback retourne un user mais ne cree pas la row Session que
// l'adapter attend. Resultat : login OK -> cookie JWE pose -> `auth()` cherche
// une row Session -> rien -> session = null -> redirect /connexion.
//
// Symptome utilisateur : "le formulaire de login ne fait rien, je reviens
// a /connexion sans message d'erreur".
//
// JWT partout est la solution propre tant qu'on a Credentials actif.
//
// TRADE-OFF : la revocation d'une seule session devient impossible avec
// JWT (le token est self-contained, valide jusqu'a expiration meme si l'user
// est deactive). Pour invalider une session compromise, deux options :
//   - rotation AUTH_SECRET : invalide TOUTES les sessions de l'instance
//   - reduire la duree de vie des JWT (cf. session.maxAge ci-dessous, defaut 30j)
// Le rappel jwt relit le compte a chaque requete : la session d'un compte
// suspendu ou supprime se ferme d'elle-meme (cf. lib/session-jeton.ts).
const useJwtSessions = true;

/**
 * Retourne le `domain` a utiliser pour les cookies de session NextAuth,
 * pour qu'ils soient partages entre TOUS les sous-domaines de tenant.
 *
 * Exemple : prod sur "humanix-academie.fr" -> domain = ".humanix-academie.fr"
 * Le leading dot dit au browser "ce cookie est valide pour le domaine ET
 * tous ses sous-domaines" (specs RFC 6265 §5.1.3).
 *
 * En dev (localhost ou IP), on retourne undefined : le browser n'accepte
 * pas de cookie avec un domain explicite sur localhost, donc on laisse
 * NextAuth utiliser ses defaults (cookie host-only).
 *
 * BUG SIGNALE PAR FLORIAN 2026-05-23 :
 * "impossible de se connecter depuis un autre tenant, je ne recois pas
 * le lien magique et si j'utilise login mdp il me dis erreur"
 *
 * CAUSE : sans cette config, le cookie de session pose sur
 * humanix-academie.fr n'etait pas envoye sur acme.humanix-academie.fr
 * et reciproquement. Login OK techniquement mais session perdue
 * immediatement apres redirect cross-subdomain. Sur un meme browser, on
 * pouvait etre simultanement "anonyme sur acme" et "connecte sur root".
 *
 * Ce fix etait pre-requis du sprint multi-tenant membership (#592).
 */
function getCookieDomain(): string | undefined {
  const url = process.env.NEXT_PUBLIC_APP_URL;
  if (!url) return undefined;
  try {
    const hostname = new URL(url).hostname;
    // localhost / IPv4 / IPv6 : les browsers n'acceptent pas un domain
    // explicite -> laisser undefined pour fallback host-only.
    if (
      hostname === "localhost" ||
      /^\d+\.\d+\.\d+\.\d+$/.test(hostname) ||
      hostname.includes(":")
    ) {
      return undefined;
    }
    // Production : leading dot = valide pour le domain ET ses sous-domaines.
    // On retire un eventuel "www." en prefixe pour eviter d'isoler les
    // sous-domaines au www-only.
    return `.${hostname.replace(/^www\./, "")}`;
  } catch {
    return undefined;
  }
}

const cookieDomain = getCookieDomain();
// SECURITE : le flag `secure` ne doit PAS dependre uniquement de la presence
// d'un cookieDomain. Si NEXT_PUBLIC_APP_URL est absent/malforme en prod,
// cookieDomain devient undefined et les cookies de session partiraient sans
// `Secure` (interceptables en clair). On force donc Secure des qu'on est en
// production, quel que soit l'etat du domaine. En dev (localhost) on garde
// le comportement host-only non-secure attendu.
const secureCookies = !!cookieDomain || process.env.NODE_ENV === "production";
// `__Host-` prefix interdit le `domain` (specs RFC 6265bis). Si on partage
// le cookie cross-subdomain (domain defini), on doit utiliser `__Secure-`
// a la place. Si pas de domain (dev), on peut garder `__Host-` qui est
// plus restrictif (et donc plus sur en dev pour eviter les conflits).
//
// IMPORTANT 2026-05-23 (bug Florian) : les noms doivent etre `authjs.*`
// (Auth.js v5 standard), PAS `next-auth.*` (legacy NextAuth v4). Sinon
// le proxy.ts qui cherche `__Secure-authjs.session-token` ne trouve pas
// le cookie et redirige toute requete /admin vers /connexion alors que
// l'user est connecte (-> boucle de login infernale).
/**
 * SUFFIXE D'INSTANCE POUR LES NOMS DE COOKIES.
 *
 * LE BUG QUE CA CORRIGE : deux instances qui partagent un domaine parent
 * se volent mutuellement leurs cookies. La prod tourne sur
 * humanix-academie.fr, la demo sur demo.humanix-academie.fr. Le cookie de
 * session de la prod porte `Domain=.humanix-academie.fr` (necessaire pour
 * partager la session entre les sous-domaines de tenant), donc le
 * navigateur l'envoie AUSSI a la demo (RFC 6265 §5.1.3).
 *
 * Les deux cookies portent le meme nom mais sont chiffres avec des
 * AUTH_SECRET differents : la demo recoit celui de la prod, echoue a le
 * dechiffrer ("no matching decryption secret"), en conclut qu'il n'y a
 * pas de session, et renvoie au login -- en boucle, meme apres une
 * connexion reussie.
 *
 * Un suffixe distinct par instance supprime la collision. VIDE PAR
 * DEFAUT : la prod et les self-hosters gardent le nom standard, donc
 * aucune session n'est invalidee au deploiement de ce correctif. Seule
 * l'instance qui pose AUTH_COOKIE_SUFFIX change de nom.
 *
 * A poser sur la demo : AUTH_COOKIE_SUFFIX=demo
 *
 * proxy.ts doit connaitre le meme suffixe (il cherche le cookie pour
 * decider des redirections) : cf. SESSION_COOKIE_NAMES la-bas.
 */
export const authCookieSuffix = process.env.AUTH_COOKIE_SUFFIX
  ? `.${process.env.AUTH_COOKIE_SUFFIX.replace(/[^a-zA-Z0-9_-]/g, "")}`
  : "";

const csrfTokenName = cookieDomain
  ? `__Secure-authjs.csrf-token${authCookieSuffix}`
  : `__Host-authjs.csrf-token${authCookieSuffix}`;

const nextAuth = NextAuth({
  adapter,
  session: {
    strategy: useJwtSessions ? "jwt" : "database",
    // Duree de vie de session bornee. En strategie JWT la revocation unitaire
    // est impossible (token self-contained) -> la duree de vie est le seul
    // levier contre un token vole. 12h + rafraichissement horaire : au pire
    // 12h d'exploitation, et le callback jwt re-verifie deja `isActive` en DB
    // a chaque requete (cout du raccourcissement = nul).
    maxAge: 12 * 60 * 60, // 12 heures (defaut Auth.js = 30 jours)
    updateAge: 60 * 60, // re-signe le token au plus 1x/heure d'activite
  },
  trustHost: true,
  events: {
    // Se deconnecter efface aussi les preuves posees dans ce navigateur
    // (second facteur, presentation de cle, marqueur d'enrolement). Sans
    // cela, elles survivraient a la session le temps de leur duree de vie.
    // L'evenement couvre le bouton (POST /api/auth/signout) comme l'appel
    // serveur signOut() : les deux passent par Auth.js.
    async signOut() {
      await effacerPreuvesDeSession();
    },
  },
  pages: {
    signIn: isDemoMode ? "/demo" : "/connexion",
    verifyRequest: "/connexion/verification",
    // Pentest fix #10 (2026-05-24) : page d'erreur custom qui ne 500 jamais.
    // Sans `error` configure, Auth.js fallback sur sa page interne qui
    // pouvait HTTP 500 sur certains codes (Configuration en particulier),
    // exposant un fingerprint exploitable. La page custom rend toujours
    // un 200 avec un message FR via humanizeAuthError().
    error: "/auth/error",
  },
  // Cookies configures pour traverser les sous-domaines en prod
  // (humanix-academie.fr + acme.humanix-academie.fr + community.humanix-...)
  // En dev (localhost), domain reste undefined = comportement par defaut.
  cookies: {
    sessionToken: {
      // Nom Auth.js v5 standard : `authjs.session-token`. C'est ce que
      // cherche proxy.ts. Bug 2026-05-23 (#600 a tort) : on avait mis
      // `next-auth.*` (legacy v4) -> proxy ne trouvait pas -> boucle
      // de login infernale sur /admin.
      name: cookieDomain
        ? `__Secure-authjs.session-token${authCookieSuffix}`
        : `authjs.session-token${authCookieSuffix}`,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: secureCookies,
        domain: cookieDomain,
      },
    },
    callbackUrl: {
      name: cookieDomain
        ? `__Secure-authjs.callback-url${authCookieSuffix}`
        : `authjs.callback-url${authCookieSuffix}`,
      options: {
        sameSite: "lax",
        path: "/",
        secure: secureCookies,
        domain: cookieDomain,
      },
    },
    csrfToken: {
      name: csrfTokenName,
      options: {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: secureCookies,
        // __Host- interdit domain ; __Secure- l'accepte. On n'attribue
        // donc domain QUE si le nom commence par __Secure-.
        domain: csrfTokenName.startsWith("__Secure-")
          ? cookieDomain
          : undefined,
      },
    },
  },
  providers,
  callbacks: {
    /**
     * Callback signIn : controle d'acces avant creation/upsert de l'user
     * dans la BDD. Pour les providers SSO (Google/Microsoft), on REFUSE la
     * connexion si l'email ne correspond pas a un user deja existant en BDD
     * (les invitations restent gerees par l'admin). C'est plus sur que
     * d'auto-creer des comptes au passage : un employe externe ne peut pas
     * s'inviter avec le mauvais domaine email.
     */
    // Note : on type les params `any` volontairement. Auth.js v5 beta.31
    // a des types très volatiles (ils changent quasi à chaque release) et
    // l'union `{ user, account } | { user, account, profile, ... }` est
    // imposée par le runtime. La règle `no-explicit-any` est désactivée
    // dans `.eslintrc.json` pour ce genre de cas légitime.
    async signIn(params: any) {
      const { user, account } = params;
      // Demo mode : Credentials provider (déjà validé isActive dans authorize)
      if (account?.provider === "demo") {
        return true;
      }
      // Dev-bypass : Credentials provider, validation deja faite dans authorize
      if (account?.provider === "dev-bypass") {
        return true;
      }

      // Providers SSO + magic link : si l'user existe et est actif → OK.
      // Sinon, on regarde le cookie d'intention pour distinguer :
      //   - Inscription (cookie valide) → autorise auto-create sur Communauté
      //   - Connexion classique (pas de cookie) → refuse (employé ACME qui
      //     tape /connexion sans invitation préalable)
      const isExternalProvider =
        account?.provider === "google" ||
        account?.provider === "microsoft-entra-id" ||
        account?.provider === "apple" ||
        account?.provider === "resend" ||
        account?.provider === "nodemailer";

      if (isExternalProvider) {
        if (!user.email) return false;
        const existing = await db.user.findUnique({
          where: { email: user.email.toLowerCase() },
          select: {
            id: true,
            isActive: true,
            tenant: { select: { isActive: true } },
          },
        });
        if (existing) {
          if (!existing.isActive) {
            return "/connexion?error=AccountSuspended";
          }
          // Si le tenant est desactive par le SUPERADMIN (paiement en retard,
          // demande client, abus, etc.), on refuse la connexion meme pour
          // un user actif. Message distinct pour ne pas exposer que c'est
          // le tenant qui est suspendu (info operationnelle confidentielle).
          if (existing.tenant && !existing.tenant.isActive) {
            return "/connexion?error=TenantSuspended";
          }
          return true;
        }
        // User inconnu : autoriser uniquement si cookie d'intention valide
        // (= passé par /inscription). Sinon redirect avec message clair.
        const intent = await readInscriptionIntent();
        if (intent === "community-learner") {
          return true; // PrismaAdapter override fera la création
        }
        return "/connexion?error=NoAccount";
      }

      return true;
    },

    async jwt(params: {
      token: {
        [key: string]: unknown;
        uid?: string;
        tenantId?: string;
        role?: string;
        name?: string | null;
        mfaPending?: boolean;
      };
      user?: {
        id?: string;
      };
      account?: { provider?: string } | null;
    }) {
      const { token, user, account } = params;
      if (user) {
        const dbUser = await db.user.findUnique({
          where: { id: user.id as string },
          select: {
            id: true,
            tenantId: true,
            role: true,
            name: true,
            isActive: true,
            mfaEnabled: true,
            mfaForced: true,
          },
        });
        if (dbUser && dbUser.isActive) {
          token.uid = dbUser.id;
          token.tenantId = dbUser.tenantId;
          token.role = dbUser.role;
          token.name = dbUser.name;
          // Second facteur : selon la voie de connexion, la session doit
          // encore prouver un code (lien magique / SSO avec 2FA active, ou
          // 2FA imposee non configuree). Le mot de passe l'a deja verifie,
          // la cle d'acces est un facteur fort. Cf. lib/mfa/step-up.ts.
          token.mfaPending = needsMfaStepUp({
            provider: account?.provider,
            mfaEnabled: dbUser.mfaEnabled,
            mfaForced: dbUser.mfaForced,
          });
        }
      } else if (token.uid) {
        const dbUser = await db.user.findUnique({
          where: { id: token.uid },
          select: {
            id: true,
            tenantId: true,
            email: true,
            role: true,
            name: true,
            isActive: true,
          },
        });
        // La session ne suit pas un compte qui a changé d'adresse ou
        // d'espace depuis la connexion (cf. lib/session-compte.ts).
        if (
          !dbUser ||
          !dbUser.isActive ||
          !sessionSuitLeCompte(token, dbUser)
        ) {
          delete token.uid;
          delete token.tenantId;
          delete token.role;
          delete token.name;
          delete token.mfaPending;
        } else {
          // Le rôle et le nom se mettent à jour. L'espace et l'adresse du
          // jeton restent ceux de la connexion : ils viennent d'être
          // comparés à ceux du compte.
          token.uid = dbUser.id;
          token.role = dbUser.role;
          token.name = dbUser.name;
          // On NE recalcule PAS mfaPending ici : il est fige a la connexion.
          // Une fois le second facteur prouve, c'est le cookie mfa_fresh qui
          // ouvre l'acces (cf. le garde du layout racine), pas ce drapeau.
        }
      }
      // Un jeton sans identifiant n'est pas une session : compte suspendu,
      // supprimé, ou passé à une autre adresse ou à un autre espace depuis
      // la connexion (cf. lib/session-jeton.ts).
      return jetonDeSession(token);
    },
    async session(params: any) {
      const { session, user, token } = params;
      if (session.user) {
        if (token) {
          session.user.id = token.uid as string;
          session.user.tenantId = token.tenantId as string;
          session.user.role = token.role as string;
          session.user.name = (token.name as string) ?? session.user.name;
          // Second facteur encore a prouver (cf. lib/mfa/step-up.ts). Le
          // layout racine s'en sert pour renvoyer vers /connexion/2fa.
          session.user.mfaPending = token.mfaPending === true;
        } else if (user) {
          const dbUser = await db.user.findUnique({
            where: { id: user.id },
            select: { tenantId: true, role: true, name: true, isActive: true },
          });
          if (dbUser && dbUser.isActive) {
            session.user.id = user.id;
            session.user.tenantId = dbUser.tenantId;
            session.user.role = dbUser.role;
            session.user.name = dbUser.name ?? session.user.name;
            session.user.mfaPending = false;
          }
        }
      }
      return session;
    },
  },
});

export const { handlers, signIn, signOut } = nextAuth;

/**
 * La session telle qu'Auth.js la lit, MEME si le second facteur attendu n'a
 * pas encore ete prouve.
 *
 * Reservee au tunnel du second facteur : le layout racine, qui renvoie vers
 * /connexion/2fa, cette page et ses actions, et l'enrolement impose. Partout
 * ailleurs, lire la session avec `auth()`. La liste des fichiers qui ont le
 * droit d'appeler cette fonction est tenue par un test
 * (lib/mfa/session-gardee.test.ts) : l'allonger se justifie dans la PR.
 */
export function sessionAvantSecondFacteur(): Promise<Session | null> {
  return nextAuth.auth();
}

/**
 * La session de la personne connectee, ou null.
 *
 * Une session « en attente » de second facteur (connexion sans mot de passe
 * alors qu'un second facteur est actif ou impose) rend null tant que la
 * preuve, le cookie signe mfa_fresh, n'est pas la. Pages, routes d'API et
 * actions serveur la voient donc comme une absence de session, sans avoir a
 * y penser. Cf. lib/mfa/session-gardee.ts.
 *
 * Quand c'est une page qui est demandee, la personne est renvoyee vers
 * /connexion/2fa (redirection de Next, levee ici) : le garde du layout
 * racine fait la meme chose, mais il ne tourne pas lors d'une navigation
 * interne. Une route d'API ou une action serveur recoit null et repond
 * elle-meme.
 */
export const auth = garderSession(
  sessionAvantSecondFacteur,
  async () => (await cookies()).get(MFA_FRESH_COOKIE)?.value,
  async () => {
    const entetes = await headers();
    const cible = renvoiVersLeSecondFacteur({
      pathname: entetes.get("x-pathname") ?? "",
      action: entetes.has("next-action"),
    });
    if (cible) redirect(cible);
  },
);

function magicLinkEmailHTML(url: string): string {
  return `
<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"></head>
<body style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #EAF3F8; padding: 40px 20px;">
  <div style="max-width: 480px; margin: 0 auto; background: white; border-radius: 16px; padding: 40px; text-align: center;">
    <div style="font-size: 48px;">🦊</div>
    <h1 style="color: #0B3D91; margin: 16px 0 8px;">Bienvenue !</h1>
    <p style="color: #555; line-height: 1.6;">Salut, c'est Hex. Clique sur le bouton, puis confirme sur la page qui s'ouvre : c'est ta porte d'entrée dans Humanix Académie.</p>
    <a href="${url}" style="display: inline-block; margin: 24px 0; background: #00A3A1; color: white; text-decoration: none; padding: 16px 32px; border-radius: 12px; font-weight: bold;">Entrer maintenant →</a>
    <p style="color: #999; font-size: 13px;">Ce lien expire dans 24h.</p>
  </div>
  <p style="text-align: center; color: #999; font-size: 12px; margin-top: 24px;">Humanix Académie by Humanix Cybersecurity</p>
</body></html>`;
}
