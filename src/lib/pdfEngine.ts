import { PDFDocument, degrees } from 'pdf-lib';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  ImageInputItem,
  ImageOutputFormat,
  PageItem,
  SourcePdf,
  WatermarkConfig,
} from '../types';
import {
  canvasToBlob,
  getExtensionForMime,
  loadImageElement,
  stripExtension,
  uid,
} from './format';
import { createWatermarkOverlayPng, renderWatermarkPreviewCanvas } from './watermark';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

type ProgressCallback = (current: number, total: number, label?: string) => void;

export async function withPdfJsDoc<T>(
  bytes: Uint8Array,
  fn: (doc: pdfjsLib.PDFDocumentProxy) => Promise<T>,
): Promise<T> {
  // Always slice so PDF.js worker transfer cannot detach caller's buffer
  const task = pdfjsLib.getDocument({ data: bytes.slice() });
  let doc: pdfjsLib.PDFDocumentProxy | null = null;
  try {
    doc = await task.promise;
    return await fn(doc);
  } finally {
    if (doc) {
      await doc.cleanup().catch(() => {});
    }
    await task.destroy().catch(() => {});
  }
}

export async function getPdfPageCount(bytes: Uint8Array): Promise<number> {
  return withPdfJsDoc(bytes, async (doc) => doc.numPages);
}

export async function readPdfMetaAndThumbnails(
  file: File,
  onProgress?: ProgressCallback,
): Promise<{ source: SourcePdf; pages: PageItem[] }> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const sourceId = uid('pdf');

  const pages: PageItem[] = [];
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 渲染');

  const pageCount = await withPdfJsDoc(bytes, async (pdfDoc) => {
    const count = pdfDoc.numPages;
    for (let i = 1; i <= count; i++) {
      onProgress?.(i, count, `正在生成第 ${i}/${count} 页缩略图`);
      const page = await pdfDoc.getPage(i);
      const baseViewport = page.getViewport({ scale: 1 });
      const targetWidth = 260;
      const scale = Math.min(1.5, targetWidth / Math.max(1, baseViewport.width));
      const viewport = page.getViewport({ scale });

      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const thumbnailUrl = canvas.toDataURL('image/jpeg', 0.78);
      page.cleanup();

      pages.push({
        id: uid('pg'),
        sourceId,
        sourceName: file.name,
        pageIndex: i - 1,
        rotation: 0,
        selected: false,
        deleted: false,
        thumbnailUrl,
        width: baseViewport.width,
        height: baseViewport.height,
      });
    }
    return count;
  });

  return {
    source: {
      id: sourceId,
      name: file.name,
      size: file.size,
      bytes,
      pageCount,
    },
    pages,
  };
}

export interface PdfTextBlock {
  id: string;
  text: string;
  x: number; // normalized 0..1 relative to rendered canvas
  y: number;
  w: number;
  h: number;
  fontSizePx: number;
}

interface RawTextBox {
  str: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
  fontSizePx: number;
}

function groupRawTextItemsToLines(
  items: RawTextBox[],
  canvasW: number,
  canvasH: number,
): PdfTextBlock[] {
  if (items.length === 0) return [];

  // Sort top-to-bottom, then left-to-right
  const sorted = [...items].sort((a, b) => {
    const lineTol = Math.min(a.fontSizePx, b.fontSizePx) * 0.48;
    if (Math.abs(a.top - b.top) > lineTol) return a.top - b.top;
    return a.left - b.left;
  });

  const groups: RawTextBox[][] = [];
  for (const box of sorted) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup) {
      groups.push([box]);
      continue;
    }
    const prev = lastGroup[lastGroup.length - 1];
    const refH = Math.max(prev.fontSizePx, box.fontSizePx);
    const sameLine = Math.abs(box.top - prev.top) <= refH * 0.55;
    const horizontalGap = box.left - prev.right;
    const closeEnough = horizontalGap >= -refH * 0.8 && horizontalGap <= refH * 1.45;
    const similarSize = Math.abs(prev.fontSizePx - box.fontSizePx) <= Math.max(4, refH * 0.35);

    if (sameLine && closeEnough && similarSize) {
      lastGroup.push(box);
    } else {
      groups.push([box]);
    }
  }

  return groups
    .map((group) => {
      let text = '';
      let left = Infinity;
      let top = Infinity;
      let right = -Infinity;
      let bottom = -Infinity;
      let sizeSum = 0;

      for (let i = 0; i < group.length; i++) {
        const g = group[i];
        if (i > 0) {
          const prev = group[i - 1];
          const gap = g.left - prev.right;
          if (gap > Math.max(g.fontSizePx * 0.25, 2) && !text.endsWith(' ') && !g.str.startsWith(' ')) {
            text += ' ';
          }
        }
        text += g.str;
        left = Math.min(left, g.left);
        top = Math.min(top, g.top);
        right = Math.max(right, g.right);
        bottom = Math.max(bottom, g.bottom);
        sizeSum += g.fontSizePx;
      }

      const trimmed = text.trim();
      if (!trimmed) return null;

      const x = Math.max(0, Math.min(0.99, left / Math.max(1, canvasW)));
      const y = Math.max(0, Math.min(0.99, top / Math.max(1, canvasH)));
      const w = Math.max(0.01, Math.min(1 - x, (right - left) / Math.max(1, canvasW)));
      const h = Math.max(0.01, Math.min(1 - y, (bottom - top) / Math.max(1, canvasH)));

      return {
        id: uid('tb'),
        text: trimmed,
        x,
        y,
        w,
        h,
        fontSizePx: Math.max(10, Math.round(sizeSum / group.length)),
      } satisfies PdfTextBlock;
    })
    .filter((b): b is PdfTextBlock => b !== null);
}

export async function renderPdfPageWithTextBlocks(
  bytes: Uint8Array,
  pageNumber1Based: number,
  maxWidth = 1600,
): Promise<{
  canvas: HTMLCanvasElement;
  widthPt: number;
  heightPt: number;
  textBlocks: PdfTextBlock[];
}> {
  return withPdfJsDoc(bytes, async (pdfDoc) => {
    const safePage = Math.min(Math.max(1, pageNumber1Based), pdfDoc.numPages);
    const page = await pdfDoc.getPage(safePage);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, maxWidth / Math.max(1, baseViewport.width));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 Canvas 渲染');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;

    // Extract text layer coordinates in the exact rendered viewport pixel space
    const rawBoxes: RawTextBox[] = [];
    try {
      const content = await page.getTextContent();
      for (const item of content.items) {
        if (!('str' in item) || !item.str || !item.str.trim()) continue;
        const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
        const fontHeight =
          Math.hypot(tx[2], tx[3]) ||
          Math.hypot(tx[0], tx[1]) ||
          Math.max(8, (item.height || 12) * scale);
        const boxWidth = Math.max(fontHeight * 0.45, (item.width || 0) * scale);
        const left = tx[4];
        const top = tx[5] - fontHeight * 0.86;
        const bottom = tx[5] + fontHeight * 0.16;
        rawBoxes.push({
          str: item.str,
          left,
          top,
          right: left + boxWidth,
          bottom,
          fontSizePx: fontHeight,
        });
      }
    } catch {
      // Non-fatal: scanned PDFs or unusual encodings simply yield 0 text blocks
    }

    page.cleanup();
    const textBlocks = groupRawTextItemsToLines(rawBoxes, canvas.width, canvas.height);
    return { canvas, widthPt: baseViewport.width, heightPt: baseViewport.height, textBlocks };
  });
}

export async function renderSinglePdfPageToCanvas(
  bytes: Uint8Array,
  pageNumber1Based: number,
  maxWidth = 1000,
): Promise<{ canvas: HTMLCanvasElement; widthPt: number; heightPt: number }> {
  return withPdfJsDoc(bytes, async (pdfDoc) => {
    const safePage = Math.min(Math.max(1, pageNumber1Based), pdfDoc.numPages);
    const page = await pdfDoc.getPage(safePage);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, maxWidth / Math.max(1, baseViewport.width));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 Canvas 渲染');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    page.cleanup();

    return { canvas, widthPt: baseViewport.width, heightPt: baseViewport.height };
  });
}

export async function buildPdfFromPages(
  sources: Map<string, SourcePdf>,
  pages: PageItem[],
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('没有可导出的页面');
  }

  const outPdf = await PDFDocument.create();
  const loadedDocs = new Map<string, PDFDocument>();

  for (let i = 0; i < pages.length; i++) {
    const item = pages[i];
    onProgress?.(i + 1, pages.length, `正在组装第 ${i + 1}/${pages.length} 页`);
    let srcDoc = loadedDocs.get(item.sourceId);
    if (!srcDoc) {
      const src = sources.get(item.sourceId);
      if (!src) throw new Error(`找不到源文件：${item.sourceName}`);
      srcDoc = await PDFDocument.load(src.bytes.slice(), { ignoreEncryption: true });
      loadedDocs.set(item.sourceId, srcDoc);
    }

    const [copiedPage] = await outPdf.copyPages(srcDoc, [item.pageIndex]);
    if (item.rotation % 360 !== 0) {
      const currentAngle = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentAngle + item.rotation) % 360));
    }
    outPdf.addPage(copiedPage);
  }

  return outPdf.save();
}

export async function splitPagesToZip(
  sources: Map<string, SourcePdf>,
  pages: PageItem[],
  onProgress?: ProgressCallback,
): Promise<Blob> {
  if (pages.length === 0) {
    throw new Error('没有可拆分的页面');
  }

  const zip = new JSZip();
  const loadedDocs = new Map<string, PDFDocument>();
  const padLen = Math.max(2, String(pages.length).length);

  for (let i = 0; i < pages.length; i++) {
    const item = pages[i];
    onProgress?.(i + 1, pages.length, `正在拆分第 ${i + 1}/${pages.length} 页`);
    let srcDoc = loadedDocs.get(item.sourceId);
    if (!srcDoc) {
      const src = sources.get(item.sourceId);
      if (!src) throw new Error(`找不到源文件：${item.sourceName}`);
      srcDoc = await PDFDocument.load(src.bytes.slice(), { ignoreEncryption: true });
      loadedDocs.set(item.sourceId, srcDoc);
    }

    const singlePdf = await PDFDocument.create();
    const [copiedPage] = await singlePdf.copyPages(srcDoc, [item.pageIndex]);
    if (item.rotation % 360 !== 0) {
      const currentAngle = copiedPage.getRotation().angle;
      copiedPage.setRotation(degrees((currentAngle + item.rotation) % 360));
    }
    singlePdf.addPage(copiedPage);
    const bytes = await singlePdf.save();
    const idx = String(i + 1).padStart(padLen, '0');
    zip.file(`${stripExtension(item.sourceName)}_第${idx}页.pdf`, bytes);
  }

  return zip.generateAsync({ type: 'blob' });
}

export async function pdfToImages(
  bytes: Uint8Array,
  filename: string,
  options: {
    format: ImageOutputFormat;
    scale: number;
    quality: number;
    mode: 'zip' | 'long';
    gap: number;
    bgColor: string;
    pageIndices?: number[]; // 0-based
  },
  onProgress?: ProgressCallback,
): Promise<{ blob: Blob; outputName: string; isSingle: boolean }> {
  const baseName = stripExtension(filename);
  const ext = getExtensionForMime(options.format);

  return withPdfJsDoc(bytes, async (pdfDoc) => {
    const allIndices = Array.from({ length: pdfDoc.numPages }, (_, i) => i);
    const targetIndices =
      options.pageIndices && options.pageIndices.length > 0
        ? options.pageIndices.filter((idx) => idx >= 0 && idx < pdfDoc.numPages)
        : allIndices;

    if (targetIndices.length === 0) {
      throw new Error('没有匹配的有效页码');
    }

    if (options.mode === 'long') {
      // First pass: measure total height & width
      const viewports: Array<{ idx: number; w: number; h: number }> = [];
      let maxW = 0;
      let totalH = 0;

      for (const idx of targetIndices) {
        const page = await pdfDoc.getPage(idx + 1);
        const vp = page.getViewport({ scale: options.scale });
        viewports.push({ idx, w: Math.round(vp.width), h: Math.round(vp.height) });
        maxW = Math.max(maxW, Math.round(vp.width));
        totalH += Math.round(vp.height);
        page.cleanup();
      }
      totalH += options.gap * Math.max(0, targetIndices.length - 1);

      // Guard browser max canvas height (typically ~32767 px)
      const MAX_HEIGHT = 24000;
      const shrink = totalH > MAX_HEIGHT ? MAX_HEIGHT / totalH : 1;

      const longCanvas = document.createElement('canvas');
      longCanvas.width = Math.max(1, Math.round(maxW * shrink));
      longCanvas.height = Math.max(1, Math.round(totalH * shrink));
      const ctx = longCanvas.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');

      ctx.fillStyle = options.bgColor;
      ctx.fillRect(0, 0, longCanvas.width, longCanvas.height);

      let offsetY = 0;
      const tmpCanvas = document.createElement('canvas');
      const tmpCtx = tmpCanvas.getContext('2d');
      if (!tmpCtx) throw new Error('浏览器不支持 Canvas 绘图');

      for (let i = 0; i < viewports.length; i++) {
        const info = viewports[i];
        onProgress?.(i + 1, viewports.length, `正在拼接第 ${i + 1}/${viewports.length} 页`);
        const page = await pdfDoc.getPage(info.idx + 1);
        const vp = page.getViewport({ scale: options.scale * shrink });
        tmpCanvas.width = Math.max(1, Math.round(vp.width));
        tmpCanvas.height = Math.max(1, Math.round(vp.height));
        tmpCtx.fillStyle = '#ffffff';
        tmpCtx.fillRect(0, 0, tmpCanvas.width, tmpCanvas.height);
        await page.render({ canvas: tmpCanvas, canvasContext: tmpCtx, viewport: vp }).promise;

        const drawX = Math.round((longCanvas.width - tmpCanvas.width) / 2);
        ctx.drawImage(tmpCanvas, drawX, Math.round(offsetY));
        offsetY += tmpCanvas.height + options.gap * shrink;
        page.cleanup();
      }

      const blob = await canvasToBlob(longCanvas, options.format, options.quality);
      return { blob, outputName: `${baseName}_长图.${ext}`, isSingle: true };
    }

    // Separate images mode
    const zip = targetIndices.length > 1 ? new JSZip() : null;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');
    const padLen = Math.max(2, String(pdfDoc.numPages).length);
    let singleBlob: Blob | null = null;

    for (let i = 0; i < targetIndices.length; i++) {
      const idx = targetIndices[i];
      onProgress?.(i + 1, targetIndices.length, `正在导出第 ${idx + 1} 页 (${i + 1}/${targetIndices.length})`);
      const page = await pdfDoc.getPage(idx + 1);
      const vp = page.getViewport({ scale: options.scale });
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();

      const blob = await canvasToBlob(canvas, options.format, options.quality);
      if (zip) {
        const pageNumStr = String(idx + 1).padStart(padLen, '0');
        zip.file(`${baseName}_第${pageNumStr}页.${ext}`, blob);
      } else {
        singleBlob = blob;
      }
    }

    if (zip) {
      onProgress?.(targetIndices.length, targetIndices.length, '正在打包 ZIP...');
      const blob = await zip.generateAsync({ type: 'blob' });
      return { blob, outputName: `${baseName}_图片合集.zip`, isSingle: false };
    }

    const pageNumStr = String(targetIndices[0] + 1).padStart(padLen, '0');
    return { blob: singleBlob!, outputName: `${baseName}_第${pageNumStr}页.${ext}`, isSingle: true };
  });
}

export async function imagesToPdf(
  images: ImageInputItem[],
  options: {
    pageSize: 'auto' | 'a4';
    orientation: 'auto' | 'portrait' | 'landscape';
    marginPt: number;
  },
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new Error('请至少添加一张图片');
  }

  const outPdf = await PDFDocument.create();
  const A4_W = 595.28;
  const A4_H = 841.89;

  for (let i = 0; i < images.length; i++) {
    const item = images[i];
    onProgress?.(i + 1, images.length, `正在合成第 ${i + 1}/${images.length} 张图片`);

    const imgEl = await loadImageElement(item.previewUrl);
    const natW = imgEl.naturalWidth;
    const natH = imgEl.naturalHeight;

    // Normalize via canvas so WebP/HEIC-decoded/EXIF-rotated images work smoothly in pdf-lib
    const canvas = document.createElement('canvas');
    canvas.width = natW;
    canvas.height = natH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');

    const isPng = item.file.type === 'image/png';
    if (!isPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, natW, natH);
    }
    ctx.drawImage(imgEl, 0, 0, natW, natH);

    const blob = await canvasToBlob(canvas, isPng ? 'image/png' : 'image/jpeg', 0.92);
    const imgBytes = new Uint8Array(await blob.arrayBuffer());
    const embedded = isPng ? await outPdf.embedPng(imgBytes) : await outPdf.embedJpg(imgBytes);

    let pageW = natW;
    let pageH = natH;
    if (options.pageSize === 'a4') {
      const isLandscape =
        options.orientation === 'landscape' ||
        (options.orientation === 'auto' && natW > natH);
      pageW = isLandscape ? A4_H : A4_W;
      pageH = isLandscape ? A4_W : A4_H;
    } else {
      // Scale pixel dims to comfortable pt width (max 595pt ~ A4 width)
      const scale = Math.min(1, 595.28 / Math.max(1, natW));
      pageW = natW * scale + options.marginPt * 2;
      pageH = natH * scale + options.marginPt * 2;
    }

    const page = outPdf.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - options.marginPt * 2);
    const availH = Math.max(10, pageH - options.marginPt * 2);
    const fitScale = Math.min(availW / natW, availH / natH);
    const drawW = natW * fitScale;
    const drawH = natH * fitScale;
    const x = (pageW - drawW) / 2;
    const y = (pageH - drawH) / 2;

    page.drawImage(embedded, { x, y, width: drawW, height: drawH });
  }

  return outPdf.save();
}

export async function compressPdf(
  bytes: Uint8Array,
  options: {
    scale: number; // 0.8 ~ 2.0
    quality: number; // 0.25 ~ 0.9
    grayscale?: boolean;
  },
  onProgress?: ProgressCallback,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const outPdf = await PDFDocument.create();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('浏览器不支持 Canvas 渲染');

  const pageCount = await withPdfJsDoc(bytes, async (pdfDoc) => {
    const count = pdfDoc.numPages;
    for (let i = 1; i <= count; i++) {
      onProgress?.(i, count, `正在压缩第 ${i}/${count} 页`);
      const page = await pdfDoc.getPage(i);
      const baseVp = page.getViewport({ scale: 1 });
      const renderVp = page.getViewport({ scale: options.scale });

      canvas.width = Math.max(1, Math.round(renderVp.width));
      canvas.height = Math.max(1, Math.round(renderVp.height));

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvas, canvasContext: ctx, viewport: renderVp }).promise;
      page.cleanup();

      if (options.grayscale) {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const d = imgData.data;
        for (let p = 0; p < d.length; p += 4) {
          const gray = Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2]);
          d[p] = gray;
          d[p + 1] = gray;
          d[p + 2] = gray;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const jpgBlob = await canvasToBlob(canvas, 'image/jpeg', options.quality);
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const embedded = await outPdf.embedJpg(jpgBytes);

      const newPage = outPdf.addPage([baseVp.width, baseVp.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      });
    }
    return count;
  });

  const outBytes = await outPdf.save({ useObjectStreams: true });
  return { bytes: outBytes, pageCount };
}

export async function watermarkPdf(
  bytes: Uint8Array,
  config: WatermarkConfig,
  flatten: boolean,
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (!flatten) {
    // Preserve vector text & crispness by overlaying transparent tiled PNG
    const srcPdf = await PDFDocument.load(bytes.slice(), { ignoreEncryption: true });
    const pages = srcPdf.getPages();
    const overlayCache = new Map<string, Awaited<ReturnType<PDFDocument['embedPng']>>>();

    for (let i = 0; i < pages.length; i++) {
      onProgress?.(i + 1, pages.length, `正在添加水印第 ${i + 1}/${pages.length} 页`);
      const page = pages[i];
      const { width, height } = page.getSize();
      const cacheKey = `${Math.round(width)}x${Math.round(height)}`;
      let embedded = overlayCache.get(cacheKey);
      if (!embedded) {
        const pngBytes = await createWatermarkOverlayPng(width, height, config);
        embedded = await srcPdf.embedPng(pngBytes);
        overlayCache.set(cacheKey, embedded);
      }
      page.drawImage(embedded, { x: 0, y: 0, width, height });
    }
    return srcPdf.save();
  }

  // Flatten mode: bake watermark into page image pixels so it cannot be removed by PDF editors
  const outPdf = await PDFDocument.create();
  const baseCanvas = document.createElement('canvas');
  const baseCtx = baseCanvas.getContext('2d');
  const mergedCanvas = document.createElement('canvas');
  if (!baseCtx) throw new Error('浏览器不支持 Canvas 渲染');

  await withPdfJsDoc(bytes, async (pdfDoc) => {
    for (let i = 1; i <= pdfDoc.numPages; i++) {
      onProgress?.(i, pdfDoc.numPages, `正在防擦除处理第 ${i}/${pdfDoc.numPages} 页`);
      const page = await pdfDoc.getPage(i);
      const baseVp = page.getViewport({ scale: 1 });
      const renderScale = Math.min(2, 1600 / Math.max(1, baseVp.width));
      const renderVp = page.getViewport({ scale: renderScale });

      baseCanvas.width = Math.max(1, Math.round(renderVp.width));
      baseCanvas.height = Math.max(1, Math.round(renderVp.height));
      baseCtx.fillStyle = '#ffffff';
      baseCtx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
      await page.render({ canvas: baseCanvas, canvasContext: baseCtx, viewport: renderVp }).promise;
      page.cleanup();

      renderWatermarkPreviewCanvas(mergedCanvas, baseCanvas, config);
      const jpgBlob = await canvasToBlob(mergedCanvas, 'image/jpeg', 0.88);
      const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
      const embedded = await outPdf.embedJpg(jpgBytes);

      const newPage = outPdf.addPage([baseVp.width, baseVp.height]);
      newPage.drawImage(embedded, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });
    }
  });

  return outPdf.save({ useObjectStreams: true });
}
