import { useEffect, useState } from "react";

export const profileImageTypes = "image/png,image/jpeg,image/webp";
const rasterTypes = new Set(profileImageTypes.split(","));

export type RasterPreview = { status: "ready"; bitmap: ImageBitmap } | { status: "error" };

export function useRasterPreview(file: File | null | undefined, maxBytes: number, onError?: () => void) {
  const [preview, setPreview] = useState<{ file: File; result: RasterPreview }>();
  useEffect(() => {
    setPreview(undefined);
    if (!file || !rasterTypes.has(file.type) || file.size === 0 || file.size > maxBytes) return;
    let active = true;
    let bitmap: ImageBitmap | undefined;
    void createImageBitmap(file).then(decoded => {
      if (!active) {
        decoded.close();
        return;
      }
      bitmap = decoded;
      setPreview({ file, result: { status: "ready", bitmap: decoded } });
    }, () => {
      if (active) {
        setPreview({ file, result: { status: "error" } });
        onError?.();
      }
    });
    return () => {
      active = false;
      bitmap?.close();
    };
  }, [file, maxBytes, onError]);
  return preview && preview.file === file ? preview.result : undefined;
}

export function profileBannerUrl(value: string | undefined, version: number) {
  const userId = value?.match(/^\/api\/users\/([1-9]\d{0,14})\/banner$/)?.[1];
  return userId ? `/api/users/${encodeURIComponent(userId)}/banner?v=${version}` : undefined;
}

export function biographyImageUrl(value: unknown) {
  if (typeof value !== "string") return undefined;
  const [, userId, imageId] = value.match(/^\/api\/users\/([1-9]\d{0,14})\/images\/([a-f0-9]{32})$/) ?? [];
  return userId && imageId ? `/api/users/${encodeURIComponent(userId)}/images/${encodeURIComponent(imageId)}` : undefined;
}
