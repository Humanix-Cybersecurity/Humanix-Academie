// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  INDICES,
  rankSaisonSlugsForLiveThreat,
  rankSaisonSlugsForThreat,
  scoreSlugForThreat,
  THREAT_TO_MODULES,
  tokenize,
  VOCABULAIRE,
} from "./threat-modules";

describe("threat-modules", () => {
  it("tokenize ignore la ponctuation et les mots courts", () => {
    expect(tokenize("Phishing! de=bad@x.fr, sujet=MS")).toEqual([
      "phishing",
      "bad",
      "sujet",
    ]);
  });

  it("classe les saisons par pertinence pour une question de RSSI", () => {
    const r = rankSaisonSlugsForThreat("phishing finance");
    expect(r[0]).toBe("phishing");
    expect(r).toContain("fraude-president");
    // remediation-flash est dans la liste phishing, en fin : presente mais pas en tete.
    expect(r).toContain("remediation-flash");
    expect(r.indexOf("remediation-flash")).toBeGreaterThan(0);
  });

  it("promeut remediation-flash en tete pour une menace REELLE de phishing", () => {
    const r = rankSaisonSlugsForLiveThreat("Phishing detecte par mailinblack");
    expect(r[0]).toBe("remediation-flash");
    expect(r[1]).toBe("phishing");
  });

  it("ne force pas remediation-flash quand la menace ne s'y prete pas", () => {
    const r = rankSaisonSlugsForLiveThreat("byod telephone perso");
    expect(r).not.toContain("remediation-flash");
    expect(r[0]).toBe("mobile-smartphone");
  });

  it("renvoie vide quand rien ne matche", () => {
    expect(rankSaisonSlugsForThreat("zzz qqq")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Jusqu'en decembre 2026 la table ne connaissait que du jargon anglais, et
// `tokenize` remplacait chaque lettre accentuee par une espace : « fraude au
// president » ne rendait rien. Les attentes ci-dessous sont les listes de
// THREAT_TO_MODULES pour la cle visee, dans leur ordre.
// ---------------------------------------------------------------------------
describe("accents", () => {
  it("les replie au lieu de couper le mot", () => {
    expect(tokenize("Hameçonnage détecté, rançongiciel à l'œuvre")).toEqual([
      "hameconnage",
      "detecte",
      "rancongiciel",
      "oeuvre",
    ]);
  });

  it("une expression s'ecrit avec ou sans accents", () => {
    expect(rankSaisonSlugsForThreat("fraude au president")).toEqual(
      rankSaisonSlugsForThreat("Fraude au Président"),
    );
    expect(rankSaisonSlugsForThreat("Fraude au Président")).not.toEqual([]);
  });
});

describe("francais courant", () => {
  const PHISHING = THREAT_TO_MODULES.phishing;
  const CAS: [string, string[]][] = [
    ["fraude au président", THREAT_TO_MODULES.whaling],
    ["arnaque au président", THREAT_TO_MODULES.whaling],
    ["faux ordre de virement", THREAT_TO_MODULES.whaling],
    ["fraude au virement", THREAT_TO_MODULES.whaling],
    ["usurpation d'identité du dirigeant", THREAT_TO_MODULES.whaling],
    ["mot de passe", THREAT_TO_MODULES.password],
    ["mots de passe réutilisés", THREAT_TO_MODULES.password],
    ["mot-de-passe", THREAT_TO_MODULES.password],
    ["hameçonnage", PHISHING],
    ["pièce jointe piégée", PHISHING],
    ["faux support technique", PHISHING],
    ["hameçonnage ciblé", THREAT_TO_MODULES.spear_phishing],
    ["harponnage", THREAT_TO_MODULES.spear_phishing],
    ["rançongiciel", THREAT_TO_MODULES.ransomware],
    ["logiciel malveillant", THREAT_TO_MODULES.malware],
    ["ingénierie sociale", THREAT_TO_MODULES.social_engineering],
    ["voix clonée", THREAT_TO_MODULES.social_engineering],
    ["deepfake", THREAT_TO_MODULES.social_engineering],
    ["télétravail", THREAT_TO_MODULES.remote_work],
    ["wifi public", THREAT_TO_MODULES.remote_work],
    ["clé USB trouvée", THREAT_TO_MODULES.cloud],
    ["fuite de données", THREAT_TO_MODULES.data_breach],
    ["données personnelles", THREAT_TO_MODULES.rgpd],
    ["réseaux sociaux", THREAT_TO_MODULES.social_media],
    ["visioconférence", THREAT_TO_MODULES.visio],
    ["faux conseiller bancaire", THREAT_TO_MODULES.vishing],
    ["appel frauduleux", THREAT_TO_MODULES.vishing],
    ["sms frauduleux", THREAT_TO_MODULES.smishing],
    ["QR code piégé", THREAT_TO_MODULES.quishing],
    ["téléphone personnel", THREAT_TO_MODULES.byod],
    ["départ d'un collaborateur", THREAT_TO_MODULES.insider_threat],
    ["sous-traitant compromis", THREAT_TO_MODULES.supply_chain],
    ["intelligence artificielle", THREAT_TO_MODULES.ai_misuse],
    ["chantage à la webcam", THREAT_TO_MODULES.sextortion],
    ["cryptomonnaie", THREAT_TO_MODULES.crypto],
    ["gestion de crise", THREAT_TO_MODULES.incident_response],
    ["comptabilité", THREAT_TO_MODULES.accounting],
    ["ressources humaines", THREAT_TO_MODULES.hr],
    ["accès physique", THREAT_TO_MODULES.physical_access],
    ["hameçonnage par QR code", THREAT_TO_MODULES.quishing],
    ["phishing par SMS", THREAT_TO_MODULES.smishing],
    ["compte piraté", THREAT_TO_MODULES.password],
    ["usage de l'IA au bureau", THREAT_TO_MODULES.ai_misuse],
  ];

  it.each(CAS)("« %s »", (texte, attendu) => {
    expect(rankSaisonSlugsForThreat(texte)).toEqual(attendu);
  });

  it("le slug d'une saison mene a cette saison", () => {
    // Un agent qui a vu passer un slug le reemploie volontiers tel quel.
    for (const slug of [
      "fraude-president",
      "mots-de-passe",
      "teletravail",
      "ransomware",
      "crise-cyber",
      "acces-physiques",
      "reseaux-sociaux-pro",
      "cyber-rh",
    ]) {
      expect(rankSaisonSlugsForThreat(slug)[0], slug).toBe(slug);
    }
  });

  it("les petits mots ne comptent pas : de, du, des, au, a la, d'un", () => {
    expect(rankSaisonSlugsForThreat("fraude du président")).toEqual(
      THREAT_TO_MODULES.whaling,
    );
    expect(rankSaisonSlugsForThreat("fuite des données")).toEqual(
      THREAT_TO_MODULES.data_breach,
    );
    expect(rankSaisonSlugsForThreat("chantage par la webcam")).toEqual(
      THREAT_TO_MODULES.sextortion,
    );
    expect(rankSaisonSlugsForThreat("départ du collaborateur")).toEqual(
      THREAT_TO_MODULES.insider_threat,
    );
  });

  it("le pluriel regulier ne change rien", () => {
    expect(rankSaisonSlugsForThreat("rançongiciels")).toEqual(
      THREAT_TO_MODULES.ransomware,
    );
    expect(rankSaisonSlugsForThreat("courriels frauduleux")).toEqual(PHISHING);
    expect(rankSaisonSlugsForThreat("fuites de données")).toEqual(
      THREAT_TO_MODULES.data_breach,
    );
  });

  it("l'expression la plus longue l'emporte, et ses mots ne comptent qu'une fois", () => {
    // « hameconnage cible » est du harponnage, pas hameconnage + autre chose.
    expect(rankSaisonSlugsForThreat("hameçonnage ciblé")).toEqual(
      THREAT_TO_MODULES.spear_phishing,
    );
    // « usurpation d'identite » seule releve de l'ingenierie sociale ; suivie
    // de « du dirigeant », c'est une fraude au president.
    expect(rankSaisonSlugsForThreat("usurpation d'identité")).toEqual(
      THREAT_TO_MODULES.social_engineering,
    );
  });

  it("une meme menace nommee deux fois ne pese pas double", () => {
    // Sinon un texte qui repete « phishing » ecraserait toute autre menace
    // nommee une seule fois.
    const une = scoreSlugForThreat("phishing");
    const trois = scoreSlugForThreat("phishing, hameçonnage, phishing");
    expect(Object.fromEntries(trois)).toEqual(Object.fromEntries(une));
    expect(trois.get("phishing")).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// La correspondance se faisait par morceaux de mots, dans les deux sens : un
// jeton contenu dans une cle, ou une cle contenue dans un jeton. « mot » se
// lisait dans remote_work, « dev » dans « devez », « hr » dans « Chronopost ».
// Or la boucle fermee soumet a cette table le sujet du mail piege : un texte
// anodin choisissait la formation envoyee a de vraies personnes.
// ---------------------------------------------------------------------------
describe("un mot entier, jamais un morceau de mot", () => {
  it.each([
    "Vous devez mettre à jour vos informations", // « dev » dans « devez »
    "Document Word partagé avec vous", // « word » dans password
    "Rapport mis à jour", // « mis » dans smishing et ai_misuse
    "Votre devis n°1234", // « dev » dans « devis »
    "Chronopost : votre colis est arrivé", // « hr » dans « chronopost »
    "Merci de votre réponse", // « ponse » dans incident_response
    "Bonjour, comment allez-vous ?",
    "you are invited to use our new portal", // « are », « use »
    "threat detected on host", // un mot generique d'une cle composee
    "access denied",
    "ingénierie", // « ing » dans dix cles
    "vision 2030", // « visio » dans « vision »
    "12 alertes EDR sur 24h",
    "spam",
    "J'ai bien reçu votre message", // « ai » n'est pas l'IA
    "Votre vol Paris-Lyon : données de réservation", // « vol » ... « données »
  ])("« %s » ne rend rien", (texte) => {
    expect(rankSaisonSlugsForThreat(texte)).toEqual([]);
  });

  it("« mot de passe » ne rend plus les modules de teletravail", () => {
    const r = rankSaisonSlugsForThreat("mot de passe");
    expect(r).not.toContain("teletravail");
    expect(r).toEqual(["mots-de-passe"]);
  });

  it("un rancongiciel nomme d'apres « crypto » n'est pas un crypto-actif", () => {
    expect(rankSaisonSlugsForThreat("cryptolocker")).toEqual(
      THREAT_TO_MODULES.ransomware,
    );
  });
});

// ---------------------------------------------------------------------------
// Les mots-cles anglais d'avant. Listes relevees sur le code precedent : elles
// ne doivent pas bouger.
// ---------------------------------------------------------------------------
describe("mots-cles anglais : memes resultats qu'avant", () => {
  const INCHANGES: [string, string[]][] = [
    [
      "phishing",
      [
        "phishing",
        "email-pro",
        "fraude-president",
        "deepfakes",
        "remediation-flash",
      ],
    ],
    [
      "phishing finance",
      [
        "phishing",
        "email-pro",
        "fraude-president",
        "deepfakes",
        "remediation-flash",
      ],
    ],
    ["password reuse", ["mots-de-passe"]],
    ["ransomware", ["ransomware", "sauvegardes", "remediation-flash"]],
    ["NIS2", ["nis2-pme", "crise-cyber", "supply-chain"]],
    ["whaling", ["fraude-president", "cyber-dirigeants"]],
    ["spear-phishing", ["fraude-president", "phishing", "deepfakes"]],
    ["spear_phishing", ["fraude-president", "phishing", "deepfakes"]],
    ["credential stuffing", ["mots-de-passe"]],
    [
      "data breach",
      ["donnees-sensibles", "vie-privee-bureau", "stockage-cloud"],
    ],
    ["remote work", ["teletravail", "wifi-reseaux", "mobile-smartphone"]],
    ["shadow it", ["stockage-cloud", "ia-generative"]],
    ["supply chain", ["supply-chain"]],
    ["ai misuse", ["ia-generative"]],
    ["physical access", ["acces-physiques"]],
    ["incident response", ["crise-cyber", "remediation-flash"]],
    ["byod telephone perso", ["mobile-smartphone", "teletravail"]],
    ["smishing", ["mobile-smartphone", "phishing"]],
    ["quishing", ["quishing", "phishing"]],
    ["malware", ["ransomware", "stockage-cloud"]],
    ["cloud", ["stockage-cloud", "wifi-reseaux"]],
    ["rgpd", ["donnees-sensibles", "dpo-quotidien", "vie-privee-bureau"]],
    ["accounting", ["cyber-compta", "fraude-president"]],
    ["dev", ["cyber-dev"]],
    ["crypto", ["crypto-actifs"]],
    ["sextortion", ["crypto-actifs"]],
    ["visio", ["visios-meetings"]],
    ["meeting", ["visios-meetings"]],
    ["passwords", ["mots-de-passe"]],
    [
      "phishing credential harvesting",
      [
        "phishing",
        "email-pro",
        "fraude-president",
        "deepfakes",
        "remediation-flash",
        "mots-de-passe",
      ],
    ],
  ];

  it.each(INCHANGES)("%s", (texte, attendu) => {
    expect(rankSaisonSlugsForThreat(texte)).toEqual(attendu);
  });
});

describe("mots-cles anglais : les ecarts, et pourquoi", () => {
  it("« spear phishing » rend la meme chose que « spear-phishing »", () => {
    // Avant : la cle phishing, plus un indice sur « spear ». La meme menace
    // rendait deux classements selon qu'on l'ecrivait avec ou sans trait.
    expect(rankSaisonSlugsForThreat("spear phishing")).toEqual(
      rankSaisonSlugsForThreat("spear-phishing"),
    );
    expect(rankSaisonSlugsForThreat("spearphishing")).toEqual(
      rankSaisonSlugsForThreat("spear-phishing"),
    );
  });

  it("« social » seul ne designe plus rien", () => {
    // Avant : « social engineering » et « social media » se melangeaient,
    // parce que « social » se lit dans les deux cles.
    expect(rankSaisonSlugsForThreat("social media")).toEqual(
      THREAT_TO_MODULES.social_media,
    );
    expect(rankSaisonSlugsForThreat("social engineering vishing")).toEqual([
      "fraude-president",
      "phishing",
      "deepfakes",
    ]);
    expect(rankSaisonSlugsForThreat("social")).toEqual([]);
  });

  it("« insider threat » ne rend plus le module des RH", () => {
    // Avant : « hr » se lisait dans « threat ».
    expect(rankSaisonSlugsForThreat("insider threat")).toEqual(
      THREAT_TO_MODULES.insider_threat,
    );
  });

  it("« hr » est enfin reconnu", () => {
    // Avant : les jetons de moins de trois lettres etaient ecartes, la cle hr
    // ne pouvait donc repondre qu'a un mot qui la contenait.
    expect(rankSaisonSlugsForThreat("hr")).toEqual(THREAT_TO_MODULES.hr);
    expect(rankSaisonSlugsForThreat("RH")).toEqual(THREAT_TO_MODULES.hr);
  });
});

describe("menace reelle : ce que la boucle fermee recoit", () => {
  it("le motif du pont Mailinblack / Vade, quel que soit le sujet du mail", () => {
    for (const sujet of [
      "Votre mot de passe expire aujourd'hui",
      "Votre colis est en attente",
      "Virement urgent et confidentiel",
      "Vous devez mettre à jour vos informations",
    ]) {
      const r = rankSaisonSlugsForLiveThreat(
        `Phishing detecte par mailinblack : de=fake@bad.com sujet=${sujet}`,
      );
      expect(r[0], sujet).toBe("remediation-flash");
      expect(r[1], sujet).toBe("phishing");
    }
  });

  it("un motif ecrit en francais par un SIEM", () => {
    expect(rankSaisonSlugsForLiveThreat("Hameçonnage détecté")[0]).toBe(
      "remediation-flash",
    );
    expect(
      rankSaisonSlugsForLiveThreat(
        "Courriel malveillant détecté Votre devis n°1234",
      ),
    ).toEqual([
      "remediation-flash",
      "phishing",
      "email-pro",
      "fraude-president",
      "deepfakes",
    ]);
    expect(
      rankSaisonSlugsForLiveThreat("Tentative de fraude au président détectée"),
    ).toEqual(THREAT_TO_MODULES.whaling);
    expect(
      rankSaisonSlugsForLiveThreat(
        "Rançongiciel détecté sur le poste PC-042",
      )[0],
    ).toBe("remediation-flash");
  });

  it("sans menace nommee, rien n'est choisi", () => {
    // La boucle repond alors no_match : mieux vaut aucune formation qu'une
    // formation tiree du hasard d'un sujet de mail.
    expect(rankSaisonSlugsForLiveThreat("12 alertes EDR sur 24h")).toEqual([]);
    expect(rankSaisonSlugsForLiveThreat("Merci de votre réponse")).toEqual([]);
  });
});

describe("coherence des tables", () => {
  const cles = Object.keys(THREAT_TO_MODULES);

  it("chaque entree du vocabulaire vise une cle qui existe", () => {
    for (const cle of Object.keys(VOCABULAIRE)) expect(cles).toContain(cle);
    for (const cle of Object.values(INDICES)) expect(cles).toContain(cle);
  });

  it("aucune expression n'est revendiquee par deux cles", () => {
    const vues = new Map<string, string>();
    const doubles: string[] = [];
    for (const [cle, expressions] of Object.entries(VOCABULAIRE)) {
      for (const e of expressions) {
        const forme = tokenize(e).join(" ") || e;
        const deja = vues.get(forme);
        if (deja && deja !== cle) doubles.push(`${e} : ${deja} et ${cle}`);
        vues.set(forme, cle);
      }
    }
    expect(doubles).toEqual([]);
  });

  it("chaque expression du vocabulaire rend bien la liste de sa cle", () => {
    // Garde la table honnete : une entree qu'une autre, plus longue ou
    // homonyme, empecherait de jouer serait une ligne morte.
    const fautes: string[] = [];
    for (const [cle, expressions] of Object.entries(VOCABULAIRE)) {
      for (const e of expressions) {
        const r = rankSaisonSlugsForThreat(e);
        if (JSON.stringify(r) !== JSON.stringify(THREAT_TO_MODULES[cle])) {
          fautes.push(`${e} (${cle}) -> ${r.join(", ") || "rien"}`);
        }
      }
    }
    expect(fautes).toEqual([]);
  });

  it("chaque cle repond a son propre nom, avec espace, trait ou soulignement", () => {
    for (const cle of cles) {
      for (const forme of [
        cle,
        cle.replace(/_/g, " "),
        cle.replace(/_/g, "-"),
      ]) {
        expect(rankSaisonSlugsForThreat(forme), forme).toEqual(
          THREAT_TO_MODULES[cle],
        );
      }
    }
  });
});
