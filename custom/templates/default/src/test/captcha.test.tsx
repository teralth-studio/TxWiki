import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CaptchaWidget, useCaptcha } from "@/components/auth/captcha";

vi.mock("@/data/site", () => ({
  useSite: () => ({
    captcha: {
      enabled: true,
      provider: "turnstile",
      variant: "managed",
      siteKey: "test-site-key",
    },
  }),
}));

vi.mock("@/lib/prefs", () => ({
  useT: () => (value: string) => value,
}));

function CaptchaHarness() {
  const captcha = useCaptcha();
  return <CaptchaWidget captcha={captcha} attempt={0} />;
}

describe("Turnstile widget", () => {
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, "turnstile");
  });

  it("renders without calling turnstile.ready", async () => {
    const api = {
      ready: vi.fn((callback: () => void) => callback()),
      render: vi.fn(() => "widget-id"),
      remove: vi.fn(),
    };
    Object.defineProperty(window, "turnstile", { configurable: true, value: api });

    const { container } = render(<CaptchaHarness />);

    await waitFor(() => expect(api.render).toHaveBeenCalledOnce());

    expect(api.ready).not.toHaveBeenCalled();
    expect(api.render).toHaveBeenCalledWith(
      container.firstElementChild?.firstElementChild,
      expect.objectContaining({ sitekey: "test-site-key" }),
    );
    expect(container.firstElementChild).toHaveClass("justify-center");
  });
});
