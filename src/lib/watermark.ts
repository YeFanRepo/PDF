import type { WatermarkConfig } from '../types';
import { canvasToBlob } from './format';

export const DEFAULT_WATERMARK: WatermarkConfig = {
  text: '仅用于办理业务 · 他用无效',
  fontSize: 28,
  opacity: 0.24,
  angle: -30,
  gapX: 120,
  gapY: 110,
  color: '#dc2626',
  bold: true,
};

export const WATERMARK_PRESETS: Array<{ label: string; text: string; color: string }> = [
  { label: '身份证办理', text: '本复印件仅用于XX业务办理 · 他用无效', color: '#dc2626' },
  { label: '学生证证明', text: '仅供校内/认证核验使用 · 再次复印无效', color: '#2563eb' },
  { label: '简历投递', text: '仅供XX公司招聘评估 · 请勿外传', color: '#475569' },
  { label: '合同审阅', text: '内部审阅草稿 · 未经授权请勿扩散', color: '#0f172a' },
];

export const WATERMARK_COLORS = [
  { label: '警示红', value: '#dc2626' },
  { label: '墨黑灰', value: '#0f172a' },
  { label: '中性灰', value: '#475569' },
  { label: '商务蓝', value: '#2563eb' },
  { label: '森墨绿', value: '#059669' },
];

function drawTiledWatermarkOnContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: WatermarkConfig,
  scaleFactor = 1,
): void {
  const text = config.text.trim();
  if (!text) return;

  const fontSize = Math.max(10, config.fontSize * scaleFactor);
  const gapX = Math.max(24, config.gapX * scaleFactor);
  const gapY = Math.max(24, config.gapY * scaleFactor);
  const angleRad = (config.angle * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = Math.min(0.9, Math.max(0.03, config.opacity));
  ctx.fillStyle = config.color;
  ctx.font = `${config.bold ? '600' : '400'} ${fontSize}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const metrics = ctx.measureText(text);
  const textWidth = Math.max(metrics.width, fontSize * 2);
  const stepX = textWidth + gapX;
  const stepY = fontSize * 1.4 + gapY;

  ctx.translate(width / 2, height / 2);
  ctx.rotate(angleRad);

  const diag = Math.ceil(Math.hypot(width, height) * 1.25);
  const half = diag / 2;

  let rowIndex = 0;
  for (let y = -half; y <= half; y += stepY) {
    const rowOffset = rowIndex % 2 === 1 ? stepX / 2 : 0;
    for (let x = -half - stepX; x <= half + stepX; x += stepX) {
      ctx.fillText(text, x + rowOffset, y);
    }
    rowIndex++;
  }

  ctx.restore();
}

export async function createWatermarkOverlayPng(
  widthPt: number,
  heightPt: number,
  config: WatermarkConfig,
): Promise<Uint8Array> {
  // Keep overlay sharp without bloating memory or PDF size
  const maxDim = 2000;
  const baseScale = 2;
  const maxSide = Math.max(widthPt, heightPt);
  const scale = maxSide * baseScale > maxDim ? maxDim / maxSide : baseScale;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(widthPt * scale));
  canvas.height = Math.max(1, Math.round(heightPt * scale));

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');

  // Match the exact visual proportion used in renderWatermarkPreviewCanvas (794px A4 baseline)
  const scaleFactor = Math.max(0.5, canvas.width / 794);
  drawTiledWatermarkOnContext(ctx, canvas.width, canvas.height, config, scaleFactor);

  const blob = await canvasToBlob(canvas, 'image/png', 1);
  return new Uint8Array(await blob.arrayBuffer());
}

export function renderWatermarkPreviewCanvas(
  targetCanvas: HTMLCanvasElement,
  source: HTMLImageElement | HTMLCanvasElement,
  config: WatermarkConfig,
): void {
  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;
  const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  targetCanvas.width = Math.max(1, width);
  targetCanvas.height = Math.max(1, height);

  ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
  ctx.drawImage(source, 0, 0, targetCanvas.width, targetCanvas.height);

  // Normalize watermark scale to an A4-like visual reference (794px wide)
  const scaleFactor = Math.max(0.5, targetCanvas.width / 794);
  drawTiledWatermarkOnContext(ctx, targetCanvas.width, targetCanvas.height, config, scaleFactor);
}

export async function exportWatermarkedImage(
  sourceImg: HTMLImageElement,
  config: WatermarkConfig,
  mime: 'image/png' | 'image/jpeg' = 'image/jpeg',
  quality = 0.92,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = sourceImg.naturalWidth;
  canvas.height = sourceImg.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');

  if (mime === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(sourceImg, 0, 0, canvas.width, canvas.height);

  const scaleFactor = Math.max(0.5, canvas.width / 794);
  drawTiledWatermarkOnContext(ctx, canvas.width, canvas.height, config, scaleFactor);

  return canvasToBlob(canvas, mime, quality);
}
