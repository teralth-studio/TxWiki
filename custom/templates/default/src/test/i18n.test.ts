import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";

describe("translations", () => {
  it("returns the Spanish source string for Spanish", () => {
    expect(translate("es", "Cerrar sesión")).toBe("Cerrar sesión");
  });
  it("translates known strings", () => {
    expect(translate("en", "Cerrar sesión")).toBe("Sign out");
    expect(translate("de", "Cerrar sesión")).toBe("Abmelden");
  });
  it("falls back to English when a language lacks a string", () => {
    expect(translate("fr", "Llaves de acceso")).toBe("Passkeys");
  });
  it("falls back to Spanish when no translation exists at all", () => {
    expect(translate("en", "Texto sin traducir")).toBe("Texto sin traducir");
  });
  it("keeps the load-time wording with its number", () => {
    expect(translate("en", "Sitio cargado en {n}s", { n: "0.18" })).toBe("Site loaded in 0.18s");
  });
});
