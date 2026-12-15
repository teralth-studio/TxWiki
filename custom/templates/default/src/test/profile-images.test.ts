import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRasterPreview } from "@/lib/profile-images";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("raster image previews", () => {
  it("decodes accepted uploads to a bitmap and releases it on unmount", async () => {
    const bitmap = { width: 10, height: 10, close: vi.fn() } as ImageBitmap;
    vi.stubGlobal("createImageBitmap", vi.fn().mockResolvedValue(bitmap));
    const file = new File(["image"], "avatar.png", { type: "image/png" });
    const { result, unmount } = renderHook(() => useRasterPreview(file, 1024));

    await waitFor(() => expect(result.current?.status).toBe("ready"));
    expect(result.current).toEqual({ status: "ready", bitmap });
    unmount();
    expect(bitmap.close).toHaveBeenCalledOnce();
  });

  it("does not decode non-raster uploads", () => {
    const createImageBitmap = vi.fn();
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const file = new File(["<svg/>"], "avatar.svg", { type: "image/svg+xml" });
    const { result } = renderHook(() => useRasterPreview(file, 1024));

    expect(result.current).toBeUndefined();
    expect(createImageBitmap).not.toHaveBeenCalled();
  });
});
