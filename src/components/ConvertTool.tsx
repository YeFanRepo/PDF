import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FileImage,
  FileText,
  ImagePlus,
  Trash2,
} from 'lucide-react';
import type { ImageInputItem, ImageOutputFormat, ProgressState } from '../types';
import {
  downloadBlob,
  downloadBytes,
  formatBytes,
  loadImageElement,
  parsePageRange,
  stripExtension,
  uid,
} from '../lib/format';
import { getPdfPageCount, imagesToPdf, pdfToImages } from '../lib/pdfEngine';
import { createDemoPdfFile, createDemoScanImageFile } from '../lib/demoAssets';
import { FileDropzone } from './FileDropzone';
import { ProgressBanner } from './ProgressBanner';

export function ConvertTool() {
  const [subMode, setSubMode] = useState<'pdf-to-img' | 'img-to-pdf'>('pdf-to-img');

  // PDF -> Images state
  const [pdfFile, setPdfFile] = useState<{ name: string; size: number; bytes: Uint8Array; pageCount: number } | null>(null);
  const [imgFormat, setImgFormat] = useState<ImageOutputFormat>('image/png');
  const [imgScale, setImgScale] = useState(2);
  const [imgQuality, setImgQuality] = useState(0.92);
  const [exportMode, setExportMode] = useState<'zip' | 'long'>('zip');
  const [longGap, setLongGap] = useState(16);
  const [longBg, setLongBg] = useState('#f1f5f9');
  const [rangeText, setRangeText] = useState('');

  // Images -> PDF state
  const [images, setImages] = useState<ImageInputItem[]>([]);
  const [pageSize, setPageSize] = useState<'auto' | 'a4'>('a4');
  const [orientation, setOrientation] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [marginPt, setMarginPt] = useState(24);
  const [imgPdfName, setImgPdfName] = useState('图片合成文档');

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
      images.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectPdf = async (files: File[]) => {
    const file = files[0];
    if (!file || (!file.type.includes('pdf') && !file.name.toLowerCase().endsWith('.pdf'))) {
      setError('请选择有效的 PDF 文件');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pageCount = await getPdfPageCount(bytes);
      setPdfFile({ name: file.name, size: file.size, bytes, pageCount });
      setRangeText('');
    } catch {
      setError('读取 PDF 失败，请确认文件未损坏或未加密');
    }
  };

  const handleExportImages = async () => {
    if (!pdfFile) return;
    setError(null);
    setNotice(null);
    let pageIndices: number[] | undefined;
    if (rangeText.trim()) {
      pageIndices = parsePageRange(rangeText, pdfFile.pageCount);
      if (pageIndices.length === 0) {
        setError(`页码范围无效（共 ${pdfFile.pageCount} 页），示例：1-3, 5`);
        return;
      }
    }

    try {
      setProgress({ active: true, label: '正在转换...', current: 0, total: pdfFile.pageCount });
      const result = await pdfToImages(
        pdfFile.bytes,
        pdfFile.name,
        {
          format: imgFormat,
          scale: imgScale,
          quality: imgQuality,
          mode: exportMode,
          gap: longGap,
          bgColor: longBg,
          pageIndices,
        },
        (c, t, label) => setProgress({ active: true, label: label ?? '正在转换...', current: c, total: t }),
      );
      downloadBlob(result.blob, result.outputName);
      setNotice(`导出成功：${result.outputName}（${formatBytes(result.blob.size)}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '转换图片失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const handleAddImages = async (files: File[]) => {
    const imgFiles = files.filter((f) => f.type.startsWith('image/'));
    if (imgFiles.length === 0) {
      setError('请选择 PNG、JPG 或 WebP 图片');
      return;
    }
    setError(null);
    setNotice(null);

    const added: ImageInputItem[] = [];
    for (const file of imgFiles) {
      const url = URL.createObjectURL(file);
      try {
        const el = await loadImageElement(url);
        added.push({
          id: uid('img'),
          name: file.name,
          size: file.size,
          file,
          previewUrl: url,
          width: el.naturalWidth,
          height: el.naturalHeight,
        });
      } catch {
        URL.revokeObjectURL(url);
      }
    }

    if (images.length === 0 && added.length === 1) {
      setImgPdfName(stripExtension(added[0].name));
    }
    setImages((prev) => [...prev, ...added]);
  };

  const moveImage = (index: number, delta: number) => {
    setImages((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const removeImage = (id: string) => {
    setImages((prev) => {
      const found = prev.find((i) => i.id === id);
      if (found) URL.revokeObjectURL(found.previewUrl);
      return prev.filter((i) => i.id !== id);
    });
  };

  const handleExportPdfFromImages = async () => {
    if (images.length === 0) return;
    setError(null);
    setNotice(null);
    try {
      setProgress({ active: true, label: '正在合成 PDF...', current: 0, total: images.length });
      const bytes = await imagesToPdf(
        images,
        { pageSize, orientation, marginPt },
        (c, t, label) => setProgress({ active: true, label: label ?? '正在合成...', current: c, total: t }),
      );
      const outName = `${imgPdfName.trim() || '图片合成文档'}.pdf`;
      downloadBytes(bytes, 'application/pdf', outName);
      setNotice(`已合成 ${outName}（${images.length} 页，${formatBytes(bytes.byteLength)}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '合成 PDF 失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            图片与 PDF 双向互转
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            PDF 批量导出高清图片 / 一键拼接长图，或将多张照片/截图快速合成规范 A4 PDF。
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => {
              setSubMode('pdf-to-img');
              setError(null);
              setNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
              subMode === 'pdf-to-img'
                ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <FileImage className="h-4 w-4" />
            PDF 转图片 / 长图
          </button>
          <button
            type="button"
            onClick={() => {
              setSubMode('img-to-pdf');
              setError(null);
              setNotice(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition sm:text-sm ${
              subMode === 'img-to-pdf'
                ? 'bg-white text-blue-600 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <FileText className="h-4 w-4" />
            图片转 PDF
          </button>
        </div>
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

      {subMode === 'pdf-to-img' ? (
        !pdfFile ? (
          <FileDropzone
            accept=".pdf,application/pdf"
            title="拖拽 PDF 文件到这里，或点击选择"
            subtitle="支持导出 PNG / JPG / WebP 单页图片 ZIP，或者直接垂直拼接成一张适合手机浏览的长图。"
            onFiles={handleSelectPdf}
            demoLabel="加载 4 页示例 PDF"
            onLoadDemo={() => {
              void createDemoPdfFile(4).then((f) => handleSelectPdf([f]));
            }}
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{pdfFile.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    共 {pdfFile.pageCount} 页 · {formatBytes(pdfFile.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPdfFile(null);
                    setNotice(null);
                    setError(null);
                  }}
                  className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  更换文件
                </button>
              </div>

              <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/80">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    导出方式
                  </label>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setExportMode('zip')}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                        exportMode === 'zip'
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      逐页导出 (ZIP)
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportMode('long')}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                        exportMode === 'long'
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      拼成一张长图
                    </button>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    图片格式
                  </label>
                  <select
                    value={imgFormat}
                    onChange={(e) => setImgFormat(e.target.value as ImageOutputFormat)}
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="image/png">PNG（无损最清晰）</option>
                    <option value="image/jpeg">JPG（体积更小，兼容好）</option>
                    <option value="image/webp">WebP（网页高压缩）</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    清晰度倍率：{imgScale}x
                  </label>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[
                      { v: 1, label: '1x 标准' },
                      { v: 2, label: '2x 高清' },
                      { v: 3, label: '3x 超清' },
                    ].map((opt) => (
                      <button
                        key={opt.v}
                        type="button"
                        onClick={() => setImgScale(opt.v)}
                        className={`rounded-xl border px-2 py-2 text-xs font-medium transition ${
                          imgScale === opt.v
                            ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    页码范围（留空则全部导出）
                  </label>
                  <input
                    type="text"
                    value={rangeText}
                    onChange={(e) => setRangeText(e.target.value)}
                    placeholder={`共 ${pdfFile.pageCount} 页，如 1-3, 5`}
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                {imgFormat !== 'image/png' && (
                  <div className="sm:col-span-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      压缩质量：{Math.round(imgQuality * 100)}%
                    </label>
                    <input
                      type="range"
                      min={0.5}
                      max={1}
                      step={0.02}
                      value={imgQuality}
                      onChange={(e) => setImgQuality(parseFloat(e.target.value))}
                      className="mt-2 w-full accent-blue-600"
                    />
                  </div>
                )}

                {exportMode === 'long' && (
                  <>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        页面间距：{longGap} px
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={48}
                        step={4}
                        value={longGap}
                        onChange={(e) => setLongGap(parseInt(e.target.value, 10))}
                        className="mt-2 w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        背景底色
                      </label>
                      <div className="mt-2 flex items-center gap-2">
                        {[
                          { label: '浅灰', val: '#f1f5f9' },
                          { label: '纯白', val: '#ffffff' },
                          { label: '深黑', val: '#0f172a' },
                        ].map((c) => (
                          <button
                            key={c.val}
                            type="button"
                            onClick={() => setLongBg(c.val)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs ${
                              longBg === c.val
                                ? 'border-blue-500 font-semibold text-blue-700 dark:text-blue-300'
                                : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-slate-300"
                              style={{ backgroundColor: c.val }}
                            />
                            {c.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">导出说明</h3>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  <li>• 仅 1 页时直接下载图片文件，多页自动打包为 ZIP。</li>
                  <li>• 长图模式会自动限制最大像素高度，避免手机微信/相册打开空白。</li>
                  <li>• 推荐证件/作业截图用 <strong>2x 高清 + PNG</strong>，长图发朋友圈用 <strong>JPG 88%</strong>。</li>
                </ul>
              </div>

              <button
                type="button"
                disabled={progress.active}
                onClick={handleExportImages}
                className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {exportMode === 'long' ? '生成并下载长图' : '转换并下载图片'}
              </button>
            </div>
          </div>
        )
      ) : images.length === 0 ? (
        <FileDropzone
          accept="image/png,image/jpeg,image/webp"
          multiple
          title="拖拽一张或多张图片到这里，或点击选择"
          subtitle="支持 JPG、PNG、WebP 格式，自动兼容透明底与常见照片方向，合成为一份清晰的 PDF。"
          onFiles={handleAddImages}
          demoLabel="加载示例文档图片"
          onLoadDemo={() => {
            void createDemoScanImageFile().then((f) => handleAddImages([f]));
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                <ImagePlus className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                继续添加图片 ({images.length})
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleAddImages(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  images.forEach((item) => URL.revokeObjectURL(item.previewUrl));
                  setImages([]);
                }}
                className="rounded-xl px-3 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                清空列表
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {images.map((item, idx) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/80"
                >
                  <img
                    src={item.previewUrl}
                    alt={item.name}
                    className="h-20 w-16 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-cover dark:border-slate-700"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {idx + 1}. {item.name}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {item.width} × {item.height} · {formatBytes(item.size)}
                    </p>
                    <div className="mt-2 flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveImage(idx, -1)}
                        title="上移"
                        className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === images.length - 1}
                        onClick={() => moveImage(idx, 1)}
                        title="下移"
                        className="rounded-lg border border-slate-200 p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-35 dark:border-slate-700 dark:text-slate-300"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeImage(item.id)}
                        title="移除"
                        className="ml-auto rounded-lg p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">PDF 页面设置</h3>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                输出文件名
              </label>
              <input
                type="text"
                value={imgPdfName}
                onChange={(e) => setImgPdfName(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                纸张尺寸
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPageSize('a4')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    pageSize === 'a4'
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  统一 A4
                </button>
                <button
                  type="button"
                  onClick={() => setPageSize('auto')}
                  className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    pageSize === 'auto'
                      ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  自适应原图比例
                </button>
              </div>
            </div>

            {pageSize === 'a4' && (
              <div>
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  页面方向
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {[
                    { id: 'auto', label: '自动' },
                    { id: 'portrait', label: '竖版' },
                    { id: 'landscape', label: '横版' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOrientation(opt.id as 'auto' | 'portrait' | 'landscape')}
                      className={`rounded-xl border px-2 py-2 text-xs font-medium transition ${
                        orientation === opt.id
                          ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                页边距：{marginPt} pt
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {[
                  { v: 0, label: '无边距' },
                  { v: 24, label: '适中' },
                  { v: 48, label: '宽松' },
                ].map((opt) => (
                  <button
                    key={opt.v}
                    type="button"
                    onClick={() => setMarginPt(opt.v)}
                    className={`rounded-xl border px-2 py-2 text-xs font-medium transition ${
                      marginPt === opt.v
                        ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                        : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={progress.active}
              onClick={handleExportPdfFromImages}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              合成并下载 PDF（{images.length} 页）
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
