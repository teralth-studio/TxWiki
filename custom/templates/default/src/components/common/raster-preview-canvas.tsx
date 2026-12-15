import { useEffect, useRef } from "react";

export function RasterPreviewCanvas({ bitmap, alt, className }: {
  bitmap: ImageBitmap;
  alt: string;
  className: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return () => {
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [bitmap]);
  return <canvas ref={ref} role="img" aria-label={alt} className={className} />;
}
