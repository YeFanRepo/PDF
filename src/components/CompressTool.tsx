import { useState } from 'react';
import { ArrowRight, CheckCircle2, Download, FileArchive, Info, Sparkles } from 'lucide-react';
import type { ProgressState } from '../types';
import { downloadBytes, formatBytes, stripExtension } from '../lib/format';
import { compressPdf, getPdfPageCount } from '../lib/pdfEngine';
import { createDemoPdfFile } from '../lib/demoAssets';
import { FileDropzone } from './FileDropzone';
import { ProgressBanner } from './ProgressBanner';

interface CompressPreset {
  id: 'light' | 'balanced' | 'strong' | 'custom';
  title: string;
  desc: string;
  scale: number;
  quality: number;
}

const PRESETS: CompressPreset[] = [
  {
    id: 'light',
    title: '轻度高清',
    desc: '适合简历、报告，文字边缘清晰',
    scale: 1.5,
    quality: 0.8,
  },
  {
    id: 'balanced',
    title: '均衡推荐',
    desc: '清晰度与体积平衡，常见交作业首选',
    scale: 1.2,
    quality: 0.65,
  },
  {
    id: 'strong',
    title: '强力瘦身',
    desc: '适合严卡 2MB/500KB 的报名系统',
    scale: 0.95,
    quality: 0.45,
  },
];

export function CompressTool() {
  const [pdfFile, setPdfFile] = useState<{
    name: string;
    size: number;
    bytes: Uint8Array;
    pageCount: number;
  } | null>(null);
  const [presetId, setPresetId] = useState<'light' | 'balanced' | 'strong' | 'custom'>('balanced');
  const [scale, setScale] = useState(1.2);
  const [quality, setQuality] = useState(0.65);
  const [grayscale, setGrayscale] = useState(false);

  const [result, setResult] = useState<{
    bytes: Uint8Array;
    size: number;
    pageCount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: '',
    current: 0,
    total: 0,
  });

  const handleSelectFile = async (files: File[]) => {
    const file = files[0];
    if (!file || (!file.type.includes('pdf') && !file.name.toLowerCase().endsWith('.pdf'))) {
      setError('请选择有效的 PDF 文件');
      return;
    }
    setError(null);
    setResult(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const pageCount = await getPdfPageCount(bytes);
      setPdfFile({ name: file.name, size: file.size, bytes, pageCount });
    } catch {
      setError('读取 PDF 失败，请确认文件未损坏或未加密');
    }
  };

  const applyPreset = (preset: CompressPreset) => {
    setPresetId(preset.id);
    setScale(preset.scale);
    setQuality(preset.quality);
    setResult(null);
  };

  const handleCompress = async () => {
    if (!pdfFile) return;
    setError(null);
    setResult(null);
    try {
      setProgress({ active: true, label: '正在压缩...', current: 0, total: pdfFile.pageCount });
      const out = await compressPdf(
        pdfFile.bytes,
        { scale, quality, grayscale },
        (c, t, label) => setProgress({ active: true, label: label ?? '正在压缩...', current: c, total: t }),
      );
      setResult({
        bytes: out.bytes,
        size: out.bytes.byteLength,
        pageCount: out.pageCount,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '压缩失败，请尝试降低清晰度或更换浏览器');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const handleDownload = () => {
    if (!pdfFile || !result) return;
    downloadBytes(result.bytes, 'application/pdf', `${stripExtension(pdfFile.name)}_已压缩.pdf`);
  };

  const savingsRatio =
    pdfFile && result ? Math.round(((pdfFile.size - result.size) / pdfFile.size) * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          PDF 体积压缩
        </h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          针对扫描件、PPT 转出的 PDF、证件材料效果极佳 · 本地先出结果对比，满意再下载。
        </p>
      </div>

      <ProgressBanner progress={progress} />

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {!pdfFile ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          title="拖拽需要压缩的 PDF 到这里，或点击选择"
          subtitle="适合压缩超过 2MB / 5MB 的简历、扫描证件、实验报告或课件 PDF，文件不会上传到任何服务器。"
          onFiles={handleSelectFile}
          demoLabel="加载 4 页示例 PDF"
          onLoadDemo={() => {
            void createDemoPdfFile(4).then((f) => handleSelectFile([f]));
          }}
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <FileArchive className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{pdfFile.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    共 {pdfFile.pageCount} 页 · 原始大小{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {formatBytes(pdfFile.size)}
                    </strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPdfFile(null);
                  setResult(null);
                  setError(null);
                }}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                更换文件
              </button>
            </div>

            {/* Presets */}
            <div className="grid gap-3 sm:grid-cols-3">
              {PRESETS.map((preset) => {
                const active = presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPreset(preset)}
                    className={`rounded-2xl border p-4 text-left transition ${
                      active
                        ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/40'
                        : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{preset.title}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {preset.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Fine Controls */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">精细调节</h3>
                {presetId === 'custom' && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    自定义参数
                  </span>
                )}
              </div>

              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                    <span>渲染清晰度倍率</span>
                    <span className="tabular-nums text-blue-600 dark:text-blue-400">{scale.toFixed(2)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0.7}
                    max={2}
                    step={0.05}
                    value={scale}
                    onChange={(e) => {
                      setPresetId('custom');
                      setScale(parseFloat(e.target.value));
                      setResult(null);
                    }}
                    className="mt-2 w-full accent-blue-600"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                    <span>更小体积</span>
                    <span>更清晰</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                    <span>图像压缩质量</span>
                    <span className="tabular-nums text-blue-600 dark:text-blue-400">
                      {Math.round(quality * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.25}
                    max={0.92}
                    step={0.03}
                    value={quality}
                    onChange={(e) => {
                      setPresetId('custom');
                      setQuality(parseFloat(e.target.value));
                      setResult(null);
                    }}
                    className="mt-2 w-full accent-blue-600"
                  />
                  <div className="mt-1 flex justify-between text-[11px] text-slate-400">
                    <span>极限瘦身</span>
                    <span>高画质</span>
                  </div>
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={grayscale}
                  onChange={(e) => {
                    setGrayscale(e.target.checked);
                    setResult(null);
                  }}
                  className="h-4 w-4 rounded accent-blue-600"
                />
                <span>转为黑白灰度（适合纯黑白扫描件、合同复印件，可额外再省 20%~40% 体积）</span>
              </label>

              <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  提示：本地压缩采用逐页栅格化重编码方案，对<strong>扫描件、含大量照片/PPT 导出的 PDF</strong>瘦身效果非常显著。如果原文件是极小的纯文字简历，压缩后文字将转为图片且体积可能反而变大，可直接使用原文件。
                </span>
              </div>
            </div>
          </div>

          {/* Action & Comparison Card */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/80">
            <div className="space-y-4">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">体积对比</h3>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>原始体积</span>
                  {result && <span>压缩后</span>}
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatBytes(pdfFile.size)}
                  </span>
                  {result && (
                    <>
                      <ArrowRight className="h-4 w-4 text-slate-400" />
                      <span
                        className={`text-lg font-bold tabular-nums ${
                          savingsRatio > 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {formatBytes(result.size)}
                      </span>
                    </>
                  )}
                </div>

                {result && (
                  <div className="mt-3 flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-medium shadow-xs dark:bg-slate-900">
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${
                        savingsRatio > 0 ? 'text-emerald-500' : 'text-amber-500'
                      }`}
                    />
                    {savingsRatio > 0 ? (
                      <span className="text-emerald-700 dark:text-emerald-300">
                        已成功减小 <strong>{savingsRatio}%</strong>（节省{' '}
                        {formatBytes(pdfFile.size - result.size)}）
                      </span>
                    ) : (
                      <span className="text-amber-700 dark:text-amber-300">
                        当前参数下体积增大了 {Math.abs(savingsRatio)}%，建议调低倍率/质量或保留原文件。
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={progress.active}
                onClick={handleCompress}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {result ? '按当前参数重新压缩' : '开始本地压缩'}
              </button>

              {result && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/50"
                >
                  <Download className="h-4 w-4" />
                  下载压缩后 PDF ({formatBytes(result.size)})
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
