import { createDoc, layerBounds, type EditorDoc, type GuideLine } from "./editor.ts";
import { cropPixels } from "./document.ts";

/** The same renderer paints the editor and its exports. Overlays are opt-in and never saved. */
export function paintCanvix(canvas: HTMLCanvasElement, image: CanvasImageSource, doc: EditorDoc,
  selectedId: string | null = null, guides: GuideLine[] = []): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvix canvas unavailable");
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const { brightness, contrast, saturation } = doc.retouch;
  ctx.save();
  if (doc.crop) { const box = cropPixels(doc.crop, doc.width, doc.height); ctx.beginPath(); ctx.rect(box.x, box.y, box.width, box.height); ctx.clip(); }
  ctx.filter = `brightness(${1 + brightness / 100}) contrast(${1 + contrast / 100}) saturate(${1 + saturation / 100})`;
  ctx.drawImage(image, 0, 0, doc.width, doc.height);
  ctx.restore();
  ctx.filter = "none";
  ctx.textBaseline = "top";
  ctx.lineWidth = Math.max(1, doc.width / 800);
  ctx.strokeStyle = "#e91e63";
  for (const layer of doc.layers) {
    ctx.font = `600 ${layer.fontSize}px system-ui, sans-serif`;
    ctx.fillStyle = layer.color;
    ctx.fillText(layer.text, layer.x, layer.y);
    if (layer.id === selectedId) {
      const b = layerBounds(layer);
      ctx.strokeRect(b.x, b.y, b.width, b.height);
    }
  }
  ctx.setLineDash([6, 4]);
  for (const guide of guides) {
    ctx.beginPath();
    if (guide.axis === "x") { ctx.moveTo(guide.position, 0); ctx.lineTo(guide.position, doc.height); }
    else { ctx.moveTo(0, guide.position); ctx.lineTo(doc.width, guide.position); }
    ctx.stroke();
  }
  ctx.restore();
}

/** A separate canvas: saving cannot capture a selection or race with a pointer redraw. */
export function canvixPng(image: HTMLImageElement, doc?: EditorDoc): Promise<Blob> {
  const scale = Math.min(1, 4096 / Math.max(image.naturalWidth, image.naturalHeight));
  const drawing = doc ?? createDoc(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
  const canvas = document.createElement("canvas");
  canvas.width = drawing.width; canvas.height = drawing.height;
  paintCanvix(canvas, image, drawing);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Canvix PNG unavailable")), "image/png"));
}
