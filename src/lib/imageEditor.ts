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

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function samplePixelHex(canvas: HTMLCanvasElement, x: number, y: number): string {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#ffffff';
  const radius = 1;
  const sx = clamp(Math.floor(x - radius), 0, canvas.width - 1);
  const sy = clamp(Math.floor(y - radius), 0, canvas.height - 1);
  const sw = Math.min(canvas.width - sx, radius * 2 + 1);
  const sh = Math.min(canvas.height - sy, radius * 2 + 1);
  const data = ctx.getImageData(sx, sy, sw, sh).data;
  let r = 0;
  let g = 0;
  let b = 0;
  const n = Math.max(1, sw * sh);
  for (let i = 0; i < data.length; i += 4) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return rgbToHex(r / n, g / n, b / n);
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Samples the ring of pixels around a rectangle to robustly detect the paper/background color
 * for seamless typo-cover patching (works on gray scans, cream paper, or colored headers).
 */
export function sampleRegionColors(
  canvas: HTMLCanvasElement,
  rect: { x: number; y: number; w: number; h: number },
): { bgColor: string; inkColor: string } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { bgColor: '#ffffff', inkColor: '#0f172a' };

  const pad = 4;
  const left = clamp(Math.floor(rect.x - pad), 0, canvas.width - 1);
  const top = clamp(Math.floor(rect.y - pad), 0, canvas.height - 1);
  const right = clamp(Math.ceil(rect.x + rect.w + pad), left + 1, canvas.width);
  const bottom = clamp(Math.ceil(rect.y + rect.h + pad), top + 1, canvas.height);
  const bw = right - left;
  const bh = bottom - top;
  const data = ctx.getImageData(left, top, bw, bh).data;

  const br: number[] = [];
  const bg: number[] = [];
  const bb: number[] = [];

  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const onBorder = x < 3 || x >= bw - 3 || y < 3 || y >= bh - 3;
      if (!onBorder) continue;
      const idx = (y * bw + x) * 4;
      br.push(data[idx]);
      bg.push(data[idx + 1]);
      bb.push(data[idx + 2]);
    }
  }

  const bgR = median(br);
  const bgG = median(bg);
  const bgB = median(bb);
  const bgColor = rgbToHex(bgR, bgG, bgB);

  // Detect ink color by picking the strongest-contrast pixels inside the box
  const candidates: Array<{ dist: number; r: number; g: number; b: number }> = [];
  for (let y = 3; y < bh - 3; y++) {
    for (let x = 3; x < bw - 3; x++) {
      const idx = (y * bw + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
      if (dist > 42) {
        candidates.push({ dist, r, g, b });
      }
    }
  }

  if (candidates.length === 0) {
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
    return { bgColor, inkColor: bgLum > 140 ? '#0f172a' : '#ffffff' };
  }

  candidates.sort((a, b) => b.dist - a.dist);
  const topN = candidates.slice(0, Math.max(8, Math.floor(candidates.length * 0.25)));
  const inkR = topN.reduce((s, c) => s + c.r, 0) / topN.length;
  const inkG = topN.reduce((s, c) => s + c.g, 0) / topN.length;
  const inkB = topN.reduce((s, c) => s + c.b, 0) / topN.length;
  return { bgColor, inkColor: rgbToHex(inkR, inkG, inkB) };
}

export type FontPresetId = 'sans' | 'serif' | 'kaiti' | 'mono';

export const FONT_PRESETS: Array<{ id: FontPresetId; label: string; css: string }> = [
  {
    id: 'sans',
    label: '黑体',
    css: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
  },
  {
    id: 'serif',
    label: '宋体',
    css: '"Songti SC", "STSong", "SimSun", "Noto Serif CJK SC", serif',
  },
  {
    id: 'kaiti',
    label: '楷体',
    css: '"Kaiti SC", "STKaiti", "KaiTi", "FangSong", serif',
  },
  {
    id: 'mono',
    label: '等宽',
    css: '"JetBrains Mono", "SFMono-Regular", Consolas, monospace',
  },
];

export interface TextLayerItem {
  id: string;
  text: string;
  x: number; // left normalized 0..1 relative to canvas width
  y: number; // top normalized 0..1 relative to canvas height
  fontSize: number; // canvas pixel size
  color: string;
  bgColor: string | null; // optional background fill behind the text
  fontId: FontPresetId;
  bold: boolean;
  letterSpacing: number; // canvas px
  opacity: number; // 0.1 ~ 1
}

export function measureTextLayerBounds(
  ctx: CanvasRenderingContext2D,
  layer: TextLayerItem,
  canvasW: number,
  canvasH: number,
): { x: number; y: number; w: number; h: number; lineHeight: number; lines: string[] } {
  const font = FONT_PRESETS.find((f) => f.id === layer.fontId)?.css ?? FONT_PRESETS[0].css;
  const fs = Math.max(8, layer.fontSize);
  const lineHeight = fs * 1.28;
  const lines = (layer.text || ' ').split('\n');

  ctx.save();
  ctx.font = `${layer.bold ? '700' : '400'} ${fs}px ${font}`;
  let maxW = fs;
  for (const line of lines) {
    const baseW = ctx.measureText(line).width;
    const extraSpacing = Math.max(0, line.length - 1) * layer.letterSpacing;
    maxW = Math.max(maxW, baseW + extraSpacing);
  }
  ctx.restore();

  const totalH = Math.max(lineHeight, lines.length * lineHeight);
  return {
    x: layer.x * canvasW,
    y: layer.y * canvasH,
    w: maxW,
    h: totalH,
    lineHeight,
    lines,
  };
}

export function drawTextLayersOnContext(
  ctx: CanvasRenderingContext2D,
  layers: TextLayerItem[],
  canvasW: number,
  canvasH: number,
): void {
  for (const layer of layers) {
    if (!layer.text) continue;
    const font = FONT_PRESETS.find((f) => f.id === layer.fontId)?.css ?? FONT_PRESETS[0].css;
    const bounds = measureTextLayerBounds(ctx, layer, canvasW, canvasH);

    ctx.save();
    ctx.globalAlpha = clamp(layer.opacity, 0.05, 1);

    if (layer.bgColor) {
      const padX = Math.max(3, layer.fontSize * 0.14);
      const padY = Math.max(2, layer.fontSize * 0.1);
      ctx.fillStyle = layer.bgColor;
      ctx.fillRect(bounds.x - padX, bounds.y - padY, bounds.w + padX * 2, bounds.h + padY * 2);
    }

    ctx.font = `${layer.bold ? '700' : '400'} ${Math.max(8, layer.fontSize)}px ${font}`;
    ctx.fillStyle = layer.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    bounds.lines.forEach((line, lineIdx) => {
      const y = bounds.y + lineIdx * bounds.lineHeight + layer.fontSize * 0.12;
      if (Math.abs(layer.letterSpacing) < 0.1) {
        ctx.fillText(line, bounds.x, y);
      } else {
        // Manual per-char spacing works uniformly across all browsers
        let cursorX = bounds.x;
        for (const ch of line) {
          ctx.fillText(ch, cursorX, y);
          cursorX += ctx.measureText(ch).width + layer.letterSpacing;
        }
      }
    });

    ctx.restore();
  }
}
