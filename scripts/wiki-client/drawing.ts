const shapeTypes = ["line", "arrow", "rectangle", "ellipse", "text"] as const;
export type DrawingShape = {
  type: (typeof shapeTypes)[number];
  x: number; y: number; toX: number; toY: number; text?: string;
};
export type Drawing = { width: number; height: number; shapes: DrawingShape[] };

export function decodeDrawing(value: string): Drawing | undefined {
  if (value.length > 18000) return;
  try {
    const { width, height, shapes } = JSON.parse(value);
    const dimension = (size: number) => Number.isInteger(size) && size >= 100 && size <= 1024;
    if (!dimension(width) || !dimension(height) || !Array.isArray(shapes) || shapes.length > 100) return;
    const valid = shapes.every(item => item && shapeTypes.includes(item.type) &&
      [item.x, item.toX].every(x => Number.isInteger(x) && x >= 0 && x <= width) &&
      [item.y, item.toY].every(y => Number.isInteger(y) && y >= 0 && y <= height) &&
      (item.type !== "text" || typeof item.text === "string" && item.text.length <= 100));
    if (valid) return { width, height, shapes };
  } catch {}
  return undefined;
}

export function paintDrawing(canvas: HTMLCanvasElement, drawing: Drawing, ink: string) {
  canvas.width = drawing.width;
  canvas.height = drawing.height;
  const brush = canvas.getContext("2d");
  if (!brush) return;
  brush.strokeStyle = ink;
  brush.fillStyle = ink;
  brush.lineWidth = 2;
  brush.lineCap = "round";
  brush.font = "16px sans-serif";
  for (const { type, x, y, toX, toY, text } of drawing.shapes) {
    const dx = toX - x;
    const dy = toY - y;
    if (type === "text") {
      brush.fillText(text || "", x, y);
      continue;
    }
    brush.beginPath();
    if (type === "rectangle") brush.rect(x, y, dx, dy);
    else if (type === "ellipse") brush.ellipse(x + dx / 2, y + dy / 2, Math.abs(dx / 2), Math.abs(dy / 2), 0, 0, Math.PI * 2);
    else {
      brush.moveTo(x, y);
      brush.lineTo(toX, toY);
      if (type === "arrow") {
        const angle = Math.atan2(dy, dx);
        for (const side of [-1, 1]) {
          brush.moveTo(toX, toY);
          brush.lineTo(toX - Math.cos(angle + side * Math.PI / 6) * 12, toY - Math.sin(angle + side * Math.PI / 6) * 12);
        }
      }
    }
    brush.stroke();
  }
}
