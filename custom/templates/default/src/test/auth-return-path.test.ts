import { describe, expect, it } from "vitest";
import { authReturnPath } from "@/components/auth/return-path";

describe("authentication return paths", () => {
  const origin = "https://txwiki.example";

  it("preserves same-origin destinations, including wiki pages and query strings", () => {
    expect(authReturnPath("/", origin)).toBe("/");
    expect(authReturnPath("/admin/updates/progress", origin)).toBe("/admin/updates/progress");
    expect(authReturnPath("/space/page?tab=history#latest", origin)).toBe("/space/page?tab=history#latest");
  });

  it("rejects external, malformed, and non-page destinations", () => {
    expect(authReturnPath(null, origin)).toBe("/");
    expect(authReturnPath("https://attacker.example", origin)).toBe("/");
    expect(authReturnPath("//attacker.example", origin)).toBe("/");
    expect(authReturnPath("/\\attacker.example", origin)).toBe("/");
    expect(authReturnPath("/api/auth", origin)).toBe("/");
    expect(authReturnPath("/wiki-assets/app.js", origin)).toBe("/");
  });
});
