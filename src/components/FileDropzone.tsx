import { useRef, useState } from 'react';
import { Sparkles, UploadCloud } from 'lucide-react';

interface FileDropzoneProps {
  accept: string;
  multiple?: boolean;
  title: string;
  subtitle: string;
  compact?: boolean;
  onFiles: (files: File[]) => void;
  demoLabel?: string;
  onLoadDemo?: () => void;
}

export function FileDropzone({
  accept,
  multiple = false,
  title,
  subtitle,
  compact = false,
  onFiles,
  demoLabel,
  onLoadDemo,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleSelect = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onFiles(Array.from(fileList));
  };

  const formatTags = Array.from(
    new Set(
      accept
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .map((s) => {
          if (s.includes('pdf')) return 'PDF';
          if (s.includes('png')) return 'PNG';
          if (s.includes('jpeg') || s.includes('jpg')) return 'JPG';
          if (s.includes('webp')) return 'WebP';
          return '';
        })
        .filter(Boolean),
    ),
  );

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleSelect(e.dataTransfer.files);
      }}
      className={`glass-panel group relative flex flex-col items-center justify-center overflow-hidden rounded-3xl border-2 border-dashed transition-all duration-300 ${
        compact ? 'px-5 py-6' : 'px-6 py-12 sm:py-16'
      } ${
        dragging
          ? 'scale-[1.01] border-blue-500 bg-blue-50/70 shadow-[0_0_50px_-14px_rgba(59,130,246,0.65)] dark:border-cyan-400 dark:bg-blue-950/35'
          : 'border-slate-300/90 hover:border-blue-500/70 hover:shadow-[0_24px_60px_-28px_rgba(59,130,246,0.4)] dark:border-slate-700/90 dark:hover:border-cyan-400/60'
      }`}
    >
      {/* Subtle HUD corner brackets */}
      <span className="pointer-events-none absolute top-3 left-3 h-4 w-4 rounded-tl-md border-t-2 border-l-2 border-blue-500/40 transition-colors group-hover:border-blue-500 dark:border-cyan-400/35 dark:group-hover:border-cyan-400" />
      <span className="pointer-events-none absolute top-3 right-3 h-4 w-4 rounded-tr-md border-t-2 border-r-2 border-blue-500/40 transition-colors group-hover:border-blue-500 dark:border-cyan-400/35 dark:group-hover:border-cyan-400" />
      <span className="pointer-events-none absolute bottom-3 left-3 h-4 w-4 rounded-bl-md border-b-2 border-l-2 border-blue-500/40 transition-colors group-hover:border-blue-500 dark:border-cyan-400/35 dark:group-hover:border-cyan-400" />
      <span className="pointer-events-none absolute right-3 bottom-3 h-4 w-4 rounded-br-md border-r-2 border-b-2 border-blue-500/40 transition-colors group-hover:border-blue-500 dark:border-cyan-400/35 dark:group-hover:border-cyan-400" />

      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          handleSelect(e.target.files);
          e.target.value = '';
        }}
      />

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center text-center focus:outline-none"
      >
        <div
          className={`relative flex items-center justify-center rounded-2xl transition-all duration-300 ${
            compact ? 'mb-3 h-11 w-11' : 'mb-5 h-16 w-16'
          } ${
            dragging
              ? 'scale-110 bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow-xl shadow-blue-500/40'
              : 'bg-gradient-to-br from-blue-500/15 via-indigo-500/15 to-cyan-500/15 text-blue-600 ring-1 ring-blue-500/25 group-hover:scale-105 group-hover:shadow-lg group-hover:shadow-blue-500/20 dark:text-cyan-300 dark:ring-cyan-400/25'
          }`}
        >
          <UploadCloud className={compact ? 'h-5 w-5' : 'h-8 w-8'} />
        </div>

        <p
          className={`text-balance text-center font-bold tracking-tight text-slate-900 dark:text-white ${
            compact ? 'text-sm' : 'text-base sm:text-lg'
          }`}
        >
          {title}
        </p>
        <p className="mt-1.5 max-w-lg text-balance text-center text-xs leading-relaxed text-slate-500 sm:text-sm dark:text-slate-400">
          {subtitle}
        </p>
      </button>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {formatTags.map((tag) => (
          <span
            key={tag}
            className="rounded-lg border border-slate-200/90 bg-white/80 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300"
          >
            {tag}
          </span>
        ))}
        {onLoadDemo && demoLabel && (
          <button
            type="button"
            onClick={onLoadDemo}
            className="btn-shimmer inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-gradient-to-r from-blue-600/10 via-indigo-600/10 to-cyan-500/10 px-3 py-1 text-[11px] font-semibold text-blue-700 transition hover:border-blue-500 hover:bg-blue-600 hover:text-white dark:border-cyan-400/40 dark:text-cyan-300 dark:hover:bg-cyan-500/20"
          >
            <Sparkles className="h-3 w-3" />
            {demoLabel}
          </button>
        )}
      </div>
    </div>
  );
}
