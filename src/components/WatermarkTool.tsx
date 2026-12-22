import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ShieldAlert } from 'lucide-react';
import type { ProgressState, WatermarkConfig } from '../types';
import { downloadBlob, downloadBytes, formatBytes, loadImageElement, stripExtension } from '../lib/format';
import { getPdfPageCount, renderSinglePdfPageToCanvas, watermarkPdf } from '../lib/pdfEngine';
import { createDemoScanImageFile } from '../lib/demoAssets';
import {
  DEFAULT_WATERMARK,
  WATERMARK_COLORS,
  WATERMARK_PRESETS,
  exportWatermarkedImage,
  renderWatermarkPreviewCanvas,
} from '../lib/watermark';
import { FileDropzone } from './FileDropzone';
import { ProgressBanner } from './ProgressBanner';

interface InputAsset {
  kind: 'pdf' | 'image';
  name: string;
  size: number;
  pdfBytes?: Uint8Array;
  pageCount?: number;
  imageEl?: HTMLImageElement;
  imageUrl?: string;
}

export function WatermarkTool() {
  const [asset, setAsset] = useState<InputAsset | null>(null);
  const [previewPage, setPreviewPage] = useState(1);
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [config, setConfig] = useState<WatermarkConfig>(DEFAULT_WATERMARK);
  const [flattenPdf, setFlattenPdf] = useState(true);
  const [imgOutputMime, setImgOutputMime] = useState<'image/jpeg' | 'image/png'>('image/jpeg');

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: '',
    current: 0,
    total: 0,
  });

  useEffect(() => {
    return () => {
      if (asset?.imageUrl) URL.revokeObjectURL(asset.imageUrl);
    };
  }, [asset?.imageUrl]);

  // Clipboard paste (Ctrl+V) support for ID/document screenshots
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

  // Render raw PDF page into offscreen source canvas whenever file or previewPage changes
  useEffect(() => {
    if (!asset || asset.kind !== 'pdf' || !asset.pdfBytes) return;
    let cancelled = false;
    renderSinglePdfPageToCanvas(asset.pdfBytes, previewPage, 900)
      .then(({ canvas }) => {
        if (!cancelled) setSourceCanvas(canvas);
      })
      .catch(() => {
        if (!cancelled) setError('预览渲染失败');
      });
    return () => {
      cancelled = true;
    };
  }, [asset, previewPage]);

  // Redraw live watermark preview instantaneously when config or source changes
  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!target || !asset) return;
    if (asset.kind === 'image' && asset.imageEl) {
      renderWatermarkPreviewCanvas(target, asset.imageEl, config);
    } else if (asset.kind === 'pdf' && sourceCanvas) {
      renderWatermarkPreviewCanvas(target, sourceCanvas, config);
    }
  }, [asset, sourceCanvas, config]);

  const handleSelectFile = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    setError(null);
    setNotice(null);

    if (asset?.imageUrl) {
      URL.revokeObjectURL(asset.imageUrl);
    }
    setSourceCanvas(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      setError('请选择 PDF 文件或 JPG / PNG / WebP 图片');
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
        const imageEl = await loadImageElement(url);
        setAsset({ kind: 'image', name: file.name, size: file.size, imageEl, imageUrl: url });
      }
    } catch {
      setError('读取文件失败，请确认文件未损坏或未加密');
    }
  };

  const handleExport = async () => {
    if (!asset) return;
    if (!config.text.trim()) {
      setError('请输入水印文字');
      return;
    }
    setError(null);
    setNotice(null);

    try {
      if (asset.kind === 'image' && asset.imageEl) {
        setProgress({ active: true, label: '正在导出带水印图片...', current: 1, total: 1 });
        const blob = await exportWatermarkedImage(asset.imageEl, config, imgOutputMime, 0.92);
        const ext = imgOutputMime === 'image/png' ? 'png' : 'jpg';
        const outName = `${stripExtension(asset.name)}_已加水印.${ext}`;
        downloadBlob(blob, outName);
        setNotice(`已导出 ${outName}（${formatBytes(blob.size)}）`);
      } else if (asset.kind === 'pdf' && asset.pdfBytes) {
        const total = asset.pageCount ?? 1;
        setProgress({ active: true, label: '正在给 PDF 添加水印...', current: 0, total });
        const outBytes = await watermarkPdf(asset.pdfBytes, config, flattenPdf, (c, t, label) => {
          setProgress({ active: true, label: label ?? '正在处理...', current: c, total: t });
        });
        const outName = `${stripExtension(asset.name)}_已加水印.pdf`;
        downloadBytes(outBytes, 'application/pdf', outName);
        setNotice(`已导出 ${outName}（${formatBytes(outBytes.byteLength)}）`);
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
          证件 / 文档防盗用水印
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          支持 PDF 及身份证、学生证、营业执照照片 · 纯本地平铺中文水印，实时预览，保护个人隐私绝不上传。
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
          accept=".pdf,application/pdf,image/png,image/jpeg,image/webp"
          title="拖拽 PDF 或证件照片到这里，或点击选择"
          subtitle="强烈推荐给身份证、学生证、简历、合同扫描件加上「仅用于XX办理，他用无效」斜向水印。"
          onFiles={handleSelectFile}
          demoLabel="一键加载模拟证件图"
          onLoadDemo={() => {
            void createDemoScanImageFile().then((f) => handleSelectFile([f]));
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-5">
          {/* Live Preview */}
          <div className="flex flex-col space-y-3 lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {asset.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {asset.kind === 'pdf' ? `PDF · 共 ${asset.pageCount} 页` : '图片文件'} ·{' '}
                  {formatBytes(asset.size)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {asset.kind === 'pdf' && (asset.pageCount ?? 1) > 1 && (
                  <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-1.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      disabled={previewPage <= 1}
                      onClick={() => setPreviewPage((p) => Math.max(1, p - 1))}
                      className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="min-w-12 text-center tabular-nums">
                      {previewPage} / {asset.pageCount}
                    </span>
                    <button
                      type="button"
                      disabled={previewPage >= (asset.pageCount ?? 1)}
                      onClick={() => setPreviewPage((p) => Math.min(asset.pageCount ?? 1, p + 1))}
                      className="rounded p-0.5 hover:bg-white disabled:opacity-35 dark:hover:bg-slate-700"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (asset.imageUrl) URL.revokeObjectURL(asset.imageUrl);
                    setAsset(null);
                    setSourceCanvas(null);
                    setError(null);
                    setNotice(null);
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  更换文件
                </button>
              </div>
            </div>

            <div className="checker-bg flex min-h-[380px] items-center justify-center overflow-hidden rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
              <canvas
                ref={previewCanvasRef}
                className="max-h-[600px] max-w-full rounded-md bg-white shadow-lg"
              />
            </div>
          </div>

          {/* Controls */}
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-2 dark:border-slate-800 dark:bg-slate-900/80">
            <div>
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                水印文字（支持中文）
              </label>
              <textarea
                rows={2}
                value={config.text}
                onChange={(e) => setConfig((prev) => ({ ...prev, text: e.target.value }))}
                placeholder="输入水印文字..."
                className="mt-1.5 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {WATERMARK_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, text: preset.text, color: preset.color }))
                    }
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-800 dark:text-slate-100">颜色</label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {WATERMARK_COLORS.map((swatch) => (
                  <button
                    key={swatch.value}
                    type="button"
                    title={swatch.label}
                    onClick={() => setConfig((prev) => ({ ...prev, color: swatch.value }))}
                    className={`h-7 w-7 rounded-full border-2 transition ${
                      config.color.toLowerCase() === swatch.value
                        ? 'scale-110 border-blue-500 ring-2 ring-blue-500/30'
                        : 'border-white shadow-sm dark:border-slate-700'
                    }`}
                    style={{ backgroundColor: swatch.value }}
                  />
                ))}
                <input
                  type="color"
                  value={config.color}
                  onChange={(e) => setConfig((prev) => ({ ...prev, color: e.target.value }))}
                  className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-transparent p-0.5 dark:border-slate-700"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>字号</span>
                  <span className="tabular-nums">{config.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={14}
                  max={56}
                  step={1}
                  value={config.fontSize}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, fontSize: parseInt(e.target.value, 10) }))
                  }
                  className="mt-1.5 w-full accent-blue-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>透明度</span>
                  <span className="tabular-nums">{Math.round(config.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.08}
                  max={0.75}
                  step={0.02}
                  value={config.opacity}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, opacity: parseFloat(e.target.value) }))
                  }
                  className="mt-1.5 w-full accent-blue-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>倾斜角度</span>
                  <span className="tabular-nums">{config.angle}°</span>
                </div>
                <input
                  type="range"
                  min={-60}
                  max={60}
                  step={5}
                  value={config.angle}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, angle: parseInt(e.target.value, 10) }))
                  }
                  className="mt-1.5 w-full accent-blue-600"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>平铺间距</span>
                  <span className="tabular-nums">{config.gapX}px</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={260}
                  step={10}
                  value={config.gapX}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setConfig((prev) => ({ ...prev, gapX: val, gapY: Math.round(val * 0.9) }));
                  }}
                  className="mt-1.5 w-full accent-blue-600"
                />
              </div>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={config.bold}
                onChange={(e) => setConfig((prev) => ({ ...prev, bold: e.target.checked }))}
                className="h-4 w-4 rounded accent-blue-600"
              />
              <span>文字加粗显示</span>
            </label>

            {asset.kind === 'pdf' ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                  <input
                    type="checkbox"
                    checked={flattenPdf}
                    onChange={(e) => setFlattenPdf(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded accent-emerald-600"
                  />
                  <div>
                    <span className="flex items-center gap-1 font-semibold">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      防擦除合并图层（证件推荐开启）
                    </span>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-800/80 dark:text-emerald-300/80">
                      将水印直接融入画面像素，他人无法用 PDF 编辑器一键选中删除水印；关闭则保留原 PDF 矢量文字。
                    </p>
                  </div>
                </label>
              </div>
            ) : (
              <div>
                <label className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  导出图片格式
                </label>
                <div className="mt-1.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImgOutputMime('image/jpeg')}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      imgOutputMime === 'image/jpeg'
                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    JPG（推荐）
                  </button>
                  <button
                    type="button"
                    onClick={() => setImgOutputMime('image/png')}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      imgOutputMime === 'image/png'
                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    PNG（无损）
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={progress.active || !config.text.trim()}
              onClick={handleExport}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              导出带水印{asset.kind === 'pdf' ? ' PDF' : '图片'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
