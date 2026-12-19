export type Point = { x: number; y: number };
export type Stroke = { type: "pen" | "erase"; points: Point[]; width: number; color: string };
export type Change =
  | Stroke
  | { type: "comment"; point: Point; text: string }
  | { type: "resize"; width: number; height: number }
  | { type: "replace"; image: HTMLImageElement };

export async function loadImage(src: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = src;
  await img.decode();
  if (img.naturalWidth * img.naturalHeight > 8192 ** 2) throw new Error("Image is too large.");
  return img;
}

// The strokes use relative coordinates so zoom, rotation and resizing preserve their positions.
export function paint(ctx: CanvasRenderingContext2D, line: Stroke, from = 0) {
  const { width, height } = ctx.canvas;
  const first = line.points[from];
  ctx.save();
  ctx.globalCompositeOperation = line.type === "erase" ? "destination-out" : "source-over";
  ctx.lineWidth = line.width * width;
  ctx.lineJoin = ctx.lineCap = "round";
  ctx.strokeStyle = line.color;
  ctx.beginPath();
  ctx.moveTo(first.x * width, first.y * height);
  for (let i = from; i < line.points.length; i++) {
    ctx.lineTo(line.points[i].x * width, line.points[i].y * height);
  }
  ctx.stroke();
  ctx.restore();
}

export function renderImage(canvas: HTMLCanvasElement, original: HTMLImageElement, changes: Change[]) {
  let base = original;
  let width = base.naturalWidth;
  let height = base.naturalHeight;
  let start = 0;
  changes.forEach((op, index) => {
    if (op.type === "replace") {
      base = op.image;
      width = base.naturalWidth;
      height = base.naturalHeight;
      start = index + 1;
    } else if (op.type === "resize") {
      width = op.width;
      height = op.height;
    }
  });
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(base, 0, 0, width, height);
  for (const op of changes.slice(start)) {
    if (op.type === "pen" || op.type === "erase") paint(ctx, op);
    if (op.type !== "comment") continue;
    const size = Math.min(width / 24, height / 12);
    ctx.font = "500 " + size + "px sans-serif";
    const w = Math.min(width, ctx.measureText(op.text).width + size);
    const h = size * 1.8;
    const x = Math.max(0, Math.min(op.point.x * width - w / 2, width - w));
    const y = Math.max(0, Math.min(op.point.y * height - h / 2, height - h));
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, size * 0.38);
    ctx.fillStyle = "#10131eee";
    ctx.fill();
    ctx.fillStyle = "white";
    ctx.textBaseline = "middle";
    ctx.fillText(op.text, x + size / 2, y + h / 2, w - size);
  }
  return { width, height };
}

export function canvasBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not export this image.")), "image/png")
  );
}

const MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export async function downloadImage(source: string | Blob) {
  const blob = typeof source === "string" ? await fetch(source).then((response) => {
    if (!response.ok) throw new Error("Image unavailable");
    return response.blob();
  }) : source;
  const mime = blob.type.split(";")[0].trim().toLowerCase();
  const extension = MIME_EXTENSIONS[mime]
    ?? (mime === "" || mime === "application/octet-stream"
      ? (typeof source === "string" && /\.(jpe?g|png|webp)(?:[?#]|$)/i.exec(source)?.[1]?.toLowerCase().replace("jpeg", "jpg")) || "png"
      : undefined);
  if (!extension) throw new Error("Unknown image format");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "aisod-image." + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
