import { useMemo, useState } from 'react';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CheckSquare,
  Download,
  FilePlus2,
  FolderArchive,
  GripVertical,
  RotateCcw,
  RotateCw,
  Scissors,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { PageItem, ProgressState, SourcePdf } from '../types';
import { downloadBlob, downloadBytes, formatBytes, parsePageRange, stripExtension } from '../lib/format';
import { buildPdfFromPages, readPdfMetaAndThumbnails, splitPagesToZip } from '../lib/pdfEngine';
import { createDemoPdfFile } from '../lib/demoAssets';
import { FileDropzone } from './FileDropzone';
import { ProgressBanner } from './ProgressBanner';

interface SortablePageCardProps {
  page: PageItem;
  displayIndex: number;
  multipleSources: boolean;
  onToggleSelect: (id: string) => void;
  onRotate: (id: string, delta: number) => void;
  onToggleDelete: (id: string) => void;
}

function SortablePageCard({
  page,
  displayIndex,
  multipleSources,
  onToggleSelect,
  onRotate,
  onToggleDelete,
}: SortablePageCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: page.id,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`group relative flex flex-col overflow-hidden rounded-2xl border transition-all ${
        isDragging
          ? 'z-30 scale-[1.03] border-blue-500 bg-white shadow-xl ring-2 ring-blue-500/30 dark:bg-slate-900'
          : page.deleted
            ? 'border-rose-200 bg-rose-50/40 opacity-60 dark:border-rose-900/60 dark:bg-rose-950/20'
            : page.selected
              ? 'border-blue-500 bg-blue-50/30 shadow-xs ring-2 ring-blue-500/20 dark:border-blue-400 dark:bg-blue-950/20'
              : 'border-slate-200 bg-white hover:border-slate-300 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900/80 dark:hover:border-slate-700'
      }`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-1 border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onToggleSelect(page.id)}
          className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200"
          title="勾选用于提取或拆分"
        >
          {page.selected ? (
            <CheckSquare className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          ) : (
            <Square className="h-4 w-4 text-slate-400" />
          )}
          <span className="tabular-nums">第 {displayIndex + 1} 页</span>
        </button>

        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label="拖拽排序"
          title="按住拖拽调整顺序"
          className="cursor-grab rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 active:cursor-grabbing dark:hover:bg-slate-800 dark:hover:text-slate-200"
        >
          <GripVertical className="h-4 w-4" />
        </button>
      </div>

      {/* Thumbnail */}
      <button
        type="button"
        onClick={() => onToggleSelect(page.id)}
        className="checker-bg relative flex aspect-[3/4] w-full items-center justify-center overflow-hidden p-3"
      >
        <img
          src={page.thumbnailUrl}
          alt={`${page.sourceName} 第 ${page.pageIndex + 1} 页`}
          draggable={false}
          className={`max-h-full max-w-full rounded-sm bg-white object-contain shadow-sm transition-transform duration-200 ${
            page.deleted ? 'grayscale' : ''
          }`}
          style={{ transform: `rotate(${page.rotation}deg)` }}
        />
        {page.deleted && (
          <div className="absolute inset-0 flex items-center justify-center bg-rose-950/25">
            <span className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white shadow">
              已标记删除
            </span>
          </div>
        )}
      </button>

      {/* Source Info & Actions */}
      <div className="flex items-center justify-between gap-1 border-t border-slate-100 px-2.5 py-2 dark:border-slate-800">
        <span
          className="truncate text-[11px] text-slate-500 dark:text-slate-400"
          title={`${page.sourceName} (原第 ${page.pageIndex + 1} 页)`}
        >
          {multipleSources ? `${stripExtension(page.sourceName)} · P${page.pageIndex + 1}` : `原第 ${page.pageIndex + 1} 页`}
        </span>

        <div className="flex shrink-0 items-center gap-0.5">
          {!page.deleted && (
            <>
              <button
                type="button"
                onClick={() => onRotate(page.id, -90)}
                title="逆时针旋转 90°"
                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRotate(page.id, 90)}
                title="顺时针旋转 90°"
                className="rounded-lg p-1 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => onToggleDelete(page.id)}
            title={page.deleted ? '恢复此页' : '标记删除'}
            className={`rounded-lg p-1 transition ${
              page.deleted
                ? 'text-emerald-600 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                : 'text-slate-500 hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-400'
            }`}
          >
            {page.deleted ? <Undo2 className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </div>
  );
}

export function OrganizeTool() {
  const [sources, setSources] = useState<Map<string, SourcePdf>>(() => new Map());
  const [pages, setPages] = useState<PageItem[]>([]);
  const [rangeInput, setRangeInput] = useState('');
  const [outputName, setOutputName] = useState('整理后的文档');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressState>({
    active: false,
    label: '',
    current: 0,
    total: 0,
  });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const activePages = useMemo(() => pages.filter((p) => !p.deleted), [pages]);
  const selectedActivePages = useMemo(() => pages.filter((p) => !p.deleted && p.selected), [pages]);
  const deletedCount = useMemo(() => pages.filter((p) => p.deleted).length, [pages]);
  const totalBytes = useMemo(
    () => Array.from(sources.values()).reduce((sum, s) => sum + s.size, 0),
    [sources],
  );

  const handleAddFiles = async (files: File[]) => {
    const pdfFiles = files.filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (pdfFiles.length === 0) {
      setError('请选择有效的 PDF 文件（.pdf）');
      return;
    }

    setError(null);
    setNotice(null);

    try {
      const newSources = new Map(sources);
      const addedPages: PageItem[] = [];

      for (let i = 0; i < pdfFiles.length; i++) {
        const file = pdfFiles[i];
        setProgress({
          active: true,
          label: `正在读取 ${file.name} (${i + 1}/${pdfFiles.length})`,
          current: 0,
          total: 1,
        });
        const { source, pages: filePages } = await readPdfMetaAndThumbnails(file, (c, t, label) => {
          setProgress({ active: true, label: `${file.name} · ${label ?? ''}`, current: c, total: t });
        });
        newSources.set(source.id, source);
        addedPages.push(...filePages);
      }

      if (sources.size === 0 && pdfFiles.length === 1) {
        setOutputName(`${stripExtension(pdfFiles[0].name)}_已整理`);
      } else if (sources.size === 0 && pdfFiles.length > 1) {
        setOutputName('合并后的文档');
      }

      setSources(newSources);
      setPages((prev) => [...prev, ...addedPages]);
      setNotice(`已添加 ${pdfFiles.length} 个文件，共 ${addedPages.length} 页。可拖拽调整顺序或旋转/删页。`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取 PDF 失败，请确认文件未损坏或未加密');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setPages((prev) => {
      const oldIdx = prev.findIndex((p) => p.id === active.id);
      const newIdx = prev.findIndex((p) => p.id === over.id);
      if (oldIdx === -1 || newIdx === -1) return prev;
      return arrayMove(prev, oldIdx, newIdx);
    });
  };

  const applyRangeSelect = () => {
    const indices = parsePageRange(rangeInput, pages.length);
    if (indices.length === 0) {
      setError('页码格式示例：1-3, 5, 8-10');
      return;
    }
    setError(null);
    const set = new Set(indices);
    setPages((prev) => prev.map((p, idx) => ({ ...p, selected: !p.deleted && set.has(idx) })));
    setNotice(`已按范围勾选 ${indices.length} 页`);
  };

  const handleExportPdf = async (targetPages: PageItem[], suffix: string) => {
    if (targetPages.length === 0) {
      setError('没有可导出的页面，请先取消删除或勾选页面');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      setProgress({ active: true, label: '正在导出 PDF...', current: 0, total: targetPages.length });
      const bytes = await buildPdfFromPages(sources, targetPages, (c, t, label) => {
        setProgress({ active: true, label: label ?? '正在导出...', current: c, total: t });
      });
      const finalName = `${outputName.trim() || 'document'}${suffix}.pdf`;
      downloadBytes(bytes, 'application/pdf', finalName);
      setNotice(`已导出 ${finalName}（${targetPages.length} 页，${formatBytes(bytes.byteLength)}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出 PDF 失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const handleSplitZip = async () => {
    const targets = selectedActivePages.length > 0 ? selectedActivePages : activePages;
    if (targets.length === 0) {
      setError('没有可拆分的页面');
      return;
    }
    setError(null);
    setNotice(null);
    try {
      setProgress({ active: true, label: '正在逐页拆分...', current: 0, total: targets.length });
      const blob = await splitPagesToZip(sources, targets, (c, t, label) => {
        setProgress({ active: true, label: label ?? '正在拆分...', current: c, total: t });
      });
      const finalName = `${outputName.trim() || 'document'}_逐页拆分.zip`;
      downloadBlob(blob, finalName);
      setNotice(`已拆分为 ${targets.length} 个单页 PDF 并打包下载（${formatBytes(blob.size)}）`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '拆分导出失败');
    } finally {
      setProgress({ active: false, label: '', current: 0, total: 0 });
    }
  };

  const handleClear = () => {
    setSources(new Map());
    setPages([]);
    setRangeInput('');
    setError(null);
    setNotice(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
            PDF 合并、重排与拆分
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            保留原文档矢量文字与清晰度 · 支持多文件合并、拖拽排序、单页旋转、标记删除与提取拆分。
          </p>
        </div>
        {sources.size > 0 && (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            已加载 <strong className="text-slate-800 dark:text-slate-100">{sources.size}</strong> 个文件 ·
            共 <strong className="text-slate-800 dark:text-slate-100">{activePages.length}</strong> 个有效页 ·
            原体积 {formatBytes(totalBytes)}
          </div>
        )}
      </div>

      {pages.length === 0 ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          multiple
          title="拖拽一个或多个 PDF 文件到这里，或点击选择"
          subtitle="可一次选中多个 PDF 进行合并，也可之后继续追加新文件。所有操作均在本地浏览器完成。"
          onFiles={handleAddFiles}
          demoLabel="一键加载 4 页示例 PDF"
          onLoadDemo={() => {
            void createDemoPdfFile(4).then((f) => handleAddFiles([f]));
          }}
        />
      ) : (
        <>
          <ProgressBanner progress={progress} />

          {/* Toolbar */}
          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/80">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <FilePlus2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                继续添加 PDF
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files) handleAddFiles(Array.from(e.target.files));
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                onClick={() => setPages((prev) => prev.map((p) => ({ ...p, selected: !p.deleted })))}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                全选
              </button>
              <button
                type="button"
                onClick={() =>
                  setPages((prev) => prev.map((p) => ({ ...p, selected: !p.deleted && !p.selected })))
                }
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                反选
              </button>
              <button
                type="button"
                onClick={() => setPages((prev) => prev.map((p) => ({ ...p, selected: false })))}
                className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                取消勾选
              </button>
              <button
                type="button"
                onClick={() =>
                  setPages((prev) =>
                    prev.map((p) =>
                      p.deleted ? p : { ...p, rotation: (p.rotation + 90) % 360 },
                    ),
                  )
                }
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <RotateCw className="h-3.5 w-3.5" />
                全部右转 90°
              </button>
              {deletedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setPages((prev) => prev.map((p) => ({ ...p, deleted: false })))}
                  className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  恢复全部已删 ({deletedCount})
                </button>
              )}

              <div className="ml-auto flex items-center gap-1.5">
                <input
                  type="text"
                  value={rangeInput}
                  onChange={(e) => setRangeInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && applyRangeSelect()}
                  placeholder="范围如 1-3, 5"
                  className="w-32 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={applyRangeSelect}
                  className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  勾选范围
                </button>
                <button
                  type="button"
                  onClick={handleClear}
                  className="rounded-xl px-2.5 py-1.5 text-xs font-medium text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                >
                  清空
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:flex-row sm:items-center dark:border-slate-800">
              <div className="flex flex-1 items-center gap-2">
                <span className="shrink-0 text-xs font-medium text-slate-500 dark:text-slate-400">
                  导出文件名
                </span>
                <input
                  type="text"
                  value={outputName}
                  onChange={(e) => setOutputName(e.target.value)}
                  className="w-full max-w-xs rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedActivePages.length > 0 && (
                  <button
                    type="button"
                    disabled={progress.active}
                    onClick={() => handleExportPdf(selectedActivePages, '_提取页')}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                  >
                    <Scissors className="h-4 w-4" />
                    提取选中 ({selectedActivePages.length} 页)
                  </button>
                )}

                <button
                  type="button"
                  disabled={progress.active || activePages.length === 0}
                  onClick={handleSplitZip}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <FolderArchive className="h-4 w-4" />
                  逐页拆分 ZIP
                </button>

                <button
                  type="button"
                  disabled={progress.active || activePages.length === 0}
                  onClick={() => handleExportPdf(activePages, '')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  导出完整 PDF ({activePages.length} 页)
                </button>
              </div>
            </div>
          </div>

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

          {/* Sortable Page Grid */}
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={pages.map((p) => p.id)} strategy={rectSortingStrategy}>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {pages.map((page, index) => (
                  <SortablePageCard
                    key={page.id}
                    page={page}
                    displayIndex={index}
                    multipleSources={sources.size > 1}
                    onToggleSelect={(id) =>
                      setPages((prev) =>
                        prev.map((p) => (p.id === id ? { ...p, selected: !p.selected } : p)),
                      )
                    }
                    onRotate={(id, delta) =>
                      setPages((prev) =>
                        prev.map((p) =>
                          p.id === id ? { ...p, rotation: (p.rotation + delta + 360) % 360 } : p,
                        ),
                      )
                    }
                    onToggleDelete={(id) =>
                      setPages((prev) =>
                        prev.map((p) =>
                          p.id === id
                            ? { ...p, deleted: !p.deleted, selected: false }
                            : p,
                        ),
                      )
                    }
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </>
      )}
    </div>
  );
}
