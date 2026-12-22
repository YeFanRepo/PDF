export interface Point2D {
  x: number; // normalized 0 ~ 1
  y: number; // normalized 0 ~ 1
}

/**
 * Quad corners in clockwise order: [topLeft, topRight, bottomRight, bottomLeft]
 */
export type QuadCorners = [Point2D, Point2D, Point2D, Point2D];

export type ScanFilter = 'magic' | 'bw' | 'gray' | 'original';

export const DEFAULT_SCAN_CORNERS: QuadCorners = [
  { x: 0.08, y: 0.08 },
  { x: 0.92, y: 0.08 },
  { x: 0.92, y: 0.92 },
  { x: 0.08, y: 0.92 },
];

export const SCAN_FILTERS: Array<{ id: ScanFilter; label: string; desc: string }> = [
  { id: 'magic', label: '智能增白', desc: '去阴影提亮纸面' },
  { id: 'bw', label: '黑白扫描', desc: '高对比省墨打印' },
  { id: 'gray', label: '高清灰度', desc: '去彩保留层次' },
  { id: 'original', label: '原图色彩', desc: '仅做拉正裁剪' },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Solves an 8x8 linear system A * x = b using Gaussian elimination with partial pivoting.
 */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(M[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (pivotRow !== col) {
      [M[col], M[pivotRow]] = [M[pivotRow], M[col]];
    }

    const pivot = M[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = M[r][col] / pivot;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = M[r][n];
    for (let c = r + 1; c < n; c++) {
      sum -= M[r][c] * x[c];
    }
    x[r] = sum / M[r][r];
  }
  return x;
}

/**
 * Computes the 3x3 Homography matrix H mapping destination rect points (u, v)
 * back to source image pixel coordinates (sx, sy) for inverse perspective warping.
 */
function computeInverseHomography(
  dstW: number,
  dstH: number,
  srcCornersPx: [Point2D, Point2D, Point2D, Point2D],
): number[] | null {
  const dstPts: [Point2D, Point2D, Point2D, Point2D] = [
    { x: 0, y: 0 },
    { x: dstW, y: 0 },
    { x: dstW, y: dstH },
    { x: 0, y: dstH },
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcCornersPx[i].x;
    const y = srcCornersPx[i].y;
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const h = solve8x8(A, b);
  if (!h) return null;
  return [...h, 1];
}

/**
 * Checks whether a 4-point quad is roughly valid/convex (non-degenerate area).
 */
export function isValidQuad(corners: QuadCorners): boolean {
  const area = (p0: Point2D, p1: Point2D, p2: Point2D) =>
    (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
  const c0 = area(corners[0], corners[1], corners[2]);
  const c1 = area(corners[1], corners[2], corners[3]);
  const c2 = area(corners[2], corners[3], corners[0]);
  const c3 = area(corners[3], corners[0], corners[1]);
  const allPos = c0 > 0.002 && c1 > 0.002 && c2 > 0.002 && c3 > 0.002;
  const allNeg = c0 < -0.002 && c1 < -0.002 && c2 < -0.002 && c3 < -0.002;
  return allPos || allNeg;
}

/**
 * Lightweight automatic paper-corner estimator using contrast-border luminance scan.
 * Safely falls back to DEFAULT_SCAN_CORNERS if the scene is cluttered or low contrast.
 */
export function estimateDocumentCorners(img: HTMLImageElement | HTMLCanvasElement): QuadCorners {
  const sampleW = 160;
  const natW = img instanceof HTMLImageElement ? img.naturalWidth : img.width;
  const natH = img instanceof HTMLImageElement ? img.naturalHeight : img.height;
  const sampleH = Math.max(60, Math.round((natH / Math.max(1, natW)) * sampleW));

  const c = document.createElement('canvas');
  c.width = sampleW;
  c.height = sampleH;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return DEFAULT_SCAN_CORNERS;

  ctx.drawImage(img, 0, 0, sampleW, sampleH);
  const { data } = ctx.getImageData(0, 0, sampleW, sampleH);

  // Estimate border background luminance vs center document luminance
  let borderSum = 0;
  let borderN = 0;
  let centerSum = 0;
  let centerN = 0;
  for (let y = 0; y < sampleH; y++) {
    for (let x = 0; x < sampleW; x++) {
      const idx = (y * sampleW + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const isBorder = x < 6 || x >= sampleW - 6 || y < 6 || y >= sampleH - 6;
      const isCenter =
        x > sampleW * 0.3 && x < sampleW * 0.7 && y > sampleH * 0.3 && y < sampleH * 0.7;
      if (isBorder) {
        borderSum += lum;
        borderN++;
      } else if (isCenter) {
        centerSum += lum;
        centerN++;
      }
    }
  }

  const borderAvg = borderSum / Math.max(1, borderN);
  const centerAvg = centerSum / Math.max(1, centerN);

  // Only attempt auto-detection when paper is noticeably brighter than desk background
  if (centerAvg - borderAvg < 22) {
    return DEFAULT_SCAN_CORNERS;
  }

  const threshold = borderAvg + (centerAvg - borderAvg) * 0.45;
  let tl: Point2D | null = null;
  let tr: Point2D | null = null;
  let br: Point2D | null = null;
  let bl: Point2D | null = null;

  let minSum = Infinity;
  let maxSum = -Infinity;
  let minDiff = Infinity;
  let maxDiff = -Infinity;

  for (let y = 2; y < sampleH - 2; y++) {
    for (let x = 2; x < sampleW - 2; x++) {
      const idx = (y * sampleW + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < threshold) continue;

      const s = x + y;
      const d = x - y;
      if (s < minSum) {
        minSum = s;
        tl = { x: x / sampleW, y: y / sampleH };
      }
      if (s > maxSum) {
        maxSum = s;
        br = { x: x / sampleW, y: y / sampleH };
      }
      if (d > maxDiff) {
        maxDiff = d;
        tr = { x: x / sampleW, y: y / sampleH };
      }
      if (d < minDiff) {
        minDiff = d;
        bl = { x: x / sampleW, y: y / sampleH };
      }
    }
  }

  if (tl && tr && br && bl) {
    const quad: QuadCorners = [tl, tr, br, bl];
    if (isValidQuad(quad)) return quad;
  }
  return DEFAULT_SCAN_CORNERS;
}

/**
 * Estimates uneven lighting / shadow map via downsampled box blur, then divides
 * to whiten gray paper shadows cleanly while keeping ink & stamps crisp.
 */
function applyScanFilter(canvas: HTMLCanvasElement, filter: ScanFilter): void {
  if (filter === 'original') return;

  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Estimate low-frequency illumination background map
  const bgW = Math.min(72, Math.max(16, Math.round(w / 16)));
  const bgH = Math.min(96, Math.max(16, Math.round(h / 16)));
  const small = document.createElement('canvas');
  small.width = bgW;
  small.height = bgH;
  const sCtx = small.getContext('2d', { willReadFrequently: true });
  if (!sCtx) return;

  sCtx.drawImage(canvas, 0, 0, bgW, bgH);
  const sData = sCtx.getImageData(0, 0, bgW, bgH);

  // Soft 5x5 max-biased box pass to ignore dark text strokes in lighting estimation
  const est = new Float32Array(bgW * bgH);
  for (let y = 0; y < bgH; y++) {
    for (let x = 0; x < bgW; x++) {
      let localMax = 0;
      let sum = 0;
      let n = 0;
      for (let ky = -3; ky <= 3; ky++) {
        const ny = clamp(y + ky, 0, bgH - 1);
        for (let kx = -3; kx <= 3; kx++) {
          const nx = clamp(x + kx, 0, bgW - 1);
          const idx = (ny * bgW + nx) * 4;
          const lum = 0.299 * sData.data[idx] + 0.587 * sData.data[idx + 1] + 0.114 * sData.data[idx + 2];
          if (lum > localMax) localMax = lum;
          sum += lum;
          n++;
        }
      }
      // Blend local peak & average so paper background is tracked without dipping at text blocks
      const avg = sum / Math.max(1, n);
      est[y * bgW + x] = Math.max(45, localMax * 0.72 + avg * 0.28);
    }
  }

  for (let y = 0; y < h; y++) {
    const gy = (y / Math.max(1, h - 1)) * (bgH - 1);
    const y0 = Math.floor(gy);
    const y1 = Math.min(bgH - 1, y0 + 1);
    const fy = gy - y0;

    for (let x = 0; x < w; x++) {
      const gx = (x / Math.max(1, w - 1)) * (bgW - 1);
      const x0 = Math.floor(gx);
      const x1 = Math.min(bgW - 1, x0 + 1);
      const fx = gx - x0;

      const bgTop = est[y0 * bgW + x0] * (1 - fx) + est[y0 * bgW + x1] * fx;
      const bgBot = est[y1 * bgW + x0] * (1 - fx) + est[y1 * bgW + x1] * fx;
      const bgLum = bgTop * (1 - fy) + bgBot * fy;

      const idx = (y * w + x) * 4;
      const normFactor = clamp(246 / Math.max(45, bgLum), 0.8, 3.2);

      let r = clamp(d[idx] * normFactor, 0, 255);
      let g = clamp(d[idx + 1] * normFactor, 0, 255);
      let b = clamp(d[idx + 2] * normFactor, 0, 255);

      if (filter === 'magic') {
        // Gentle S-curve: snap near-white background to crisp white, deepen dark ink
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum > 205) {
          const boost = (lum - 205) / 50;
          r += (255 - r) * boost * 0.92;
          g += (255 - g) * boost * 0.92;
          b += (255 - b) * boost * 0.92;
        } else if (lum < 145) {
          const darken = 0.72 + (lum / 145) * 0.28;
          r *= darken;
          g *= darken;
          b *= darken;
        }
        // Subtle saturation bump for stamps/signatures
        const avg = (r + g + b) / 3;
        r = clamp(avg + (r - avg) * 1.15, 0, 255);
        g = clamp(avg + (g - avg) * 1.15, 0, 255);
        b = clamp(avg + (b - avg) * 1.15, 0, 255);
      } else if (filter === 'gray') {
        let gray = 0.299 * r + 0.587 * g + 0.114 * b;
        gray = clamp((gray - 128) * 1.2 + 136, 0, 255);
        if (gray > 218) gray = 255;
        r = gray;
        g = gray;
        b = gray;
      } else if (filter === 'bw') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const val = lum > 178 ? 255 : lum < 115 ? 0 : Math.round(((lum - 115) / 63) * 255);
        r = val;
        g = val;
        b = val;
      }

      d[idx] = clamp(r, 0, 255);
      d[idx + 1] = clamp(g, 0, 255);
      d[idx + 2] = clamp(b, 0, 255);
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Warps the selected 4-corner quad from the source image into a flat rectangular canvas
 * using inverse homography + bilinear sampling, then applies the document filter.
 */
export function warpAndFilterScan(
  source: HTMLImageElement | HTMLCanvasElement,
  corners: QuadCorners,
  filter: ScanFilter,
  rotation = 0, // 0, 90, 180, 270
  maxOutputSide = 1600,
): HTMLCanvasElement {
  const natW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const natH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;

  // Read source pixels at capped working resolution for snappy mobile performance
  const srcScale = Math.max(natW, natH) > 1900 ? 1900 / Math.max(natW, natH) : 1;
  const sw = Math.max(1, Math.round(natW * srcScale));
  const sh = Math.max(1, Math.round(natH * srcScale));
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = sw;
  srcCanvas.height = sh;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  if (!srcCtx) return srcCanvas;
  srcCtx.drawImage(source, 0, 0, sw, sh);

  const pxCorners: [Point2D, Point2D, Point2D, Point2D] = [
    { x: corners[0].x * sw, y: corners[0].y * sh },
    { x: corners[1].x * sw, y: corners[1].y * sh },
    { x: corners[2].x * sw, y: corners[2].y * sh },
    { x: corners[3].x * sw, y: corners[3].y * sh },
  ];

  // Estimate natural output dimensions from opposite edge lengths
  const topW = Math.hypot(pxCorners[1].x - pxCorners[0].x, pxCorners[1].y - pxCorners[0].y);
  const botW = Math.hypot(pxCorners[2].x - pxCorners[3].x, pxCorners[2].y - pxCorners[3].y);
  const leftH = Math.hypot(pxCorners[3].x - pxCorners[0].x, pxCorners[3].y - pxCorners[0].y);
  const rightH = Math.hypot(pxCorners[2].x - pxCorners[1].x, pxCorners[2].y - pxCorners[1].y);

  let dstW = Math.max(80, Math.round(Math.max(topW, botW)));
  let dstH = Math.max(80, Math.round(Math.max(leftH, rightH)));
  const outScale = Math.max(dstW, dstH) > maxOutputSide ? maxOutputSide / Math.max(dstW, dstH) : 1;
  dstW = Math.max(80, Math.round(dstW * outScale));
  dstH = Math.max(80, Math.round(dstH * outScale));

  const H = computeInverseHomography(dstW, dstH, pxCorners);
  const warped = document.createElement('canvas');
  warped.width = dstW;
  warped.height = dstH;
  const wCtx = warped.getContext('2d', { willReadFrequently: true });
  if (!wCtx) return warped;

  if (!H) {
    wCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
  } else {
    const srcData = srcCtx.getImageData(0, 0, sw, sh).data;
    const dstImg = wCtx.createImageData(dstW, dstH);
    const dstData = dstImg.data;
    const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;

    for (let v = 0; v < dstH; v++) {
      for (let u = 0; u < dstW; u++) {
        const denom = h6 * u + h7 * v + h8;
        const sx = (h0 * u + h1 * v + h2) / denom;
        const sy = (h3 * u + h4 * v + h5) / denom;
        const outIdx = (v * dstW + u) * 4;

        if (sx < 0 || sy < 0 || sx >= sw - 1 || sy >= sh - 1) {
          dstData[outIdx] = 255;
          dstData[outIdx + 1] = 255;
          dstData[outIdx + 2] = 255;
          dstData[outIdx + 3] = 255;
          continue;
        }

        // Bilinear interpolation for crisp diagonal text edges
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const i00 = (y0 * sw + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + sw * 4;
        const i11 = i01 + 4;

        dstData[outIdx] = srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11;
        dstData[outIdx + 1] =
          srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11;
        dstData[outIdx + 2] =
          srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11;
        dstData[outIdx + 3] = 255;
      }
    }
    wCtx.putImageData(dstImg, 0, 0);
  }

  // Apply adaptive shadow removal & tone filter
  applyScanFilter(warped, filter);

  // Apply optional 90-degree step rotation after rectification
  const rot = ((rotation % 360) + 360) % 360;
  if (rot === 0) return warped;

  const swap = rot === 90 || rot === 270;
  const rotated = document.createElement('canvas');
  rotated.width = swap ? warped.height : warped.width;
  rotated.height = swap ? warped.width : warped.height;
  const rCtx = rotated.getContext('2d');
  if (rCtx) {
    rCtx.translate(rotated.width / 2, rotated.height / 2);
    rCtx.rotate((rot * Math.PI) / 180);
    rCtx.drawImage(warped, -warped.width / 2, -warped.height / 2);
  }
  return rotated;
}
