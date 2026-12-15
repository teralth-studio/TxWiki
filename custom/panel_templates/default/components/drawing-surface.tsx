import { useEffect, useState, type RefObject } from "react";
import { useAdmin } from "@/lib/admin/prefs";

export function DrawingSurface({ surface, source, color, thickness, busy, onDraw, onStroke }: {
  surface: RefObject<HTMLCanvasElement | null>;
  source?: string;
  color?: string;
  thickness?: string;
  busy?: boolean;
  onDraw?: () => void;
  onStroke?: (canvas: HTMLCanvasElement) => void;
}) {
  const { t } = useAdmin();
  const [loading, setLoading] = useState(Boolean(source));
  useEffect(() => {
    const canvas=surface.current;
    if (!canvas || !source?.startsWith("/media/")) {
      setLoading(false);
      return;
    }
    const image = new Image();
    setLoading(true);
    image.onload = () => {
      const context = canvas.getContext("2d");
      context?.clearRect(0,0,canvas.width,canvas.height);
      context?.drawImage(image,0,0,canvas.width,canvas.height);
      setLoading(false);
    };
    image.onerror = () => setLoading(false);
    image.src = source;
    return () => { image.onload = null; image.onerror = null; };
  }, [surface, source]);

  function draw(canvas: HTMLCanvasElement, x: number, y: number) {
    const context = canvas.getContext("2d");
    if (!context) return;
    const bounds = canvas.getBoundingClientRect();
    context.fillStyle = color || getComputedStyle(canvas).color;
    context.beginPath();
    const radius = Math.max(1, Math.min(50, Number(thickness) || 3));
    context.arc((x-bounds.left)*canvas.width/bounds.width,(y-bounds.top)*canvas.height/bounds.height,radius,0,2*Math.PI);
    context.fill();
    onDraw?.();
  }
  return <canvas ref={surface} width={640} height={220} className="admin-drawing-surface"
    aria-label={t("Dibujo a mano alzada")} aria-busy={loading || busy}
    onPointerDown={event=>{
      if (busy || loading || event.button!==0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      draw(event.currentTarget,event.clientX,event.clientY);
    }}
    onPointerMove={event=>{
      if(!busy&&!loading&&event.currentTarget.hasPointerCapture(event.pointerId)) draw(event.currentTarget,event.clientX,event.clientY);
    }}
    onPointerUp={event=>{
      if(event.currentTarget.hasPointerCapture(event.pointerId)) onStroke?.(event.currentTarget);
    }}/>;
}
