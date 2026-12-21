// SPDX-License-Identifier: AGPL-3.0-or-later
//
// GET et HEAD /api/tts/[hash] : memes statuts, memes en-tetes, et HEAD
// n'ouvre pas le fichier.
//
// La route lit ici un vrai fichier, dans un dossier temporaire.

import { createReadStream, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const cache = vi.hoisted(() => ({ racine: "" }));

vi.mock("@/lib/tts/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tts/cache")>()),
  defaultCacheRoot: () => ({ root: cache.racine }),
}));
vi.mock("node:fs", async (importOriginal) => {
  const reel = await importOriginal<typeof import("node:fs")>();
  return { ...reel, createReadStream: vi.fn(reel.createReadStream) };
});

import { pathForHash } from "@/lib/tts/cache";
import { GET, HEAD } from "./route";

const PRESENT = "a".repeat(64);
const ABSENT = "b".repeat(64);
const CONTENU = Buffer.from("ID3 contenu audio d'essai, pas un vrai MP3");

const contexte = (hash: string) => ({ params: Promise.resolve({ hash }) });
const requete = (hash: string, method: "GET" | "HEAD") =>
  new Request(`http://test/api/tts/${hash}`, { method });

beforeAll(() => {
  cache.racine = mkdtempSync(join(tmpdir(), "tts-essai-"));
  const chemin = pathForHash({ root: cache.racine }, PRESENT);
  mkdirSync(dirname(chemin), { recursive: true });
  writeFileSync(chemin, CONTENU);
});
afterAll(() => {
  rmSync(cache.racine, { recursive: true, force: true });
});
beforeEach(() => {
  vi.mocked(createReadStream).mockClear();
});

describe("GET /api/tts/[hash]", () => {
  it("sert le fichier du cache", async () => {
    const res = await GET(requete(PRESENT, "GET"), contexte(PRESENT));

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    expect(res.headers.get("content-length")).toBe(String(CONTENU.length));
    expect(Buffer.from(await res.arrayBuffer())).toEqual(CONTENU);
    expect(createReadStream).toHaveBeenCalledTimes(1);
  });

  it("refuse un hash mal forme, et dit quand le fichier manque", async () => {
    const malForme = await GET(requete("../etc", "GET"), contexte("../etc"));
    expect(malForme.status).toBe(400);
    expect(await malForme.json()).toEqual({ error: "invalid_hash" });

    const absent = await GET(requete(ABSENT, "GET"), contexte(ABSENT));
    expect(absent.status).toBe(404);
    expect((await absent.json()).error).toBe("not_cached");
  });
});

describe("HEAD /api/tts/[hash]", () => {
  it("repond comme GET, sans corps et sans ouvrir le fichier", async () => {
    const get = await GET(requete(PRESENT, "GET"), contexte(PRESENT));
    await get.arrayBuffer();
    vi.mocked(createReadStream).mockClear();

    const head = await HEAD(requete(PRESENT, "HEAD"), contexte(PRESENT));

    expect(head.status).toBe(200);
    expect(Object.fromEntries(head.headers)).toEqual(
      Object.fromEntries(get.headers),
    );
    expect(head.body).toBeNull();
    // Une requete HEAD ne lit aucun corps : le fichier n'a pas a etre ouvert.
    expect(createReadStream).not.toHaveBeenCalled();
  });

  it("rend les memes refus que GET, sans corps", async () => {
    const malForme = await HEAD(requete("../etc", "HEAD"), contexte("../etc"));
    expect(malForme.status).toBe(400);
    expect(malForme.body).toBeNull();

    const absent = await HEAD(requete(ABSENT, "HEAD"), contexte(ABSENT));
    expect(absent.status).toBe(404);
    expect(absent.body).toBeNull();

    expect(createReadStream).not.toHaveBeenCalled();
  });
});
