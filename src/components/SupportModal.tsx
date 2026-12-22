import { useEffect, useState } from 'react';
import { Coffee, ShieldCheck, X } from 'lucide-react';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

function QrSlot({
  label,
  file,
  accentClass,
}: {
  label: string;
  file: string;
  accentClass: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = `${import.meta.env.BASE_URL}${file}`;

  return (
    <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
      <span className={`mb-3 inline-flex rounded-full px-3 py-0.5 text-xs font-semibold ${accentClass}`}>
        {label}
      </span>
      {!failed ? (
        <img
          src={src}
          alt={label}
          onError={() => setFailed(true)}
          className="h-44 w-44 rounded-xl border border-slate-200 bg-white object-contain p-1.5 dark:border-slate-700"
        />
      ) : (
        <div className="flex h-44 w-44 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
          <p className="font-medium text-slate-700 dark:text-slate-200">暂未配置收款码</p>
          <p className="mt-1.5 leading-relaxed">
            放入路径后自动显示：
            <br />
            <code className="mt-1 inline-block break-all rounded bg-slate-100 px-1.5 py-0.5 text-[10px] dark:bg-slate-800">
              public/{file}
            </code>
          </p>
        </div>
      )}
    </div>
  );
}

export function SupportModal({ open, onClose }: SupportModalProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">请作者喝杯咖啡</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                所有功能永久免费 · 完全自愿赞赏
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          澄纸 PDF 由个人开发者维护，主打<strong>纯浏览器本地运行、无广告、免登录、文件绝不上传服务器</strong>。如果它帮你在交作业、报名或办理证件时省了时间，欢迎请作者喝杯咖啡，支持持续维护更多实用小功能。
        </p>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <QrSlot
            label="微信赞赏"
            file="qr-wechat.png"
            accentClass="bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
          />
          <QrSlot
            label="支付宝"
            file="qr-alipay.png"
            accentClass="bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
          />
        </div>

        <div className="mt-5 flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span>赞赏完全自愿，不赞赏也不会限制任何功能或弹出水印。</span>
        </div>
      </div>
    </div>
  );
}
