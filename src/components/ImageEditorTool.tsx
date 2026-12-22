import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crop,
  Download,
  Eraser,
  Eye,
  FileText,
  FlipHorizontal2,
  FlipVertical2,
  Grid2x2,
  Highlighter,
  PenLine,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
import type { ImageOutputFormat, ProgressState } from '../types';
import {
  canvasToBlob,
  downloadBlob,
  downloadBytes,
  formatBytes,
  getExtensionForMime,
  loadImageElement,
  stripExtension,
} from '../lib/format';
import { getPdfPageCount, renderSinglePdfPageToCanvas } from '../lib/pdfEngine';
import { createDemoScanImageFile } from '../lib/demoAssets';
import {
  ADJUST_PRESETS,
  DEFAULT_ADJUST,
  applyAdjustmentsToCanvas,
  clamp,
  createTransformedCanvas,
  cropCanvas,
  paintMosaicAt,
  type AdjustPreset,
  type AdjustSettings,
  type CropRect,
} from '../lib/imageEditor';
import { FileDropzone } from './FileDropzone';
import { ProgressBanner } from './ProgressBanner';

type EditorTab = 'adjust' | 'crop' | 'draw';
type DrawTool = 'mosaic' | 'rect' | 'brush' | 'highlighter' | 'eraser' | 'text';

interface EditorAsset {
  kind: 'image' | 'pdf';
  name: string;
  size: number;
  pdfBytes?: Uint8Array;
  pageCount?: number;
  imageUrl?: string;
}

const ASPECT_RATIOS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: 'free', label: '自由', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: 'a4', label: 'A4 竖', ratio: 210 / 297 },
  { id: 'idcard', label: '身份证', ratio: 85.6 / 54 },
];

const DRAW_COLORS = [
  { label: '纯黑', value: '#0f172a' },
  { label: '纯白', value: '#ffffff' },
  { label: '警示红', value: '#dc2626' },
  { label: '商务蓝', value: '#2563eb' },
  { label: '荧光黄', value: '#facc15' },
  { label: '荧光绿', value: '#4ade80' },
];

const DEFAULT_CROP: CropRect = { x: 0.06, y: 0.06, w: 0.88, h: 0.88 };

function copyCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.getContext('2d')?.drawImage(src, 0, 0);
  return c;
}

export function ImageEditorTool() {
  const [asset, setAsset] = useState<EditorAsset | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [activeTab, setActiveTab] = useState<EditorTab>('adjust');

  // Non-destructive base & layers
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const adjustedCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [assetVersion, setAssetVersion] = useState(0);

  // Adjustment state
  const [adjust, setAdjust] = useState<AdjustSettings>(DEFAULT_ADJUST);
  const [comparingOriginal, setComparingOriginal] = useState(false);

  // Crop state
  const [cropRect, setCropRect] = useState<CropRect>(DEFAULT_CROP);
  const [cropAspect, setCropAspect] = useState<number | null>(null);
  const cropDragRef = useRef<{
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startX: number;
    startY: number;
    startRect: CropRect;
  } | null>(null);

  // Draw / Redact / Text state
  const [drawTool, setDrawTool] = useState<DrawTool>('mosaic');
  const [brushSize, setBrushSize] = useState(28);
  const [mosaicBlock, setMosaicBlock] = useState(16);
  const [drawColor, setDrawColor] = useState('#0f172a');
  const [stampText, setStampText] = useState('已核验');
  const [stampFontSize, setStampFontSize] = useState(36);

  const drawingRef = useRef(false);
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const rectStartRef = useRef<{ x: number; y: number } | null>(null);
  const rectCurrentRef = useRef<{ x: number; y: number } | null>(null);

  // Undo / Redo history for overlay layer (kept in refs for StrictMode-safe updates)
  const historyRef = useRef<string[]>([]);
  const historyIndexRef = useRef(-1);
  const [historyMeta, setHistoryMeta] = useState<{ index: number; length: number }>({
    index: -1,
    length: 0,
  });

  const resetHistoryWith = useCallback((snap: string) => {
    historyRef.current = [snap];
    historyIndexRef.current = 0;
    setHistoryMeta({ index: 0, length: 1 });
  }, []);

  // Export options
  const [exportFormat, setExportFormat] = useState<ImageOutputFormat | 'application/pdf'>('image/jpeg');
  const [exportQuality, setExportQuality] = useState(0.92);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: '',
    current: 0,
    total: 0,
  });

  const compositeDisplay = useCallback(() => {
    const disp = displayCanvasRef.current;
    const base = baseCanvasRef.current;
    const adj = adjustedCanvasRef.current;
    const ov = overlayCanvasRef.current;
    if (!disp || !base || !adj || !ov) return;

    disp.width = base.width;
    disp.height = base.height;
    const ctx = disp.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, disp.width, disp.height);
    if (comparingOriginal) {
      ctx.drawImage(base, 0, 0);
      return;
    }

    ctx.drawImage(adj, 0, 0);
    ctx.drawImage(ov, 0, 0);

    // Live preview for rectangle redaction drag
    if (drawTool === 'rect' && rectStartRef.current && rectCurrentRef.current) {
      const s = rectStartRef.current;
      const e = rectCurrentRef.current;
      const x = Math.min(s.x, e.x);
      const y = Math.min(s.y, e.y);
      const w = Math.abs(e.x - s.x);
      const h = Math.abs(e.y - s.y);
      ctx.save();
      ctx.fillStyle = drawColor;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = Math.max(2, disp.width / 400);
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }, [comparingOriginal, drawColor, drawTool]);

  const initLayersFromCanvas = useCallback((source: HTMLCanvasElement) => {
    const base = copyCanvas(source);
    const adj = copyCanvas(source);
    const ov = document.createElement('canvas');
    ov.width = base.width;
    ov.height = base.height;

    baseCanvasRef.current = base;
    adjustedCanvasRef.current = adj;
    overlayCanvasRef.current = ov;

    setCanvasSize({ w: base.width, h: base.height });
    setAdjust(DEFAULT_ADJUST);
    setCropRect(DEFAULT_CROP);
    setAssetVersion((v) => v + 1);

    const blankSnap = ov.toDataURL('image/png');
    resetHistoryWith(blankSnap);
  }, [resetHistoryWith]);

  const pushOverlaySnapshot = useCallback(() => {
    const ov = overlayCanvasRef.current;
    if (!ov) return;
    const snap = ov.toDataURL('image/png');
    const sliced = historyRef.current.slice(0, historyIndexRef.current + 1);
    sliced.push(snap);
    if (sliced.length > 25) sliced.shift();
    historyRef.current = sliced;
    historyIndexRef.current = sliced.length - 1;
    setHistoryMeta({ index: historyIndexRef.current, length: sliced.length });
  }, []);

  const restoreOverlaySnapshot = useCallback(
    async (idx: number) => {
      const ov = overlayCanvasRef.current;
      const snap = historyRef.current[idx];
      if (!ov || !snap) return;
      const img = await loadImageElement(snap);
      const ctx = ov.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, ov.width, ov.height);
      ctx.drawImage(img, 0, 0, ov.width, ov.height);
      historyIndexRef.current = idx;
      setHistoryMeta({ index: idx, length: historyRef.current.length });
      compositeDisplay();
    },
    [compositeDisplay],
  );

  // Recompute adjusted layer when settings or source image change
  useEffect(() => {
    const base = baseCanvasRef.current;
    const adj = adjustedCanvasRef.current;
    if (!base || !adj || canvasSize.w === 0) return;
    applyAdjustmentsToCanvas(base, adj, adjust);
    compositeDisplay();
  }, [adjust, assetVersion, canvasSize.w, compositeDisplay]);

  // Recomposite when compare toggle changes
  useEffect(() => {
    compositeDisplay();
  }, [comparingOriginal, compositeDisplay]);

  // Keyboard shortcuts for Undo / Redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!asset) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          if (historyIndexRef.current < historyRef.current.length - 1) {
            void restoreOverlaySnapshot(historyIndexRef.current + 1);
          }
        } else if (historyIndexRef.current > 0) {
          void restoreOverlaySnapshot(historyIndexRef.current - 1);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (historyIndexRef.current < historyRef.current.length - 1) {
          void restoreOverlaySnapshot(historyIndexRef.current + 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [asset, restoreOverlaySnapshot]);

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      if (asset?.imageUrl) URL.revokeObjectURL(asset.imageUrl);
    };
  }, [asset?.imageUrl]);

  // Clipboard paste (Ctrl+V) support for screenshots / copied photos
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            e.preventDefault();
            void handleSelectFile([new File([blob], `剪贴板图片_${Date.now()}.png`, { type: blob.type })]);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  // Load PDF page whenever previewPage changes
  useEffect(() => {
    if (!asset || asset.kind !== 'pdf' || !asset.pdfBytes) return;
    let cancelled = false;
    setProgress({ active: true, label: `正在载入第 ${previewPage} 页...`, current: 1, total: 1 });
    renderSinglePdfPageToCanvas(asset.pdfBytes, previewPage, 1600)
      .then(({ canvas }) => {
        if (!cancelled) initLayersFromCanvas(canvas);
      })
      .catch(() => {
        if (!cancelled) setError('载入 PDF 页面失败');
      })
      .finally(() => {
        if (!cancelled) setProgress({ active: false, label: '', current: 0, total: 0 });
      });
    return () => {
      cancelled = true;
    };
  }, [asset, initLayersFromCanvas, previewPage]);

  const handleSelectFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setError(null);
    setNotice(null);
    if (asset?.imageUrl) URL.revokeObjectURL(asset.imageUrl);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');
    if (!isPdf && !isImage) {
      setError('请选择 JPG / PNG / WebP 图片或 PDF 文件');
      return;
    }

    try {
      if (isPdf) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const pageCount = await getPdfPageCount(bytes);
        setPreviewPage(1);
        setAsset({ kind: 'pdf', name: file.name, size: file.size, pdfBytes: bytes, pageCount });
      } else {
        const url = URL.createObjectURL(file);
        const img = await loadImageElement(url);
        const fitted = createTransformedCanvas(img, 0, false, false, 1800);
        setAsset({ kind: 'image', name: file.name, size: file.size, imageUrl: url });
        initLayersFromCanvas(fitted);
      }
    } catch {
      setError('读取文件失败，请确认文件未损坏或未加密');
    }
  };

  const applyGeometryTransform = (rotation: number, flipH: boolean, flipV: boolean) => {
    const base = baseCanvasRef.current;
    const ov = overlayCanvasRef.current;
    const adj = adjustedCanvasRef.current;
    if (!base || !ov || !adj) return;

    const newBase = createTransformedCanvas(base, rotation, flipH, flipV, 2000);
    const newOv = document.createElement('canvas');
    newOv.width = newBase.width;
    newOv.height = newBase.height;
    const ovCtx = newOv.getContext('2d');
    if (ovCtx) {
      ovCtx.save();
      ovCtx.translate(newOv.width / 2, newOv.height / 2);
      ovCtx.rotate((rotation * Math.PI) / 180);
      ovCtx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
      ovCtx.drawImage(ov, -ov.width / 2, -ov.height / 2, ov.width, ov.height);
      ovCtx.restore();
    }

    baseCanvasRef.current = newBase;
    overlayCanvasRef.current = newOv;
    adjustedCanvasRef.current = copyCanvas(newBase);
    setCanvasSize({ w: newBase.width, h: newBase.height });
    setAssetVersion((v) => v + 1);
    const snap = newOv.toDataURL('image/png');
    resetHistoryWith(snap);
    setNotice('已应用旋转 / 翻转');
  };

  const selectAspectPreset = (ratio: number | null) => {
    setCropAspect(ratio);
    if (!ratio || canvasSize.w === 0 || canvasSize.h === 0) return;

    const imgRatio = canvasSize.w / canvasSize.h;
    let w = 0.86;
    let h = (w * imgRatio) / ratio;
    if (h > 0.86) {
      h = 0.86;
      w = (h * ratio) / imgRatio;
    }
    setCropRect({
      x: (1 - w) / 2,
      y: (1 - h) / 2,
      w,
      h,
    });
  };

  const handleApplyCrop = () => {
    const base = baseCanvasRef.current;
    const ov = overlayCanvasRef.current;
    if (!base || !ov) return;

    const newBase = cropCanvas(base, cropRect);
    const newOv = cropCanvas(ov, cropRect);
    baseCanvasRef.current = newBase;
    overlayCanvasRef.current = newOv;
    adjustedCanvasRef.current = copyCanvas(newBase);

    setCanvasSize({ w: newBase.width, h: newBase.height });
    setCropRect({ x: 0.04, y: 0.04, w: 0.92, h: 0.92 });
    setAssetVersion((v) => v + 1);
    const snap = newOv.toDataURL('image/png');
    resetHistoryWith(snap);
    setNotice(`裁剪完成，新尺寸 ${newBase.width} × ${newBase.height} px`);
  };

  // Pointer helpers mapping CSS pixels -> Canvas backing coordinates
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = displayCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handleDrawPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activeTab !== 'draw' || comparingOriginal) return;
    const ov = overlayCanvasRef.current;
    const adj = adjustedCanvasRef.current;
    if (!ov || !adj) return;
    const ctx = ov.getContext('2d');
    if (!ctx) return;

    const pt = getCanvasPoint(e);
    e.currentTarget.setPointerCapture(e.pointerId);

    // Scale brush proportionally to canvas resolution so strokes feel consistent
    const resScale = Math.max(0.6, ov.width / 900);
    const actualRadius = (brushSize / 2) * resScale;

    if (drawTool === 'text') {
      const txt = stampText.trim();
      if (!txt) {
        setError('请先在右侧输入要添加的文字');
        return;
      }
      setError(null);
      ctx.save();
      ctx.font = `700 ${Math.round(stampFontSize * resScale)}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
      ctx.fillStyle = drawColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, pt.x, pt.y);
      ctx.restore();
      compositeDisplay();
      pushOverlaySnapshot();
      return;
    }

    drawingRef.current = true;
    lastPtRef.current = pt;

    if (drawTool === 'rect') {
      rectStartRef.current = pt;
      rectCurrentRef.current = pt;
      compositeDisplay();
      return;
    }

    if (drawTool === 'mosaic') {
      const block = Math.max(6, Math.round(mosaicBlock * resScale));
      paintMosaicAt(ctx, ov.width, ov.height, pt.x, pt.y, actualRadius, block, adj);
      compositeDisplay();
      return;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (drawTool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = actualRadius * 2.2;
    } else if (drawTool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = actualRadius * 2.4;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = Math.max(2, actualRadius * 0.65);
    }
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(pt.x + 0.1, pt.y + 0.1);
    ctx.stroke();
    ctx.restore();
    compositeDisplay();
  };

  const handleDrawPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || activeTab !== 'draw') return;
    const ov = overlayCanvasRef.current;
    const adj = adjustedCanvasRef.current;
    if (!ov || !adj) return;
    const ctx = ov.getContext('2d');
    if (!ctx) return;

    const pt = getCanvasPoint(e);
    const prev = lastPtRef.current ?? pt;
    const resScale = Math.max(0.6, ov.width / 900);
    const actualRadius = (brushSize / 2) * resScale;

    if (drawTool === 'rect') {
      rectCurrentRef.current = pt;
      compositeDisplay();
      return;
    }

    if (drawTool === 'mosaic') {
      const block = Math.max(6, Math.round(mosaicBlock * resScale));
      const dist = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      const steps = Math.max(1, Math.ceil(dist / Math.max(4, actualRadius * 0.4)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        paintMosaicAt(
          ctx,
          ov.width,
          ov.height,
          prev.x + (pt.x - prev.x) * t,
          prev.y + (pt.y - prev.y) * t,
          actualRadius,
          block,
          adj,
        );
      }
      lastPtRef.current = pt;
      compositeDisplay();
      return;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (drawTool === 'eraser') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.strokeStyle = 'rgba(0,0,0,1)';
      ctx.lineWidth = actualRadius * 2.2;
    } else if (drawTool === 'highlighter') {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.36;
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = actualRadius * 2.4;
    } else {
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = drawColor;
      ctx.lineWidth = Math.max(2, actualRadius * 0.65);
    }
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    ctx.restore();

    lastPtRef.current = pt;
    compositeDisplay();
  };

  const handleDrawPointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;

    const ov = overlayCanvasRef.current;
    if (drawTool === 'rect' && ov && rectStartRef.current && rectCurrentRef.current) {
      const s = rectStartRef.current;
      const e = rectCurrentRef.current;
      const ctx = ov.getContext('2d');
      if (ctx && Math.abs(e.x - s.x) > 2 && Math.abs(e.y - s.y) > 2) {
        ctx.fillStyle = drawColor;
        ctx.fillRect(Math.min(s.x, e.x), Math.min(s.y, e.y), Math.abs(e.x - s.x), Math.abs(e.y - s.y));
      }
      rectStartRef.current = null;
      rectCurrentRef.current = null;
    }

    lastPtRef.current = null;
    compositeDisplay();
    pushOverlaySnapshot();
  };

  // Interactive crop box dragging
  const startCropDrag = (
    e: React.PointerEvent,
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    cropDragRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      startRect: { ...cropRect },
    };
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / Math.max(1, rect.width);
    const dy = (e.clientY - drag.startY) / Math.max(1, rect.height);
    const s = drag.startRect;
    const minSize = 0.08;

    if (drag.mode === 'move') {
      setCropRect({
        x: clamp(s.x + dx, 0, 1 - s.w),
        y: clamp(s.y + dy, 0, 1 - s.h),
        w: s.w,
        h: s.h,
      });
      return;
    }

    let left = s.x;
    let top = s.y;
    let right = s.x + s.w;
    let bottom = s.y + s.h;

    if (drag.mode.includes('w')) left = clamp(s.x + dx, 0, right - minSize);
    if (drag.mode.includes('e')) right = clamp(s.x + s.w + dx, left + minSize, 1);
    if (drag.mode.includes('n')) top = clamp(s.y + dy, 0, bottom - minSize);
    if (drag.mode.includes('s')) bottom = clamp(s.y + s.h + dy, top + minSize, 1);

    let nw = right - left;
    let nh = bottom - top;
    if (cropAspect && canvasSize.w > 0 && canvasSize.h > 0) {
      const imgRatio = canvasSize.w / canvasSize.h;
      nh = clamp((nw * imgRatio) / cropAspect, minSize, 1);
      if (drag.mode.includes('n')) top = clamp(bottom - nh, 0, 1 - minSize);
      else bottom = clamp(top + nh, minSize, 1);
      nh = bottom - top;
      nw = clamp((nh * cropAspect) / imgRatio, minSize, 1);
      if (drag.mode.includes('w')) left = clamp(right - nw, 0, 1 - minSize);
      else right = clamp(left + nw, minSize, 1);
    }

    setCropRect({ x: left, y: top, w: right - left, h: bottom - top });
  };

  const endCropDrag = () => {
    cropDragRef.current = null;
  };

  const handleClearOverlay = () => {
    const ov = overlayCanvasRef.current;
    if (!ov) return;
    ov.getContext('2d')?.clearRect(0, 0, ov.width, ov.height);
    compositeDisplay();
    pushOverlaySnapshot();
    setNotice('已清空涂抹与标注');
  };

  const handleExport = async () => {
    const adj = adjustedCanvasRef.current;
    const ov = overlayCanvasRef.current;
    if (!asset || !adj || !ov) return;

    setError(null);
    setNotice(null);
    try {
      setProgress({ active: true, label: '正在导出精修文件...', current: 1, total: 1 });
      const out = document.createElement('canvas');
      out.width = adj.width;
      out.height = adj.height;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('浏览器不支持 Canvas 绘图');
      ctx.drawImage(adj, 0, 0);
      ctx.drawImage(ov, 0, 0);

      const baseName = stripExtension(asset.name);
      if (exportFormat === 'application/pdf') {
        const jpgBlob = await canvasToBlob(out, 'image/jpeg', exportQuality);
        const pdfDoc = await PDFDocument.create();
        const img = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
        const scale = Math.min(1, 595.28 / Math.max(1, out.width));
        const pw = out.width * scale;
        const ph = out.height * scale;
        const page = pdfDoc.addPage([pw, ph]);
        page.drawImage(img, { x: 0, y: 0, width: pw, height: ph });
        const pdfBytes = await pdfDoc.save();
        const outName = `${baseName}_精修.pdf`;
        downloadBytes(pdfBytes, 'application/pdf', outName);
        setNotice(`已导出 ${outName}（${formatBytes(pdfBytes.byteLength)}）`);
      } else {
        const blob = await canvasToBlob(out, exportFormat, exportQuality);
        const outName = `${baseName}_精修.${getExtensionForMime(exportFormat)}`;
        downloadBlob(blob, outName);
        setNotice(`已导出 ${outName}（${formatBytes(blob.size)}）`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          文档精修（轻量 PS）
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          支持图片与 PDF 页面精修：扫描件一键增白去灰底、自由裁剪旋转、马赛克打码、遮盖涂白、荧光高亮与文字盖章。
        </p>
      </div>

      <ProgressBanner progress={progress} />

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {!asset ? (
        <FileDropzone
          accept="image/png,image/jpeg,image/webp,.pdf,application/pdf"
          title="拖拽照片、证件、作业扫描件或 PDF 到这里"
          subtitle="非破坏式双层编辑：调色不影响打码与标注，支持按住对比原图、撤销/重做（Ctrl+Z），处理完可导出图片或 PDF。"
          onFiles={handleSelectFile}
          demoLabel="一键加载模拟拍照文档"
          onLoadDemo={() => {
            void createDemoScanImageFile().then((f) => handleSelectFile([f]));
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Canvas Studio Viewport */}
          <div className="flex flex-col space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {asset.name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {canvasSize.w} × {canvasSize.h} px
                  {asset.kind === 'pdf' ? ` · 第 ${previewPage}/${asset.pageCount} 页` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {asset.kind === 'pdf' && (asset.pageCount ?? 1) > 1 && (
                  <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      disabled={previewPage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="min-w-10 text-center tabular-nums">
                      {previewPage}/{asset.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={previewPage >= (asset.pageCount ?? 1)}
                      onClick={() => setPreviewPage((p) => Math.min(asset.pageCount ?? 1, p + 1))}
                      className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={historyMeta.index <= 0}
                  onClick={() => void restoreOverlaySnapshot(historyMeta.index - 1)}
                  title="撤销涂抹 (Ctrl+Z)"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={historyMeta.index >= historyMeta.length - 1}
                  onClick={() => void restoreOverlaySnapshot(historyMeta.index + 1)}
                  title="重做涂抹 (Ctrl+Y)"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Redo2 className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onPointerDown={() => setComparingOriginal(true)}
                  onPointerUp={() => setComparingOriginal(false)}
                  onPointerLeave={() => setComparingOriginal(false)}
                  onPointerCancel={() => setComparingOriginal(false)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                    comparingOriginal
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{comparingOriginal ? '正在显示原图' : '按住对比原图'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (asset.imageUrl) URL.revokeObjectURL(asset.imageUrl);
                    setAsset(null);
                    setError(null);
                    setNotice(null);
                  }}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  换图
                </button>
              </div>
            </div>

            <div className="checker-bg flex min-h-[420px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 p-4 select-none dark:border-slate-800">
              <div className="relative inline-block max-w-full">
                <canvas
                  ref={displayCanvasRef}
                  onPointerDown={handleDrawPointerDown}
                  onPointerMove={handleDrawPointerMove}
                  onPointerUp={handleDrawPointerUp}
                  onPointerCancel={handleDrawPointerUp}
                  className={`block max-h-[620px] max-w-full rounded-sm bg-white shadow-lg ${
                    activeTab === 'draw'
                      ? drawTool === 'text'
                        ? 'cursor-text touch-none'
                        : 'cursor-crosshair touch-none'
                      : ''
                  }`}
                />

                {/* Interactive Crop Overlay */}
                {activeTab === 'crop' && canvasSize.w > 0 && !comparingOriginal && (
                  <div
                    className="absolute inset-0 touch-none"
                    onPointerMove={handleCropPointerMove}
                    onPointerUp={endCropDrag}
                    onPointerCancel={endCropDrag}
                  >
                    {/* Dimmed outside mask */}
                    <div
                      className="pointer-events-none absolute bg-slate-950/50"
                      style={{ left: 0, top: 0, right: 0, height: `${cropRect.y * 100}%` }}
                    />
                    <div
                      className="pointer-events-none absolute bg-slate-950/50"
                      style={{
                        left: 0,
                        top: `${(cropRect.y + cropRect.h) * 100}%`,
                        right: 0,
                        bottom: 0,
                      }}
                    />
                    <div
                      className="pointer-events-none absolute bg-slate-950/50"
                      style={{
                        left: 0,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.x * 100}%`,
                        height: `${cropRect.h * 100}%`,
                      }}
                    />
                    <div
                      className="pointer-events-none absolute bg-slate-950/50"
                      style={{
                        left: `${(cropRect.x + cropRect.w) * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        right: 0,
                        height: `${cropRect.h * 100}%`,
                      }}
                    />

                    {/* Active crop box */}
                    <div
                      onPointerDown={(e) => startCropDrag(e, 'move')}
                      className="absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(37,99,235,0.85)]"
                      style={{
                        left: `${cropRect.x * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.w * 100}%`,
                        height: `${cropRect.h * 100}%`,
                      }}
                    >
                      {/* Rule-of-thirds guides */}
                      <div className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-white/40" />
                      <div className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-white/40" />
                      <div className="pointer-events-none absolute inset-y-0 left-1/3 border-l border-white/40" />
                      <div className="pointer-events-none absolute inset-y-0 left-2/3 border-l border-white/40" />

                      {/* Corner Handles */}
                      {(
                        [
                          { id: 'nw', cls: '-left-2 -top-2 cursor-nwse-resize' },
                          { id: 'ne', cls: '-right-2 -top-2 cursor-nesw-resize' },
                          { id: 'sw', cls: '-left-2 -bottom-2 cursor-nesw-resize' },
                          { id: 'se', cls: '-right-2 -bottom-2 cursor-nwse-resize' },
                        ] as const
                      ).map((handle) => (
                        <div
                          key={handle.id}
                          onPointerDown={(e) => startCropDrag(e, handle.id)}
                          className={`absolute h-4 w-4 rounded-full border-2 border-white bg-blue-600 shadow ${handle.cls}`}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {activeTab === 'draw' && (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                {drawTool === 'mosaic' && '在图片上按住拖动，即可对手机号、身份证号、姓名等区域打马赛克。'}
                {drawTool === 'rect' && '在图片上拖拽拉出实心矩形（选黑色可涂黑打码，选白色可当修正带擦掉旧字/答案）。'}
                {drawTool === 'highlighter' && '在需要标记的重点文字上拖过，呈现半透明荧光笔效果。'}
                {drawTool === 'brush' && '自由手绘批改、圈重点或签名标注。'}
                {drawTool === 'eraser' && '仅擦除你画上去的马赛克/涂抹/文字，不会破坏底层文档。'}
                {drawTool === 'text' && '输入文字后，直接点击图片上任意位置即可盖上文字标注。'}
              </p>
            )}
          </div>

          {/* Right Inspector Panel */}
          <div className="flex flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="space-y-4">
              {/* Sub-mode tabs */}
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-950">
                {(
                  [
                    { id: 'adjust', label: '调色', icon: SlidersHorizontal },
                    { id: 'crop', label: '裁剪', icon: Crop },
                    { id: 'draw', label: '涂抹', icon: PenLine },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      className={`flex items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              {activeTab === 'adjust' && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      一键文档预设
                    </label>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {ADJUST_PRESETS.map((p) => {
                        const active = adjust.preset === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setAdjust({ preset: p.id, ...p.values })}
                            className={`rounded-xl border px-3 py-2 text-left transition ${
                              active
                                ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/40'
                                : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            <p className="text-xs font-bold text-slate-900 dark:text-white">{p.label}</p>
                            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{p.desc}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    {(
                      [
                        { key: 'brightness', label: '亮度', min: -80, max: 80 },
                        { key: 'contrast', label: '对比度', min: -80, max: 80 },
                        { key: 'saturation', label: '饱和度', min: -100, max: 100 },
                        { key: 'sharpness', label: '锐化', min: 0, max: 100 },
                      ] as const
                    ).map((slider) => (
                      <div key={slider.key}>
                        <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                          <span>{slider.label}</span>
                          <span className="tabular-nums text-blue-600 dark:text-blue-400">
                            {adjust[slider.key]}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={slider.min}
                          max={slider.max}
                          step={2}
                          value={adjust[slider.key]}
                          onChange={(e) =>
                            setAdjust((prev) => ({
                              ...prev,
                              preset:
                                prev.preset === 'bw-doc' ||
                                prev.preset === 'scan-whiten' ||
                                prev.preset === 'warm'
                                  ? prev.preset
                                  : ('none' as AdjustPreset),
                              [slider.key]: parseInt(e.target.value, 10),
                            }))
                          }
                          className="mt-1 w-full accent-blue-600"
                        />
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setAdjust(DEFAULT_ADJUST)}
                    className="w-full rounded-xl border border-slate-200 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    重置所有调色
                  </button>
                </div>
              )}

              {activeTab === 'crop' && (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      旋转与翻转
                    </label>
                    <div className="mt-2 grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => applyGeometryTransform(270, false, false)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-4 w-4" />
                        左转90°
                      </button>
                      <button
                        type="button"
                        onClick={() => applyGeometryTransform(90, false, false)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <RotateCw className="h-4 w-4" />
                        右转90°
                      </button>
                      <button
                        type="button"
                        onClick={() => applyGeometryTransform(0, true, false)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <FlipHorizontal2 className="h-4 w-4" />
                        水平翻转
                      </button>
                      <button
                        type="button"
                        onClick={() => applyGeometryTransform(0, false, true)}
                        className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 py-2 text-[11px] text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <FlipVertical2 className="h-4 w-4" />
                        垂直翻转
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      裁剪比例
                    </label>
                    <div className="mt-2 grid grid-cols-3 gap-2">
                      {ASPECT_RATIOS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => selectAspectPreset(opt.ratio)}
                          className={`rounded-xl border py-2 text-xs font-medium transition ${
                            cropAspect === opt.ratio
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                    选区约：
                    <strong className="tabular-nums text-slate-900 dark:text-white">
                      {Math.round(cropRect.w * canvasSize.w)} × {Math.round(cropRect.h * canvasSize.h)}
                    </strong>{' '}
                    px
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyCrop}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700"
                  >
                    <Crop className="h-4 w-4" />
                    应用裁剪
                  </button>
                </div>
              )}

              {activeTab === 'draw' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'mosaic', label: '马赛克', icon: Grid2x2 },
                        { id: 'rect', label: '遮盖框', icon: Square },
                        { id: 'highlighter', label: '荧光笔', icon: Highlighter },
                        { id: 'brush', label: '画笔', icon: PenLine },
                        { id: 'text', label: '加文字', icon: Type },
                        { id: 'eraser', label: '橡皮擦', icon: Eraser },
                      ] as const
                    ).map((tool) => {
                      const Icon = tool.icon;
                      const active = drawTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => setDrawTool(tool.id)}
                          className={`flex flex-col items-center gap-1 rounded-xl border py-2 text-[11px] font-medium transition ${
                            active
                              ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                          {tool.label}
                        </button>
                      );
                    })}
                  </div>

                  {drawTool !== 'text' && (
                    <div>
                      <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                        <span>笔刷大小</span>
                        <span className="tabular-nums">{brushSize} px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={80}
                        step={2}
                        value={brushSize}
                        onChange={(e) => setBrushSize(parseInt(e.target.value, 10))}
                        className="mt-1 w-full accent-blue-600"
                      />
                    </div>
                  )}

                  {drawTool === 'mosaic' && (
                    <div>
                      <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                        <span>马赛克颗粒大小</span>
                        <span className="tabular-nums">{mosaicBlock} px</span>
                      </div>
                      <input
                        type="range"
                        min={6}
                        max={36}
                        step={2}
                        value={mosaicBlock}
                        onChange={(e) => setMosaicBlock(parseInt(e.target.value, 10))}
                        className="mt-1 w-full accent-blue-600"
                      />
                    </div>
                  )}

                  {drawTool === 'text' && (
                    <div className="space-y-3">
                      <div>
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                          文字内容（输入后点击左侧图片放置）
                        </label>
                        <input
                          type="text"
                          value={stampText}
                          onChange={(e) => setStampText(e.target.value)}
                          className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                          <span>字号</span>
                          <span className="tabular-nums">{stampFontSize} px</span>
                        </div>
                        <input
                          type="range"
                          min={16}
                          max={96}
                          step={2}
                          value={stampFontSize}
                          onChange={(e) => setStampFontSize(parseInt(e.target.value, 10))}
                          className="mt-1 w-full accent-blue-600"
                        />
                      </div>
                    </div>
                  )}

                  {drawTool !== 'mosaic' && drawTool !== 'eraser' && (
                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        颜色
                      </label>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2">
                        {DRAW_COLORS.map((swatch) => (
                          <button
                            key={swatch.value}
                            type="button"
                            title={swatch.label}
                            onClick={() => setDrawColor(swatch.value)}
                            className={`h-6 w-6 rounded-full border-2 transition ${
                              drawColor.toLowerCase() === swatch.value
                                ? 'scale-110 border-blue-500 ring-2 ring-blue-500/30'
                                : 'border-slate-300 shadow-xs dark:border-slate-600'
                            }`}
                            style={{ backgroundColor: swatch.value }}
                          />
                        ))}
                        <input
                          type="color"
                          value={drawColor}
                          onChange={(e) => setDrawColor(e.target.value)}
                          className="h-6 w-8 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
                        />
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleClearOverlay}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 py-2 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400 dark:hover:bg-rose-950/30"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    清空全部涂抹与文字
                  </button>
                </div>
              )}
            </div>

            {/* Export footer */}
            <div className="space-y-3 border-t border-slate-200/80 pt-4 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  导出格式
                </label>
                <select
                  value={exportFormat}
                  onChange={(e) =>
                    setExportFormat(e.target.value as ImageOutputFormat | 'application/pdf')
                  }
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="image/jpeg">JPG 图片</option>
                  <option value="image/png">PNG 无损</option>
                  <option value="image/webp">WebP 网页</option>
                  <option value="application/pdf">导出为 PDF</option>
                </select>
              </div>

              {exportFormat !== 'image/png' && (
                <div>
                  <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>导出质量</span>
                    <span className="tabular-nums">{Math.round(exportQuality * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.55}
                    max={1}
                    step={0.03}
                    value={exportQuality}
                    onChange={(e) => setExportQuality(parseFloat(e.target.value))}
                    className="mt-1 w-full accent-blue-600"
                  />
                </div>
              )}

              <button
                type="button"
                disabled={progress.active}
                onClick={handleExport}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
              >
                {exportFormat === 'application/pdf' ? (
                  <FileText className="h-4 w-4" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                导出精修{exportFormat === 'application/pdf' ? ' PDF' : '图片'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
