import { useEffect, useState } from 'react';
import { Coffee, Cpu, Lock, MessageSquareHeart, ShieldCheck, Sparkles, Zap } from 'lucide-react';
import type { ToolId } from './types';
import { Header, TOOL_ITEMS } from './components/Header';
import { OrganizeTool } from './components/OrganizeTool';
import { ConvertTool } from './components/ConvertTool';
import { CompressTool } from './components/CompressTool';
import { WatermarkTool } from './components/WatermarkTool';
import { ImageEditorTool } from './components/ImageEditorTool';
import { ScannerTool } from './components/ScannerTool';
import { SupportModal } from './components/SupportModal';
import { GuestbookModal } from './components/GuestbookModal';

export function App() {
  const [activeTool, setActiveTool] = useState<ToolId>('organize');
  const [supportOpen, setSupportOpen] = useState(false);
  const [guestbookOpen, setGuestbookOpen] = useState(false);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('pdf-studio-theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      // Default to sleek obsidian studio dark mode for dramatic first impression
      return true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('pdf-studio-theme', dark ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  }, [dark]);

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip">
      {/* Ambient Aurora & Architectural Grid Backdrop */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
        <div className="studio-grid absolute inset-0" />
        <div className="aurora-orb-a absolute -top-40 left-[-10%] h-[34rem] w-[34rem] rounded-full bg-blue-500/20 blur-[110px] dark:bg-blue-600/22" />
        <div className="aurora-orb-b absolute top-10 right-[-10%] h-[30rem] w-[30rem] rounded-full bg-violet-500/18 blur-[110px] dark:bg-cyan-500/16" />
        <div className="absolute bottom-[-18rem] left-[28%] h-[32rem] w-[32rem] rounded-full bg-emerald-400/14 blur-[120px] dark:bg-indigo-600/18" />
      </div>

      <Header
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        dark={dark}
        onToggleDark={() => setDark((d) => !d)}
        onOpenSupport={() => setSupportOpen(true)}
        onOpenGuestbook={() => setGuestbookOpen(true)}
      />

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 sm:px-6 sm:py-6">
        {/* Compact Studio Hero & Bento Tool Dock */}
        <section className="glass-panel relative mb-6 overflow-hidden rounded-[1.75rem] p-4 sm:p-5">
          {/* Subtle top specular line */}
          <div className="pointer-events-none absolute inset-x-12 top-0 h-px bg-gradient-to-r from-transparent via-blue-400/70 to-transparent dark:via-cyan-400/60" />

          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <Sparkles className="h-3 w-3" />
                Web 前端本地引擎 · 断网也能运行
              </div>
              <h2 className="mt-2 text-xl font-black tracking-tight text-slate-900 sm:text-3xl sm:leading-[1.18] dark:text-white">
                重新定义干净的文档工具{' '}
                <span className="gradient-text inline-block">
                  <span className="whitespace-nowrap">零上传</span> ·{' '}
                  <span className="whitespace-nowrap">轻量 PS</span> ·{' '}
                  <span className="whitespace-nowrap">秒开即用</span>
                </span>
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300/85">
                PDF 整理、长图拼接、压缩、防盗水印、修图与全屏扫描，纯本地运行、免登录、无广告。
              </p>
            </div>

            {/* Live Spec Metrics */}
            <div className="grid shrink-0 grid-cols-3 gap-2 sm:gap-2.5">
              {[
                { icon: Lock, value: '0 B', label: '云端上传', color: 'text-emerald-500' },
                { icon: Cpu, value: '6 合 1', label: 'PDF+扫描+PS', color: 'text-blue-500 dark:text-cyan-400' },
                { icon: Zap, value: '100%', label: '浏览器算力', color: 'text-violet-500 dark:text-violet-400' },
              ].map((stat) => {
                const Icon = stat.icon;
                return (
                  <div
                    key={stat.label}
                    className="rounded-2xl border border-slate-200/80 bg-white/75 px-2.5 py-2 text-center backdrop-blur-sm sm:px-3.5 sm:py-2.5 dark:border-slate-700/60 dark:bg-slate-900/70"
                  >
                    <Icon className={`mx-auto h-3.5 w-3.5 ${stat.color}`} />
                    <p className="mt-1 text-sm font-extrabold tracking-tight text-slate-900 sm:text-base dark:text-white">
                      {stat.value}
                    </p>
                    <p className="text-[10px] font-medium text-slate-500 sm:text-[11px] dark:text-slate-400">
                      {stat.label}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bento Command Cards */}
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            {TOOL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTool(item.id)}
                  className={`glow-card group flex flex-col justify-between rounded-2xl border p-3.5 text-left ${
                    active
                      ? `bg-white/95 dark:bg-slate-900/95 ${item.activeRing}`
                      : 'border-slate-200/80 bg-white/55 hover:border-slate-300 hover:bg-white/85 dark:border-slate-800/80 dark:bg-slate-900/40 dark:hover:border-slate-700 dark:hover:bg-slate-900/75'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${item.accentGradient} text-white shadow-md transition-transform group-hover:scale-105`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      }`}
                    >
                      {item.badgeText}
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="text-xs font-bold text-slate-900 sm:text-sm dark:text-white">
                      {item.label}
                    </p>
                    <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                      {item.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Active Tool Panel with smooth enter animation */}
        <section key={activeTool} className="panel-enter">
          {activeTool === 'organize' && <OrganizeTool />}
          {activeTool === 'convert' && <ConvertTool />}
          {activeTool === 'compress' && <CompressTool />}
          {activeTool === 'watermark' && <WatermarkTool />}
          {activeTool === 'edit' && <ImageEditorTool />}
          {activeTool === 'scan' && <ScannerTool />}
        </section>
      </main>

      <footer className="mt-12 border-t border-slate-200/70 bg-white/50 backdrop-blur-md dark:border-slate-800/70 dark:bg-[#050814]/60">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 py-5 text-xs text-slate-500 sm:flex-row sm:px-6 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="font-bold text-slate-800 dark:text-slate-200">澄纸 PDF Studio</span>
            <span>·</span>
            <span>React 19 · TypeScript · Tailwind v4 · PDF.js v6 · pdf-lib</span>
          </div>
          <div className="flex items-center gap-4">
            <span className="hidden items-center gap-1.5 text-emerald-600 sm:inline-flex dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              全流程 0 字节上传
            </span>
            <button
              type="button"
              onClick={() => setGuestbookOpen(true)}
              className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:underline dark:text-cyan-300"
            >
              <MessageSquareHeart className="h-3.5 w-3.5" />
              留言反馈
            </button>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline dark:text-amber-300"
            >
              <Coffee className="h-3.5 w-3.5" />
              请作者喝杯咖啡
            </button>
          </div>
        </div>
      </footer>

      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
      <GuestbookModal open={guestbookOpen} onClose={() => setGuestbookOpen(false)} />
    </div>
  );
}
