import { useEffect, useState } from "react";

export const profileImageTypes = "image/png,image/jpeg,image/webp";
const rasterTypes = new Set(profileImageTypes.split(","));

export function useRasterPreview(file: File | null | undefined, maxBytes: number) {
  const [preview, setPreview] = useState<{ file: File; src: string }>();
  useEffect(() => {
    setPreview(undefined);
    if (!file || !rasterTypes.has(file.type) || file.size === 0 || file.size > maxBytes) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== "string") return;
      const separator = reader.result.indexOf(",");
      if (separator < 0) return;
      const bytes = encodeURIComponent(reader.result.slice(separator + 1));
      setPreview({ file, src: `data:${file.type};base64,${bytes}` });
    };
    reader.readAsDataURL(file);
    return () => {
      reader.onload = null;
      if (reader.readyState === FileReader.LOADING) reader.abort();
    };
  }, [file, maxBytes]);
  return preview && preview.file === file ? preview.src : undefined;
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
