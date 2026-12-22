export type AdjustPreset = 'none' | 'scan-whiten' | 'bw-doc' | 'vivid' | 'warm';

export interface AdjustSettings {
  preset: AdjustPreset;
  brightness: number; // -100 ~ 100
  contrast: number; // -100 ~ 100
  saturation: number; // -100 ~ 100
  sharpness: number; // 0 ~ 100
}

export const DEFAULT_ADJUST: AdjustSettings = {
  preset: 'none',
  brightness: 0,
  contrast: 0,
  saturation: 0,
  sharpness: 0,
};

export const ADJUST_PRESETS: Array<{
  id: AdjustPreset;
  label: string;
  desc: string;
  values: Omit<AdjustSettings, 'preset'>;
}> = [
  { id: 'none', label: '原图', desc: '不做调色', values: { brightness: 0, contrast: 0, saturation: 0, sharpness: 0 } },
  { id: 'scan-whiten', label: '扫描增白', desc: '提亮纸面去灰底', values: { brightness: 18, contrast: 32, saturation: -25, sharpness: 35 } },
  { id: 'bw-doc', label: '黑白打印', desc: '高对比省墨清晰', values: { brightness: 15, contrast: 58, saturation: -100, sharpness: 40 } },
  { id: 'vivid', label: '清晰增强', desc: '提升文字与细节', values: { brightness: 6, contrast: 18, saturation: 18, sharpness: 45 } },
  { id: 'warm', label: '柔和护眼', desc: '微暖复古色调', values: { brightness: 4, contrast: 8, saturation: -12, sharpness: 0 } },
];

export interface CropRect {
  x: number; // 0 ~ 1 normalized
  y: number; // 0 ~ 1 normalized
  w: number; // 0 ~ 1 normalized
  h: number; // 0 ~ 1 normalized
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function applyConvolutionSharpen(
  imageData: ImageData,
  amount: number, // 0 ~ 1
): void {
  if (amount <= 0.01) return;
  const { width, height, data } = imageData;
  const src = new Uint8ClampedArray(data);
  const strength = amount * 0.9; // gentle natural sharpen kernel

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      const top = idx - width * 4;
      const bot = idx + width * 4;
      const left = idx - 4;
      const right = idx + 4;

      for (let c = 0; c < 3; c++) {
        const center = src[idx + c];
        const neighbors = src[top + c] + src[bot + c] + src[left + c] + src[right + c];
        const laplacian = center * 4 - neighbors;
        data[idx + c] = clamp(center + laplacian * strength * 0.35, 0, 255);
      }
    }
  }
}

export function applyAdjustmentsToCanvas(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  settings: AdjustSettings,
): void {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  targetCanvas.width = w;
  targetCanvas.height = h;
  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const isDefault =
    settings.preset === 'none' &&
    settings.brightness === 0 &&
    settings.contrast === 0 &&
    settings.saturation === 0 &&
    settings.sharpness === 0;
  if (isDefault) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Precompute factors
  const brightOffset = (settings.brightness / 100) * 110;
  const cVal = settings.contrast * 2.55;
  const contrastFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));
  const satFactor = 1 + settings.saturation / 100;
  const isScanWhiten = settings.preset === 'scan-whiten';
  const isBwDoc = settings.preset === 'bw-doc';
  const isWarm = settings.preset === 'warm';

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    // Brightness & Contrast
    r = clamp(contrastFactor * (r + brightOffset - 128) + 128, 0, 255);
    g = clamp(contrastFactor * (g + brightOffset - 128) + 128, 0, 255);
    b = clamp(contrastFactor * (b + brightOffset - 128) + 128, 0, 255);

    // Saturation
    if (satFactor !== 1) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = clamp(gray + (r - gray) * satFactor, 0, 255);
      g = clamp(gray + (g - gray) * satFactor, 0, 255);
      b = clamp(gray + (b - gray) * satFactor, 0, 255);
    }

    // Special document preset curves (guaranteed monotonic, no overshoot)
    if (isScanWhiten) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum > 175) {
        const push = clamp((lum - 175) / 80, 0, 1);
        r += (255 - r) * push * 0.9;
        g += (255 - g) * push * 0.9;
        b += (255 - b) * push * 0.9;
      } else if (lum < 110) {
        r *= 0.88;
        g *= 0.88;
        b *= 0.88;
      }
    } else if (isBwDoc) {
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const docVal = lum > 170 ? 255 : lum < 95 ? 0 : (lum - 95) * (255 / 75);
      r = docVal;
      g = docVal;
      b = docVal;
    } else if (isWarm) {
      r += 10;
      g += 4;
      b -= 10;
    }

    d[i] = clamp(r, 0, 255);
    d[i + 1] = clamp(g, 0, 255);
    d[i + 2] = clamp(b, 0, 255);
  }

  if (settings.sharpness > 0) {
    applyConvolutionSharpen(imgData, settings.sharpness / 100);
  }

  ctx.putImageData(imgData, 0, 0);
}

export function createTransformedCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  rotation: number, // 0, 90, 180, 270
  flipH: boolean,
  flipV: boolean,
  maxSide = 1800,
): HTMLCanvasElement {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  const scale = Math.max(natW, natH) > maxSide ? maxSide / Math.max(natW, natH) : 1;
  const sw = Math.max(1, Math.round(natW * scale));
  const sh = Math.max(1, Math.round(natH * scale));

  const swap = rotation % 180 !== 0;
  const canvas = document.createElement('canvas');
  canvas.width = swap ? sh : sw;
  canvas.height = swap ? sw : sh;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(source, -sw / 2, -sh / 2, sw, sh);
  ctx.restore();

  return canvas;
}

export function paintMosaicAt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  cy: number,
  brushRadius: number,
  blockSize: number,
  baseSourceCanvas: HTMLCanvasElement,
): void {
  const left = Math.max(0, Math.floor((cx - brushRadius) / blockSize) * blockSize);
  const top = Math.max(0, Math.floor((cy - brushRadius) / blockSize) * blockSize);
  const right = Math.min(width, Math.ceil((cx + brushRadius) / blockSize) * blockSize);
  const bottom = Math.min(height, Math.ceil((cy + brushRadius) / blockSize) * blockSize);

  const bw = right - left;
  const bh = bottom - top;
  if (bw <= 0 || bh <= 0) return;

  // Sample average colors directly from the underlying adjusted base image so strokes never double-blur
  const baseCtx = baseSourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!baseCtx) return;
  const sampleData = baseCtx.getImageData(left, top, bw, bh).data;

  for (let by = 0; by < bh; by += blockSize) {
    for (let bx = 0; bx < bw; bx += blockSize) {
      const worldX = left + bx + blockSize / 2;
      const worldY = top + by + blockSize / 2;
      if (Math.hypot(worldX - cx, worldY - cy) > brushRadius + blockSize * 0.35) continue;

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      const cellW = Math.min(blockSize, bw - bx);
      const cellH = Math.min(blockSize, bh - by);

      for (let py = 0; py < cellH; py++) {
        for (let px = 0; px < cellW; px++) {
          const idx = ((by + py) * bw + (bx + px)) * 4;
          rSum += sampleData[idx];
          gSum += sampleData[idx + 1];
          bSum += sampleData[idx + 2];
          count++;
        }
      }

      if (count > 0) {
        ctx.fillStyle = `rgb(${Math.round(rSum / count)}, ${Math.round(gSum / count)}, ${Math.round(bSum / count)})`;
        ctx.fillRect(left + bx, top + by, cellW, cellH);
      }
    }
  }
}

export function cropCanvas(source: HTMLCanvasElement, crop: CropRect): HTMLCanvasElement {
  const sx = Math.round(clamp(crop.x, 0, 0.99) * source.width);
  const sy = Math.round(clamp(crop.y, 0, 0.99) * source.height);
  const sw = Math.max(10, Math.round(clamp(crop.w, 0.01, 1 - crop.x) * source.width));
  const sh = Math.max(10, Math.round(clamp(crop.h, 0.01, 1 - crop.y) * source.height));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return out;
}
