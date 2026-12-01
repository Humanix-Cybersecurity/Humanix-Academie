import { afterEach, describe, expect, it, vi } from "vitest";
import { loadConfigFromEnv } from "./api.js";

// La cle d'API part en en-tete vers HUMANIX_BASE_URL. Ces tests fixent que
// le serveur ne choisit jamais d'adresse a la place de la personne : sans
// URL ecrite par elle, il refuse de demarrer.
describe("loadConfigFromEnv", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rend la cle et l'URL quand les deux variables sont posees", () => {
    vi.stubEnv("HUMANIX_API_KEY", "hxa_test");
    vi.stubEnv("HUMANIX_BASE_URL", "https://humanix.example");
    expect(loadConfigFromEnv()).toEqual({
      apiKey: "hxa_test",
      baseUrl: "https://humanix.example",
    });
  });

  it("refuse de demarrer sans cle", () => {
    vi.stubEnv("HUMANIX_API_KEY", undefined);
    vi.stubEnv("HUMANIX_BASE_URL", "https://humanix.example");
    expect(() => loadConfigFromEnv()).toThrow(/HUMANIX_API_KEY non defini/);
  });

  it("refuse de demarrer sans URL : aucune adresse par defaut", () => {
    vi.stubEnv("HUMANIX_API_KEY", "hxa_test");
    vi.stubEnv("HUMANIX_BASE_URL", undefined);
    expect(() => loadConfigFromEnv()).toThrow(/HUMANIX_BASE_URL non defini/);
  });

  it("traite une URL vide comme une URL absente", () => {
    vi.stubEnv("HUMANIX_API_KEY", "hxa_test");
    vi.stubEnv("HUMANIX_BASE_URL", "");
    expect(() => loadConfigFromEnv()).toThrow(/HUMANIX_BASE_URL non defini/);
  });

  it("refuse une URL sans http(s)://", () => {
    vi.stubEnv("HUMANIX_API_KEY", "hxa_test");
    vi.stubEnv("HUMANIX_BASE_URL", "humanix.example");
    expect(() => loadConfigFromEnv()).toThrow(/doit commencer par http/);
  });
});
