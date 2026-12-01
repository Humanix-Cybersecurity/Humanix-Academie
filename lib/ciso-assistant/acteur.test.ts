// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Le responsable d'un objet CISO Assistant est un ACTEUR, pas un utilisateur.
//
// Depuis la v3.10.0 de CISO Assistant, « owner » (et « owners » sur un
// incident) pointe vers un acteur : un objet a part, lie a un utilisateur,
// avec son propre identifiant. Le client envoyait l'identifiant de
// l'utilisateur : a la lecture du code amont, l'instance refuse alors toute
// l'ecriture, preuve comprise.
//
// Ce que ces tests tiennent :
//   - l'acteur est cherche par GET /api/actors/ : c'est l'element de type
//     « user » dont « specific.id » est l'identifiant de l'utilisateur ;
//   - les huit ecritures qui portent un responsable envoient cet acteur ;
//   - une instance sans route /api/actors/ (avant la v3.10.0) recoit
//     l'identifiant de l'utilisateur, comme avant ;
//   - un acteur introuvable ne fait rien envoyer.
//
// L'instance est une doublure (instance.test-util.ts) : elle valide le
// responsable comme le fait le code amont, a sa lecture. Rien ici ne dit ce
// qu'une instance reelle repond.

import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as dnsPromises from "node:dns/promises";
import { fetch as fetchUndici } from "undici";
import { CisoAssistantClient } from "./client";
import { FausseInstance } from "./instance.test-util";
import type { CisoEvidence } from "./build-bundle";

vi.mock("node:dns/promises", () => ({ lookup: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({
  ...(await importOriginal<typeof import("undici")>()),
  fetch: vi.fn(),
}));

const mockLookup = dnsPromises.lookup as unknown as ReturnType<typeof vi.fn>;
const fetchSpy = vi.mocked(fetchUndici);

const JETON = randomBytes(32).toString("hex");
const RSSI = "rssi@entreprise.example";

const AUDIT = {
  ownerEmail: RSSI,
  coverageStart: "2026-01-01T00:00:00.000Z",
  coverageEnd: "2026-12-01T00:00:00.000Z",
  contentVersion: "1.18.0",
  expiryDate: "2027-12-01",
};

const PREUVE: CisoEvidence = {
  control_ref: "A.6.3",
  control_name: "Sensibilisation",
  status: "partial",
  score: 0.5,
  artifacts: [],
};

let instance: FausseInstance;

async function clientPret(): Promise<CisoAssistantClient> {
  const client = new CisoAssistantClient({
    baseUrl: "https://ciso.entreprise.example",
    token: JETON,
    folderName: "Humanix Académie",
    verifySSL: true,
  });
  await client.ensureFolder();
  await client.loadExistingEvidences();
  return client;
}

beforeEach(() => {
  mockLookup.mockReset();
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  instance = new FausseInstance(JETON);
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(instance.repondre as never);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("resolveOwner : de l'adresse a l'acteur", () => {
  it("rend l'acteur de l'utilisateur, pas l'utilisateur", async () => {
    instance.utilisateur("autre@entreprise.example");
    const { userId, acteurId } = instance.utilisateur(RSSI);
    const client = await clientPret();

    const r = await client.resolveOwner(RSSI);

    expect(r).toEqual({ kind: "actor", id: acteurId, userId });
    expect(acteurId).not.toBe(userId);
    const lecture = instance.recus("GET", "/api/actors/");
    expect(lecture).toHaveLength(1);
    expect(lecture[0].query.get("search")).toBe(RSSI);
  });

  it("retrouve l'acteur dans une liste non filtree (avant la v4, ?search= est ignore)", async () => {
    instance.rechercheActeurs = false;
    instance.ajouter("/api/actors/", {
      str: "Équipe conformité",
      type: "team",
      specific: { str: "Équipe conformité", id: "equipe-1" },
    });
    instance.utilisateur("autre@entreprise.example");
    const { userId, acteurId } = instance.utilisateur(RSSI);
    instance.utilisateur("troisieme@entreprise.example");
    const client = await clientPret();

    expect(await client.resolveOwner(RSSI)).toEqual({
      kind: "actor",
      id: acteurId,
      userId,
    });
  });

  it("ne prend pas un acteur d'equipe ou d'entite pour celui de l'utilisateur", async () => {
    const { userId } = instance.utilisateur(RSSI, { sansActeur: true });
    // Meme libelle, meme identifiant sous-jacent, mais ce n'est pas un compte.
    instance.ajouter("/api/actors/", {
      str: RSSI,
      type: "team",
      specific: { str: RSSI, id: userId },
    });
    const client = await clientPret();

    expect(await client.resolveOwner(RSSI)).toMatchObject({ kind: "none" });
  });

  it("cree l'utilisateur absent, puis rend son acteur", async () => {
    const client = await clientPret();

    const r = await client.resolveOwner(RSSI);

    expect(instance.recus("POST", "/api/users/")).toHaveLength(1);
    expect(r.kind).toBe("actor");
    const acteur = instance.liste("/api/actors/")[0];
    expect(r).toMatchObject({ id: acteur.id });
  });

  it("instance sans route /api/actors/ (avant la v3.10.0) : l'utilisateur, comme avant", async () => {
    instance.acteurs = false;
    const { userId } = instance.utilisateur(RSSI);
    const client = await clientPret();

    expect(await client.resolveOwner(RSSI)).toEqual({
      kind: "user",
      id: userId,
    });
  });

  it("acteur introuvable : rien a envoyer, et la raison est dite", async () => {
    instance.utilisateur(RSSI, { sansActeur: true });
    const client = await clientPret();

    const r = await client.resolveOwner(RSSI);

    expect(r.kind).toBe("none");
    if (r.kind === "none") {
      expect(r.reason).toMatch(/aucun acteur/);
    }
  });

  it.each([403, 500])(
    "GET /api/actors/ repond %i : rien a envoyer, et surtout pas l'utilisateur",
    async (status) => {
      instance.utilisateur(RSSI);
      instance.pannes.push({ chemin: /^\/api\/actors\/$/, status });
      const client = await clientPret();

      const r = await client.resolveOwner(RSSI);

      expect(r.kind).toBe("none");
      if (r.kind === "none") expect(r.reason).toContain(String(status));
    },
  );

  it("utilisateur absent et creation refusee : rien a envoyer", async () => {
    instance.creationUtilisateur = false;
    const client = await clientPret();

    expect(await client.resolveOwner(RSSI)).toMatchObject({ kind: "none" });
    expect(instance.recus("GET", "/api/actors/")).toHaveLength(0);
  });
});

// Les huit ecritures du client qui portent un responsable : la preuve, le
// controle applique, le constat, le scenario de risque, l'instance de
// metrique (creation, et rattrapage d'un responsable manquant), l'incident et
// l'actif. Quatre d'entre elles servent a la creation comme a la mise a jour.
type Ecriture = {
  objet: string;
  cas: "creation" | "mise a jour";
  /** La liste de l'instance qui recoit l'ecriture. */
  liste: string;
  champ: "owner" | "owners";
  /** Pose ce qui doit exister avant, puis appelle le client. */
  ecrire: (client: CisoAssistantClient) => Promise<unknown>;
};

const CONSTAT = {
  findingsAssessmentId: "fa-1",
  controlRef: "A.6.3",
  controlName: "Sensibilisation",
  status: "partial",
  score: 0.5,
  etaDate: "2027-12-01",
};
const SCENARIO = {
  riskAssessmentId: "ra-1",
  framework: "NIS2",
  triggers: ["essai"],
};
const METRIQUE = {
  metricDefinitionId: "md-1",
  name: "Humanix · Score",
  framework: "NIS2",
};
const INCIDENT = {
  framework: "NIS2",
  nbNonCompliant: 1,
  nbPartial: 0,
  nbTotal: 7,
  refDate: "2026-12-01",
};
const dossier = () => instance.liste("/api/folders/")[0].id;

const ECRITURES: Ecriture[] = [
  {
    objet: "preuve",
    cas: "creation",
    liste: "/api/evidences/",
    champ: "owner",
    ecrire: (c) => c.upsertEvidence(PREUVE, "https://h.example", AUDIT),
  },
  {
    objet: "preuve",
    cas: "mise a jour",
    liste: "/api/evidences/",
    champ: "owner",
    ecrire: async (c) => {
      await c.upsertEvidence(PREUVE, "https://h.example", AUDIT);
      return c.upsertEvidence(PREUVE, "https://h.example", AUDIT);
    },
  },
  {
    objet: "controle applique",
    cas: "creation",
    liste: "/api/applied-controls/",
    champ: "owner",
    ecrire: (c) => c.ensureAppliedControl("NIS2"),
  },
  {
    objet: "constat",
    cas: "creation",
    liste: "/api/findings/",
    champ: "owner",
    ecrire: (c) => c.upsertFinding(CONSTAT),
  },
  {
    objet: "constat",
    cas: "mise a jour",
    liste: "/api/findings/",
    champ: "owner",
    ecrire: (c) => {
      instance.ajouter("/api/findings/", {
        name: "[A.6.3] Sensibilisation",
        findings_assessment: "fa-1",
      });
      return c.upsertFinding(CONSTAT);
    },
  },
  {
    objet: "scenario de risque",
    cas: "creation",
    liste: "/api/risk-scenarios/",
    champ: "owner",
    ecrire: (c) => c.upsertRiskScenario(SCENARIO),
  },
  {
    objet: "scenario de risque",
    cas: "mise a jour",
    liste: "/api/risk-scenarios/",
    champ: "owner",
    ecrire: (c) => {
      instance.ajouter("/api/risk-scenarios/", {
        name: "Compromission via couche humaine sous-formée · NIS2",
        risk_assessment: "ra-1",
      });
      return c.upsertRiskScenario(SCENARIO);
    },
  },
  {
    objet: "instance de metrique",
    cas: "creation",
    liste: "/api/metrology/metric-instances/",
    champ: "owner",
    ecrire: (c) => c.ensureMetricInstance(METRIQUE),
  },
  {
    // Rattrapage : l'instance existe deja, sans responsable.
    objet: "instance de metrique",
    cas: "mise a jour",
    liste: "/api/metrology/metric-instances/",
    champ: "owner",
    ecrire: (c) => {
      instance.ajouter("/api/metrology/metric-instances/", {
        name: METRIQUE.name,
        folder: dossier(),
        owner: [],
      });
      return c.ensureMetricInstance(METRIQUE);
    },
  },
  {
    objet: "incident",
    cas: "creation",
    liste: "/api/incidents/",
    champ: "owners",
    ecrire: (c) => c.upsertIncident(INCIDENT),
  },
  {
    objet: "incident",
    cas: "mise a jour",
    liste: "/api/incidents/",
    champ: "owners",
    ecrire: (c) => {
      instance.ajouter("/api/incidents/", {
        ref_id: "humanix-NIS2-2026-12-01",
        folder: dossier(),
      });
      return c.upsertIncident(INCIDENT);
    },
  },
  {
    objet: "actif",
    cas: "creation",
    liste: "/api/assets/",
    champ: "owner",
    ecrire: (c) => c.ensureWorkforceAsset(),
  },
];

/** Les envois que le cas doit produire : creation sur la liste, sinon sur un element. */
function envois(e: Ecriture) {
  return e.cas === "creation"
    ? instance.recus("POST", e.liste)
    : instance.recus("PATCH", new RegExp(`^${e.liste}[^/]+/$`));
}

describe("les ecritures qui portent un responsable", () => {
  it("le tableau couvre les sept objets, dont l'incident par « owners »", () => {
    expect([...new Set(ECRITURES.map((e) => e.objet))].sort()).toEqual([
      "actif",
      "constat",
      "controle applique",
      "incident",
      "instance de metrique",
      "preuve",
      "scenario de risque",
    ]);
    expect([
      ...new Set(
        ECRITURES.filter((e) => e.champ === "owners").map((e) => e.objet),
      ),
    ]).toEqual(["incident"]);
  });

  it.each(ECRITURES)(
    "$objet, $cas : l'acteur part dans « $champ », et l'instance l'accepte",
    async (ecriture) => {
      const { acteurId } = instance.utilisateur(RSSI);
      const client = await clientPret();
      client.ownerId = acteurId;

      await ecriture.ecrire(client);

      const recus = envois(ecriture);
      expect(recus.length).toBeGreaterThanOrEqual(1);
      expect(recus[recus.length - 1].body?.[ecriture.champ]).toEqual([
        acteurId,
      ]);
      // Accepte : l'objet porte ce responsable dans l'instance.
      const porteurs = instance.liste(ecriture.liste).filter((o) => {
        const v = o[ecriture.champ];
        return Array.isArray(v) && v[0] === acteurId;
      });
      expect(porteurs).toHaveLength(1);
    },
  );

  it.each(ECRITURES)(
    "$objet, $cas : sans responsable resolu, le champ n'est pas envoye",
    async (ecriture) => {
      instance.utilisateur(RSSI);
      const client = await clientPret();

      await ecriture.ecrire(client);

      const ecrits = [
        ...instance.recus("POST", ecriture.liste),
        ...instance.recus("PATCH", new RegExp(`^${ecriture.liste}[^/]+/$`)),
      ];
      for (const envoi of ecrits) {
        expect(envoi.body).not.toHaveProperty("owner");
        expect(envoi.body).not.toHaveProperty("owners");
      }
    },
  );

  it("temoin du defaut : l'identifiant de l'utilisateur fait refuser la preuve entiere", async () => {
    const { userId } = instance.utilisateur(RSSI);
    const client = await clientPret();
    client.ownerId = userId;

    const r = await client.upsertEvidence(PREUVE, "https://h.example", AUDIT);

    expect(r).toMatchObject({ ok: false, status: 400 });
    expect(instance.liste("/api/evidences/")).toHaveLength(0);
  });

  it("avant la v3.10.0, l'identifiant de l'utilisateur est celui que l'instance attend", async () => {
    instance.acteurs = false;
    const { userId } = instance.utilisateur(RSSI);
    const client = await clientPret();
    const r = await client.resolveOwner(RSSI);
    client.ownerId = r.kind === "none" ? null : r.id;

    const ecrit = await client.upsertEvidence(
      PREUVE,
      "https://h.example",
      AUDIT,
    );

    expect(ecrit.ok).toBe(true);
    expect(instance.recus("POST", "/api/evidences/")[0].body?.owner).toEqual([
      userId,
    ]);
  });
});
