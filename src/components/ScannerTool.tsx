import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  CheckCircle2,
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

  // Live camera modal state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Interactive preview & drag refs
  const cornerStageRef = useRef<HTMLDivElement | null>(null);
  const dragCornerIdxRef = useRef<number | null>(null);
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

  const activePage = useMemo(
    () => pages.find((p) => p.id === activeId) ?? pages[0] ?? null,
    [activeId, pages],
  );

  // Cleanup object URLs & camera stream on unmount
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      pagesRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, [stopCamera]);

  const loadCachedImage = useCallback(async (page: ScanPage): Promise<HTMLImageElement> => {
    const cached = imgCacheRef.current.get(page.id);
    if (cached) return cached;
    const img = await loadImageElement(page.url);
    imgCacheRef.current.set(page.id, img);
    return img;
  }, []);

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

  const addImageFiles = async (files: File[]) => {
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
    setViewMode('corners');
    setNotice(`已添加 ${added.length} 页并自动估算纸张四角。拖拽圆点对齐边缘后，点击「成片预览」查看效果。`);
  };

  const openCamera = async () => {
    setCameraError(null);
    setCameraOpen(true);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('当前浏览器不支持摄像头调用，请直接使用“上传图片/拍照”按钮。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch {
      setCameraError('无法打开摄像头（可能未授权或无可用设备），你仍可点击「选择图片」从相册或系统相机导入。');
    }
  };

  const closeCamera = () => {
    stopCamera();
    setCameraOpen(false);
    setCameraError(null);
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const c = document.createElement('canvas');
    c.width = video.videoWidth;
    c.height = video.videoHeight;
    c.getContext('2d')?.drawImage(video, 0, 0, c.width, c.height);
    const blob = await canvasToBlob(c, 'image/jpeg', 0.92);
    const file = new File([blob], `拍照扫描_${pages.length + 1}.jpg`, { type: 'image/jpeg' });
    await addImageFiles([file]);
    closeCamera();
  };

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
    setNotice('已重新自动识别纸张四角（如需微调可继续拖动蓝色圆点）');
  };

  const handleCornerPointerDown = (e: React.PointerEvent, cornerIdx: number) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragCornerIdxRef.current = cornerIdx;
  };

  const handleCornerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const idx = dragCornerIdxRef.current;
    if (idx === null || !activePage || !cornerStageRef.current) return;
    const rect = cornerStageRef.current.getBoundingClientRect();
    const nx = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const ny = clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1);

    updateActivePage((p) => {
      const nextCorners = [...p.corners] as QuadCorners;
      nextCorners[idx] = { x: nx, y: ny };
      return { ...p, corners: nextCorners };
    });
  };

  const handleCornerPointerUp = () => {
    dragCornerIdxRef.current = null;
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
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            扫描文件生成 PDF（网页版扫描全能）
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            手机拍照或导入斜拍照片 → 自动/手动四角透视拉正 → 消除灯影提亮纸面 → 批量合成高清 A4 PDF。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void openCamera()}
          className="btn-shimmer inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-800 transition hover:bg-cyan-500 hover:text-white sm:text-sm dark:text-cyan-300"
        >
          <Camera className="h-4 w-4" />
          打开摄像头拍照
        </button>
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

      {!activePage ? (
        <FileDropzone
          accept="image/png,image/jpeg,image/webp"
          multiple
          title="拖拽纸质文件照片到这里，或点击选择/拍照上传"
          subtitle="支持多页批量导入，内置四角透视单应性变换（Homography）与光照归一化去阴影算法，100% 本地完成。"
          onFiles={addImageFiles}
          demoLabel="一键加载斜拍示例文档"
          onLoadDemo={() => {
            void createDemoTiltedDocFile().then((f) => addImageFiles([f]));
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Workspace */}
          <div className="flex flex-col space-y-3 lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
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
                  重置四角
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

                  {/* 4 Draggable Corner Handles */}
                  {activePage.corners.map((pt, idx) => (
                    <button
                      key={CORNER_LABELS[idx]}
                      type="button"
                      aria-label={`拖动${CORNER_LABELS[idx]}角点`}
                      onPointerDown={(e) => handleCornerPointerDown(e, idx)}
                      style={{ left: `${pt.x * 100}%`, top: `${pt.y * 100}%` }}
                      className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 border-white bg-gradient-to-br from-blue-600 to-cyan-500 text-[10px] font-bold text-white shadow-lg shadow-cyan-500/40 ring-2 ring-cyan-400/50 transition-transform hover:scale-110 active:cursor-grabbing active:scale-125"
                    >
                      {idx + 1}
                    </button>
                  ))}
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
                ? '拖动 1-4 号圆点（左上→右上→右下→左下）对齐纸张四角，再切换「成片预览」查看透视拉正效果。'
                : '当前展示的是真实 Homography 透视拉正 + 光照去阴影增强后的成片效果，直接导出即为清晰扫描 PDF。'}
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
                    已扫描页面 ({pages.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void createDemoTiltedDocFile().then((f) => addImageFiles([f]))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <Sparkles className="h-3 w-3 text-cyan-500" />
                      示例页
                    </button>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-600 hover:text-white dark:text-cyan-300">
                      <ImagePlus className="h-3 w-3" />
                      加页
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

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onClick={closeCamera}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-700 bg-slate-950 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Camera className="h-4 w-4 text-cyan-400" />
                摄像头实时扫描拍照
              </div>
              <button
                type="button"
                onClick={closeCamera}
                aria-label="关闭摄像头"
                className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative flex aspect-[4/3] items-center justify-center bg-black">
              {cameraError ? (
                <div className="max-w-sm px-6 text-center text-sm leading-relaxed text-slate-300">
                  <p>{cameraError}</p>
                  <label className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">
                    <ImagePlus className="h-4 w-4" />
                    从系统相机 / 相册选择
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) {
                          void addImageFiles(Array.from(e.target.files));
                          closeCamera();
                        }
                      }}
                    />
                  </label>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    autoPlay
                    className="h-full w-full object-contain"
                  />
                  <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-dashed border-cyan-400/70" />
                </>
              )}
            </div>

            {!cameraError && (
              <div className="flex items-center justify-center gap-3 border-t border-slate-800 px-5 py-4">
                <button
                  type="button"
                  onClick={() => void captureFromCamera()}
                  className="btn-shimmer inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-7 py-2.5 text-sm font-bold text-white shadow-lg shadow-cyan-500/30"
                >
                  <Camera className="h-4 w-4" />
                  立即拍摄这一页
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
