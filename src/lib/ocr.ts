"use client";

/** A piece of text found on the plan image (centre + height in stored-image pixels). */
export interface OcrLine {
  text: string;
  x: number;
  y: number;
  h: number;
  confidence: number;
}

type Worker = Awaited<ReturnType<typeof import("tesseract.js")["createWorker"]>>;

/**
 * Free, in-browser OCR (Tesseract) for room names and written sizes like "BEDROOM 12'-6" x 11'".
 * Runs in a web worker. Language data (~2 MB) downloads once and is cached by the browser.
 *
 * @param source  the original image (File / URL) – sharper than the compressed copy we store
 * @param width   width of the stored image; returned coordinates use that pixel grid
 */
export async function readPlanText(source: Blob | string, width: number, timeoutMs = 90000): Promise<OcrLine[]> {
  const { createWorker, PSM } = await import("tesseract.js");
  const url = typeof source === "string" ? source : URL.createObjectURL(source);
  const worker = await createWorker("eng");
  const work = (async () => {
    // Sparse text: labels are scattered across a drawing, not in paragraphs.
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
    const img = new Image();
    img.src = url;
    await img.decode();
    // Two passes at different sizes – each tends to catch labels the other misses.
    const all: OcrLine[] = [];
    // Small images get a second, enlarged pass; big ones are already sharp enough.
    const widths = [Math.min(width, 2000)];
    if (width * 2 <= 2800) widths.push(width * 2);
    for (const w of widths) {
      const canvas = render(img, w);
      if (!canvas) continue;
      all.push(...(await recognize(worker, canvas, canvas.width / width)));
    }
    return dedupe(all);
  })();
  const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("OCR timed out")), timeoutMs));
  try {
    return await Promise.race([work, timeout]);
  } finally {
    void worker.terminate();
    if (typeof source !== "string") URL.revokeObjectURL(url);
  }
}

function render(img: HTMLImageElement, w: number): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = Math.round((img.naturalHeight / img.naturalWidth) * w);
  const g = c.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#fff"; // transparent PNGs → white paper
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = "high";
  g.filter = "grayscale(1)";
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

async function recognize(worker: Worker, canvas: HTMLCanvasElement, factor: number): Promise<OcrLine[]> {
  const { data } = await worker.recognize(canvas, {}, { blocks: true });
  const out: OcrLine[] = [];
  for (const b of data.blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        // Labels of neighbouring rooms often share a baseline ("BEDROOM   KITCHEN"):
        // split wherever the gap between words is much wider than a space.
        const lh = l.bbox.y1 - l.bbox.y0;
        let group: typeof l.words = [];
        const flush = () => {
          if (!group.length) return;
          const text = group.map((w) => w.text).join(" ").replace(/\s+/g, " ").trim();
          const conf = group.reduce((s, w) => s + w.confidence, 0) / group.length;
          const x0 = Math.min(...group.map((w) => w.bbox.x0));
          const x1 = Math.max(...group.map((w) => w.bbox.x1));
          const y0 = Math.min(...group.map((w) => w.bbox.y0));
          const y1 = Math.max(...group.map((w) => w.bbox.y1));
          if (text && conf >= 15)
            out.push({ text, x: (x0 + x1) / 2 / factor, y: (y0 + y1) / 2 / factor, h: (y1 - y0) / factor, confidence: conf });
          group = [];
        };
        for (const w of l.words) {
          const prev = group[group.length - 1];
          if (prev && w.bbox.x0 - prev.bbox.x1 > lh * 1.5) flush();
          group.push(w);
        }
        flush();
      }
  return out;
}

/** Same label read by both passes → keep the more confident reading. */
function dedupe(lines: OcrLine[]): OcrLine[] {
  const sorted = [...lines].sort((a, b) => b.confidence - a.confidence);
  const kept: OcrLine[] = [];
  for (const l of sorted) {
    const tol = Math.max(l.h, 8) * 0.8;
    if (!kept.some((k) => Math.abs(k.x - l.x) < tol * 3 && Math.abs(k.y - l.y) < tol)) kept.push(l);
  }
  return kept;
}
