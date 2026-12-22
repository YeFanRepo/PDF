import { Loader2 } from 'lucide-react';
import type { ProgressState } from '../types';

export function ProgressBanner({ progress }: { progress: ProgressState }) {
  if (!progress.active) return null;
  const percent =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <div className="rounded-2xl border border-blue-200 bg-blue-50/90 p-4 dark:border-blue-900/70 dark:bg-blue-950/40">
      <div className="flex items-center justify-between gap-3 text-sm font-medium text-blue-900 dark:text-blue-100">
        <span className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" />
          {progress.label || '正在本地处理...'}
        </span>
        <span className="tabular-nums text-xs font-semibold text-blue-700 dark:text-blue-300">
          {progress.total > 0 ? `${percent}%` : ''}
        </span>
      </div>
      <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900/70">
        <div
          className="h-full rounded-full bg-blue-600 transition-all duration-200 dark:bg-blue-400"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
