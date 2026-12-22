import {
  Coffee,
  FileArchive,
  Images,
  Layers,
  MessageSquareHeart,
  Moon,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Stamp,
  Sun,
} from 'lucide-react';
import type { ToolId } from '../types';

interface HeaderProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  dark: boolean;
  onToggleDark: () => void;
  onOpenSupport: () => void;
  onOpenGuestbook: () => void;
}

export const TOOL_ITEMS: Array<{
  id: ToolId;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof Layers;
  accentGradient: string;
  activeRing: string;
  badgeText: string;
}> = [
  {
    id: 'organize',
    label: '合并 & 整理',
    shortLabel: '整理',
    description: '合并重排、旋转删页与拆分',
    icon: Layers,
    accentGradient: 'from-blue-500 to-indigo-600',
    activeRing: 'border-blue-500/70 shadow-[0_0_28px_-8px_rgba(59,130,246,0.55)]',
    badgeText: '矢量无损',
  },
  {
    id: 'convert',
    label: '图片 ↔ PDF',
    shortLabel: '互转',
    description: '转高清图/长图，多图合成',
    icon: Images,
    accentGradient: 'from-violet-500 to-fuchsia-500',
    activeRing: 'border-violet-500/70 shadow-[0_0_28px_-8px_rgba(139,92,246,0.55)]',
    badgeText: '支持长图',
  },
  {
    id: 'compress',
    label: 'PDF 压缩',
    shortLabel: '压缩',
    description: '瘦身至 2MB 内，报名刚需',
    icon: FileArchive,
    accentGradient: 'from-emerald-500 to-cyan-500',
    activeRing: 'border-emerald-500/70 shadow-[0_0_28px_-8px_rgba(16,185,129,0.55)]',
    badgeText: '前后对比',
  },
  {
    id: 'watermark',
    label: '防盗用水印',
    shortLabel: '水印',
    description: '证件照与 PDF 平铺中文水印',
    icon: Stamp,
    accentGradient: 'from-amber-500 to-rose-500',
    activeRing: 'border-amber-500/70 shadow-[0_0_28px_-8px_rgba(245,158,11,0.55)]',
    badgeText: '防擦除',
  },
  {
    id: 'edit',
    label: '文档精修',
    shortLabel: '修图',
    description: '扫描增白、裁剪、打码标注',
    icon: SlidersHorizontal,
    accentGradient: 'from-cyan-500 to-blue-600',
    activeRing: 'border-cyan-500/70 shadow-[0_0_28px_-8px_rgba(6,182,212,0.55)]',
    badgeText: '轻量 PS',
  },
  {
    id: 'scan',
    label: '扫描成 PDF',
    shortLabel: '扫描',
    description: '拍照四角拉正、去影成 PDF',
    icon: ScanLine,
    accentGradient: 'from-sky-500 to-teal-400',
    activeRing: 'border-sky-400/80 shadow-[0_0_28px_-8px_rgba(14,165,233,0.6)]',
    badgeText: '透视拉正',
  },
];

export function Header({
  activeTool,
  onSelectTool,
  dark,
  onToggleDark,
  onOpenSupport,
  onOpenGuestbook,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/75 bg-white/75 backdrop-blur-xl dark:border-slate-800/70 dark:bg-[#050814]/75">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex shrink-0 items-center gap-3">
          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-600 to-cyan-500 text-white shadow-lg shadow-blue-600/30">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none">
              <path
                d="M7 3h7l5 5v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"
                fill="currentColor"
                fillOpacity="0.96"
              />
              <path d="M14 3v4a1 1 0 0 0 1 1h4" fill="#BAE6FD" />
              <rect x="8.5" y="12" width="7" height="1.7" rx="0.85" fill="#2563EB" />
              <rect x="8.5" y="15.5" width="5" height="1.7" rx="0.85" fill="#06B6D4" />
            </svg>
          </div>
          <div className="shrink-0">
            <div className="flex items-center gap-2 whitespace-nowrap">
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                澄纸 <span className="gradient-text">PDF Studio</span>
              </h1>
              <span className="hidden items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 sm:inline-flex xl:hidden 2xl:inline-flex dark:text-emerald-300">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                </span>
                本地沙箱 · 0 上传
              </span>
            </div>
            <p className="hidden items-center gap-1 whitespace-nowrap text-[11px] text-slate-500 sm:flex dark:text-slate-400">
              <ShieldCheck className="h-3 w-3 shrink-0 text-emerald-500" />
              无广告 · 免登录 · 文件绝不离开你的设备
            </p>
          </div>
        </div>

        <nav className="hidden shrink-0 items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/70 p-1 backdrop-blur-md xl:flex dark:border-slate-800/80 dark:bg-slate-900/75">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTool(item.id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? `bg-gradient-to-r ${item.accentGradient} text-white shadow-md shadow-blue-600/20`
                    : 'text-slate-600 hover:bg-white/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {item.shortLabel === '互转'
                  ? '图片互转'
                  : item.shortLabel === '整理'
                    ? '合并整理'
                    : item.shortLabel === '压缩'
                      ? 'PDF压缩'
                      : item.shortLabel === '水印'
                        ? '防盗水印'
                        : item.shortLabel === '修图'
                          ? '文档精修'
                          : '扫描PDF'}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onOpenGuestbook}
            className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border border-blue-500/30 bg-blue-50/70 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition hover:border-blue-500 hover:bg-blue-600 hover:text-white sm:px-3 dark:border-cyan-400/30 dark:bg-cyan-500/10 dark:text-cyan-300 dark:hover:bg-cyan-500/25"
          >
            <MessageSquareHeart className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
            <span>留言</span>
          </button>
          <button
            type="button"
            onClick={onOpenSupport}
            aria-label="赞赏支持"
            title="请作者喝杯咖啡"
            className="btn-shimmer inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-50 to-orange-50 px-2.5 py-1.5 text-xs font-semibold text-amber-800 transition hover:border-amber-400 hover:shadow-sm sm:px-3 dark:border-amber-500/30 dark:from-amber-500/15 dark:to-orange-500/15 dark:text-amber-300 dark:hover:border-amber-400/60"
          >
            <Coffee className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
            <span className="hidden sm:inline">赞赏</span>
          </button>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={dark ? '切换到浅色模式' : '切换到深色模式'}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200/80 bg-white/80 text-slate-600 transition hover:border-blue-400/60 hover:text-blue-600 dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:border-cyan-400/60 dark:hover:text-cyan-300"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile / Tablet / Laptop Tabs */}
      <div className="border-t border-slate-200/60 bg-slate-50/70 px-2 py-2 xl:hidden dark:border-slate-800/70 dark:bg-[#070b1a]/80">
        <div className="mx-auto grid max-w-6xl grid-cols-3 gap-1 sm:grid-cols-6">
          {TOOL_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTool === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTool(item.id)}
                className={`flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-1.5 text-[11px] font-semibold transition sm:text-xs ${
                  active
                    ? `bg-gradient-to-r ${item.accentGradient} text-white shadow-sm`
                    : 'text-slate-600 hover:bg-white/70 dark:text-slate-400 dark:hover:bg-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
