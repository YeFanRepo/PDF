import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  ImagePlus,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { PDFDocument } from 'pdf-lib';
import type { ProgressState } from '../types';
import {
  canvasToBlob,
  downloadBytes,
  formatBytes,
  loadImageElement,
  uid,
} from '../lib/format';
import {
  DEFAULT_SCAN_CORNERS,
  SCAN_FILTERS,
  estimateDocumentCorners,
  isValidQuad,
  warpAndFilterScan,
  type Point2D,
  type QuadCorners,
  type ScanFilter,
} from '../lib/perspective';
import { createDemoTiltedDocFile } from '../lib/demoAssets';
import { FileDropzone } from './FileDropzone';
import { FullscreenCamera } from './FullscreenCamera';
import { ProgressBanner } from './ProgressBanner';

interface ScanPage {
  id: string;
  name: string;
  url: string;
  width: number;
  height: number;
  corners: QuadCorners;
  filter: ScanFilter;
  rotation: number;
  thumbUrl: string;
}

const CORNER_LABELS = ['左上', '右上', '右下', '左下'];
const LOUPE_SIZE = 112;
const LOUPE_ZOOM = 2.6;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function makeThumbnailFromImage(img: HTMLImageElement, maxW = 140): string {
  const c = document.createElement('canvas');
  const scale = Math.min(1, maxW / Math.max(1, img.naturalWidth));
  c.width = Math.max(1, Math.round(img.naturalWidth * scale));
  c.height = Math.max(1, Math.round(img.naturalHeight * scale));
  c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.72);
}

export function ScannerTool() {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'corners' | 'preview'>('corners');

  // Export options
  const [outputName, setOutputName] = useState('扫描文档');
  const [pageSize, setPageSize] = useState<'a4' | 'auto'>('a4');
  const [marginPt, setMarginPt] = useState(16);
  const [quality, setQuality] = useState(0.86);

  // Fullscreen camera state
  const [cameraOpen, setCameraOpen] = useState(false);

  // Interactive corner stage & magnifying loupe
  const cornerStageRef = useRef<HTMLDivElement | null>(null);
  const dragCornerIdxRef = useRef<number | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loupeState, setLoupeState] = useState<{
    idx: number;
    x: number;
    y: number;
  } | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const pagesRef = useRef<ScanPage[]>([]);
  pagesRef.current = pages;

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: '',
    current: 0,
    total: 0,
  });

  const activeIndex = useMemo(
    () => (pages.length === 0 ? -1 : Math.max(0, pages.findIndex((p) => p.id === activeId))),
    [activeId, pages],
  );
  const activePage = activeIndex >= 0 ? pages[activeIndex] : null;
  const lastThumbUrl = pages.length > 0 ? pages[pages.length - 1].thumbUrl : null;

  useEffect(() => {
    return () => {
      pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);

  const loadCachedImage = useCallback(async (page: ScanPage): Promise<HTMLImageElement> => {
    const cached = imgCacheRef.current.get(page.id);
    if (cached) return cached;
    const img = await loadImageElement(page.url);
    imgCacheRef.current.set(page.id, img);
    return img;
  }, []);

  const addImageFiles = useCallback(async (files: File[], switchToCorners = true) => {
    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imageFiles.length === 0) {
      setError('请选择有效的图片文件（JPG / PNG / WebP）');
      return;
    }

    setError(null);
    setNotice(null);
    const added: ScanPage[] = [];

    for (let i = 0; i < imageFiles.length; i++) {
      const file = imageFiles[i];
      const url = URL.createObjectURL(file);
      try {
        const img = await loadImageElement(url);
        const id = uid('scan');
        imgCacheRef.current.set(id, img);
        const autoCorners = estimateDocumentCorners(img);
        added.push({
          id,
          name: file.name,
          url,
          width: img.naturalWidth,
          height: img.naturalHeight,
          corners: autoCorners,
          filter: 'magic',
          rotation: 0,
          thumbUrl: makeThumbnailFromImage(img),
        });
      } catch {
        URL.revokeObjectURL(url);
      }
    }

    if (added.length === 0) {
      setError('无法读取所选图片');
      return;
    }

    setPages((prev) => [...prev, ...added]);
    setActiveId((prev) => prev ?? added[0].id);
    if (switchToCorners) setViewMode('corners');
    setNotice(`已添加 ${added.length} 页并自动估算纸张四角。拖动圆点对齐边缘后，点击「成片预览」查看效果。`);
  }, []);

  // Clipboard paste (Ctrl+V) support for screenshots / copied photos
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (cameraOpen) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const files: File[] = [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) files.push(new File([file], `剪贴板_${Date.now()}.png`, { type: file.type }));
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void addImageFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImageFiles, cameraOpen]);

  // Arrow keys to flip between scanned pages
  useEffect(() => {
    if (pages.length <= 1 || cameraOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft' && activeIndex > 0) {
        setActiveId(pages[activeIndex - 1].id);
      } else if (e.key === 'ArrowRight' && activeIndex < pages.length - 1) {
        setActiveId(pages[activeIndex + 1].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, cameraOpen, pages]);

  // Render magnified loupe while dragging a corner dot
  useEffect(() => {
    if (!loupeState || !activePage || !loupeCanvasRef.current) return;
    const img = imgCacheRef.current.get(activePage.id);
    if (!img) return;

    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const sampleRadiusX = (LOUPE_SIZE / LOUPE_ZOOM) * (img.naturalWidth / Math.max(1, cornerStageRef.current?.clientWidth ?? 600)) * 0.5;
    const sampleRadiusY = (LOUPE_SIZE / LOUPE_ZOOM) * (img.naturalHeight / Math.max(1, cornerStageRef.current?.clientHeight ?? 450)) * 0.5;
    const cx = loupeState.x * img.naturalWidth;
    const cy = loupeState.y * img.naturalHeight;

    ctx.clearRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, LOUPE_SIZE, LOUPE_SIZE);

    ctx.drawImage(
      img,
      cx - sampleRadiusX,
      cy - sampleRadiusY,
      sampleRadiusX * 2,
      sampleRadiusY * 2,
      0,
      0,
      LOUPE_SIZE,
      LOUPE_SIZE,
    );

    // Precision crosshair
    ctx.strokeStyle = 'rgba(34, 211, 238, 0.95)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(LOUPE_SIZE / 2 - 14, LOUPE_SIZE / 2);
    ctx.lineTo(LOUPE_SIZE / 2 + 14, LOUPE_SIZE / 2);
    ctx.moveTo(LOUPE_SIZE / 2, LOUPE_SIZE / 2 - 14);
    ctx.lineTo(LOUPE_SIZE / 2, LOUPE_SIZE / 2 + 14);
    ctx.stroke();

    ctx.fillStyle = '#22d3ee';
    ctx.beginPath();
    ctx.arc(LOUPE_SIZE / 2, LOUPE_SIZE / 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }, [activePage, loupeState]);

  // Re-render flattened preview canvas whenever switching to preview or editing active page
  useEffect(() => {
    if (viewMode !== 'preview' || !activePage) return;
    let cancelled = false;
    loadCachedImage(activePage)
      .then((img) => {
        if (cancelled) return;
        const target = previewCanvasRef.current;
        if (!target) return;
        const out = warpAndFilterScan(
          img,
          activePage.corners,
          activePage.filter,
          activePage.rotation,
          1200,
        );
        target.width = out.width;
        target.height = out.height;
        target.getContext('2d')?.drawImage(out, 0, 0);
      })
      .catch(() => {
        if (!cancelled) setError('生成扫描预览失败');
      });
    return () => {
      cancelled = true;
    };
  }, [activePage, loadCachedImage, viewMode]);

  const updateActivePage = (updater: (page: ScanPage) => ScanPage) => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => (p.id === activePage.id ? updater(p) : p)));
  };

  const handleAutoDetect = async () => {
    if (!activePage) return;
    const img = await loadCachedImage(activePage);
    const detected = estimateDocumentCorners(img);
    updateActivePage((p) => ({ ...p, corners: detected }));
    setViewMode('corners');
    setNotice('已重新自动识别纸张四角（拖动圆点可配合放大镜精准微调）');
  };

  const handleCornerPointerDown = (e: React.PointerEvent, cornerIdx: number) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragCornerIdxRef.current = cornerIdx;
    if (activePage) {
      setLoupeState({ idx: cornerIdx, x: activePage.corners[cornerIdx].x, y: activePage.corners[cornerIdx].y });
    }
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = dragCornerIdxRef.current;
    if (idx === null || !activePage || !cornerStageRef.current) return;
    const rect = cornerStageRef.current.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);

    setLoupeState({ idx, x: nx, y: ny });
    updateActivePage((p) => {
      const nextCorners = [...p.corners] as QuadCorners;
      nextCorners[idx] = { x: nx, y: ny };
      return { ...p, corners: nextCorners };
    });
  };

  const handleCornerPointerUp = () => {
    dragCornerIdxRef.current = null;
    setLoupeState(null);
  };

  const movePage = (index: number, delta: number) => {
    setPages((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const found = prev.find((p) => p.id === id);
      if (found) {
        URL.revokeObjectURL(found.url);
        imgCacheRef.current.delete(id);
      }
      const next = prev.filter((p) => p.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const clearAllPages = () => {
    pages.forEach((p) => URL.revokeObjectURL(p.url));
    imgCacheRef.current.clear();
    setPages([]);
    setActiveId(null);
    setError(null);
    setNotice('已清空所有扫描页面');
  };

  const applyFilterToAll = () => {
    if (!activePage) return;
    setPages((prev) => prev.map((p) => ({ ...p, filter: activePage.filter })));
    setNotice(`已将「${SCAN_FILTERS.find((f) => f.id === activePage.filter)?.label}」应用到全部 ${pages.length} 页`);
  };

  const handleExportPdf = async () => {
    if (pages.length === 0) return;
    setError(null);
    setNotice(null);

    const invalidIdx = pages.findIndex((p) => !isValidQuad(p.corners));
    if (invalidIdx !== -1) {
      setActiveId(pages[invalidIdx].id);
      setViewMode('corners');
      setError(`第 ${invalidIdx + 1} 页的四角框选交叉或过小，请重新调整为凸四边形。`);
      return;
    }

    try {
      setProgress({ active: true, label: '正在生成扫描 PDF...', current: 0, total: pages.length });
      const pdfDoc = await PDFDocument.create();
      const A4_W = 595.28;
      const A4_H = 841.89;

      for (let i = 0; i < pages.length; i++) {
        const pageData = pages[i];
        setProgress({
          active: true,
          label: `正在拉正并增强第 ${i + 1}/${pages.length} 页...`,
          current: i + 1,
          total: pages.length,
        });

        const img = await loadCachedImage(pageData);
        const flatCanvas = warpAndFilterScan(
          img,
          pageData.corners,
          pageData.filter,
          pageData.rotation,
          1700,
        );
        const jpgBlob = await canvasToBlob(flatCanvas, 'image/jpeg', quality);
        const embedded = await pdfDoc.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));

        let pw: number;
        let ph: number;
        if (pageSize === 'a4') {
          const isLandscape = flatCanvas.width > flatCanvas.height;
          pw = isLandscape ? A4_H : A4_W;
          ph = isLandscape ? A4_W : A4_H;
        } else {
          const scale = Math.min(1, 595.28 / Math.max(1, flatCanvas.width));
          pw = flatCanvas.width * scale + marginPt * 2;
          ph = flatCanvas.height * scale + marginPt * 2;
        }

        const pdfPage = pdfDoc.addPage([pw, ph]);
        const availW = Math.max(10, pw - marginPt * 2);
        const availH = Math.max(10, ph - marginPt * 2);
        const fit = Math.min(availW / flatCanvas.width, availH / flatCanvas.height);
        const dw = flatCanvas.width * fit;
        const dh = flatCanvas.height * fit;

        pdfPage.drawImage(embedded, {
          x: (pw - dw) / 2,
          y: (ph - dh) / 2,
          width: dw,
          height: dh,
        });
      }

      const outBytes = await pdfDoc.save({ useObjectStreams: true });
      const fileName = `${outputName.trim() || '扫描文档'}.pdf`;
      downloadBytes(outBytes, 'application/pdf', fileName);
      setNotice(`已导出 ${fileName}（共 ${pages.length} 页，${formatBytes(outBytes.byteLength)}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '生成扫描 PDF 失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const quadPointsAttr = activePage
    ? activePage.corners.map((pt: Point2D) => `${pt.x * 100},${pt.y * 100}`).join(' ')
    : '';

  const maskPathD = activePage
    ? `M 0 0 H 100 V 100 H 0 Z M ${activePage.corners[0].x * 100} ${activePage.corners[0].y * 100} L ${activePage.corners[1].x * 100} ${activePage.corners[1].y * 100} L ${activePage.corners[2].x * 100} ${activePage.corners[2].y * 100} L ${activePage.corners[3].x * 100} ${activePage.corners[3].y * 100} Z`
    : '';

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            扫描文件生成 PDF
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            全屏连拍或导入照片（支持 Ctrl+V 粘贴）→ 放大镜精准对齐四角 → 智能去阴影 → 批量合成 A4 PDF。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCameraOpen(true)}
          className="btn-shimmer inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-sky-500/25 transition hover:opacity-95 sm:text-sm"
        >
          <Camera className="h-4 w-4" />
          全屏连拍扫描
        </button>
      </div>

      <ProgressBanner progress={progress} />

      {error && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="关闭提示" className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="关闭提示" className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!activePage ? (
        <FileDropzone
          accept="image/png,image/jpeg,image/webp"
          multiple
          title="拖拽纸质文件照片到这里，或点击导入 / 粘贴截图"
          subtitle="内置四角透视单应性变换（Homography）、2.6× 放大镜微调与光照归一化去阴影，100% 本地完成。"
          onFiles={(files) => void addImageFiles(files)}
          demoLabel="一键加载斜拍示例文档"
          onLoadDemo={() => {
            void createDemoTiltedDocFile().then((f) => addImageFiles([f]));
          }}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Left Workspace */}
          <div className="flex flex-col space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setViewMode('corners')}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    viewMode === 'corners'
                      ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <ScanLine className="h-3.5 w-3.5" />
                  框选拉正
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('preview')}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    viewMode === 'preview'
                      ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  成片预览
                </button>
              </div>

              {pages.length > 1 && (
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveId(pages[activeIndex - 1].id)}
                    aria-label="上一页"
                    className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="min-w-10 text-center tabular-nums font-medium">
                    {activeIndex + 1}/{pages.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeIndex >= pages.length - 1}
                    onClick={() => setActiveId(pages[activeIndex + 1].id)}
                    aria-label="下一页"
                    className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleAutoDetect()}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Wand2 className="h-3.5 w-3.5 text-blue-500 dark:text-cyan-400" />
                  自动寻边
                </button>
                <button
                  type="button"
                  onClick={() => updateActivePage((p) => ({ ...p, rotation: (p.rotation + 270) % 360 }))}
                  title="左转 90°"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => updateActivePage((p) => ({ ...p, rotation: (p.rotation + 90) % 360 }))}
                  title="右转 90°"
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateActivePage((p) => ({ ...p, corners: DEFAULT_SCAN_CORNERS }));
                    setViewMode('corners');
                  }}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  重置
                </button>
              </div>
            </div>

            <div className="checker-bg flex min-h-[420px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 p-4 select-none dark:border-slate-800">
              {viewMode === 'corners' ? (
                <div
                  ref={cornerStageRef}
                  onPointerMove={handleCornerPointerMove}
                  onPointerUp={handleCornerPointerUp}
                  onPointerCancel={handleCornerPointerUp}
                  className="relative inline-block max-w-full touch-none"
                >
                  <img
                    src={activePage.url}
                    alt={activePage.name}
                    draggable={false}
                    className="block max-h-[600px] max-w-full rounded-sm shadow-lg"
                  />

                  {/* SVG dimmed mask & perspective quad */}
                  <svg
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 h-full w-full"
                  >
                    <path d={maskPathD} fill="rgba(5, 8, 20, 0.52)" fillRule="evenodd" />
                    <polygon
                      points={quadPointsAttr}
                      fill="rgba(6, 182, 212, 0.08)"
                      stroke="#22d3ee"
                      strokeWidth="0.6"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>

                  {/* 4 Draggable Corner Handles with generous touch hit areas */}
                  {activePage.corners.map((pt, idx) => (
                    <button
                      key={CORNER_LABELS[idx]}
                      type="button"
                      aria-label={`拖动${CORNER_LABELS[idx]}角点`}
                      onPointerDown={(e) => handleCornerPointerDown(e, idx)}
                      style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                      className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center active:cursor-grabbing"
                    >
                      <span className="flex h-6.5 w-6.5 items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-blue-600 to-cyan-500 text-[10px] font-bold text-white shadow-lg shadow-cyan-500/45 ring-2 ring-cyan-400/55 transition-transform hover:scale-110">
                        {idx + 1}
                      </span>
                    </button>
                  ))}

                  {/* Precision 2.6× Magnifying Loupe (offset away from finger/cursor) */}
                  {loupeState && (
                    <div
                      style={{
                        left: `${loupeState.x * 100}%`,
                        top: `${loupeState.y * 100}%`,
                        transform: `translate(${loupeState.x > 0.72 ? '-115%' : loupeState.x < 0.28 ? '15%' : '-50%'}, ${loupeState.y < 0.28 ? '36px' : 'calc(-100% - 36px)'})`,
                      }}
                      className="pointer-events-none absolute z-30 overflow-hidden rounded-full border-[3px] border-cyan-400 bg-slate-950 shadow-2xl ring-2 ring-black/40"
                    >
                      <canvas
                        ref={loupeCanvasRef}
                        width={LOUPE_SIZE}
                        height={LOUPE_SIZE}
                        className="block h-28 w-28"
                      />
                    </div>
                  )}
                </div>
              ) : (
                <canvas
                  ref={previewCanvasRef}
                  className="max-h-[600px] max-w-full rounded-sm bg-white shadow-2xl"
                />
              )}
            </div>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400">
              {viewMode === 'corners'
                ? '拖动 1-4 号圆点时会自动弹出放大镜，松手后切换「成片预览」查看透视拉正效果。'
                : '当前展示的是真实 Homography 透视拉正 + 光照去阴影增强后的成片效果。'}
            </p>
          </div>

          {/* Right Panel: Filters, Page Queue, Export */}
          <div className="flex flex-col justify-between space-y-5 rounded-2xl border border-slate-200 bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="space-y-4">
              {/* Filter selector */}
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    扫描增强滤镜
                  </label>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      onClick={applyFilterToAll}
                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-300"
                    >
                      应用到全部页
                    </button>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {SCAN_FILTERS.map((f) => {
                    const active = activePage.filter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          updateActivePage((p) => ({ ...p, filter: f.id }));
                          setViewMode('preview');
                        }}
                        className={`rounded-xl border px-3 py-2 text-left transition ${
                          active
                            ? 'border-cyan-500 bg-cyan-50/70 ring-1 ring-cyan-500/30 dark:border-cyan-400 dark:bg-cyan-950/40'
                            : 'border-slate-200 hover:border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-white">{f.label}</p>
                        <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{f.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Multi-page Queue */}
              <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    已扫描 ({pages.length})
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2 py-1 text-[11px] font-semibold text-cyan-700 transition hover:bg-cyan-500 hover:text-white dark:text-cyan-300"
                    >
                      <Camera className="h-3 w-3" />
                      连拍
                    </button>
                    <button
                      type="button"
                      onClick={() => void createDemoTiltedDocFile().then((f) => addImageFiles([f]))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Sparkles className="h-3 w-3 text-cyan-500" />
                      示例
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:text-cyan-300">
                      <ImagePlus className="h-3 w-3" />
                      加图
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        multiple
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files) void addImageFiles(Array.from(e.target.files));
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto pr-1">
                  {pages.map((p, idx) => {
                    const isCurrent = p.id === activePage.id;
                    return (
                      <div
                        key={p.id}
                        className={`flex items-center gap-2.5 rounded-xl border p-2 transition ${
                          isCurrent
                            ? 'border-cyan-500 bg-cyan-50/40 dark:border-cyan-400/70 dark:bg-cyan-950/30'
                            : 'border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveId(p.id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <img
                            src={p.thumbUrl}
                            alt={p.name}
                            className="h-12 w-10 shrink-0 rounded border border-slate-200 bg-white object-cover dark:border-slate-700"
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                              第 {idx + 1} 页 · {p.name}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">
                              {SCAN_FILTERS.find((f) => f.id === p.filter)?.label}
                              {p.rotation ? ` · ${p.rotation}°` : ''}
                            </p>
                          </div>
                        </button>
                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => movePage(idx, -1)}
                            title="上移"
                            className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pages.length - 1}
                            onClick={() => movePage(idx, 1)}
                            title="下移"
                            className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30 dark:hover:bg-slate-800"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removePage(p.id)}
                            title="删除此页"
                            className="rounded p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={clearAllPages}
                    className="mt-2 w-full rounded-xl py-1.5 text-[11px] font-medium text-rose-500 transition hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    清空全部 {pages.length} 页
                  </button>
                )}
              </div>
            </div>

            {/* Export PDF Settings */}
            <div className="space-y-3 border-t border-slate-200/80 pt-4 dark:border-slate-800">
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  导出文件名
                </label>
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(e.target.value as 'a4' | 'auto')}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value="a4">统一 A4 纸</option>
                  <option value="auto">自适应纸张</option>
                </select>
                <select
                  value={marginPt}
                  onChange={(e) => setMarginPt(parseInt(e.target.value, 10))}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  <option value={0}>无白边</option>
                  <option value={16}>小边距</option>
                  <option value={32}>标准边距</option>
                </select>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>导出清晰度 / 压缩质量</span>
                  <span className="tabular-nums">{Math.round(quality * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.55}
                  max={0.96}
                  step={0.03}
                  value={quality}
                  onChange={(e) => setQuality(parseFloat(e.target.value))}
                  className="mt-1 w-full accent-cyan-500"
                />
              </div>

              <button
                type="button"
                disabled={progress.active || pages.length === 0}
                onClick={handleExportPdf}
                className="btn-shimmer inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-cyan-500 px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-blue-600/25 transition hover:opacity-95 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                导出扫描 PDF（{pages.length} 页）
              </button>

              <p className="flex items-center justify-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3 w-3" />
                全流程本地计算，不上传任何照片
              </p>
            </div>
          </div>
        </div>
      )}

      {/* True Full-Screen Native-Style Camera Scanner */}
      <FullscreenCamera
        open={cameraOpen}
        existingCount={pages.length}
        lastThumbUrl={lastThumbUrl}
        onClose={() => setCameraOpen(false)}
        onCapture={(file) => addImageFiles([file], false)}
        onImportFiles={(files) => addImageFiles(files, true)}
      />
    </div>
  );
}
