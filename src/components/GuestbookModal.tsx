import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  ExternalLink,
  MessageSquareHeart,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';

interface GuestbookModalProps {
  open: boolean;
  onClose: () => void;
}

type MessageTag = '功能建议' | '问题反馈' | '交流留言';

interface GithubIssueItem {
  id: number;
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: 'open' | 'closed';
  comments: number;
  created_at: string;
  pull_request?: unknown;
  user: {
    login: string;
    avatar_url: string;
    html_url: string;
  } | null;
}

const REPO_SLUG = 'YeFanRepo/PDF';
const ISSUES_API_URL = `https://api.github.com/repos/${REPO_SLUG}/issues?state=all&per_page=20`;
const ISSUES_LIST_URL = `https://github.com/${REPO_SLUG}/issues`;

const TAG_OPTIONS: Array<{
  id: MessageTag;
  emoji: string;
  badgeClass: string;
}> = [
  {
    id: '功能建议',
    emoji: '💡',
    badgeClass: 'bg-blue-500/15 text-blue-700 border-blue-500/25 dark:text-blue-300',
  },
  {
    id: '问题反馈',
    emoji: '🐞',
    badgeClass: 'bg-rose-500/15 text-rose-700 border-rose-500/25 dark:text-rose-300',
  },
  {
    id: '交流留言',
    emoji: '💬',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/25 dark:text-emerald-300',
  },
];

const QUICK_CHIPS = [
  '希望增加身份证正反面 1:1 拼 A4',
  '希望增加 PDF 加页码（跳过封面）',
  '希望增加电子签名与红章抠底',
  '纯本地零上传很赞，已收藏！',
];

function formatRelativeTime(iso: string): string {
  const time = new Date(iso).getTime();
  if (!Number.isFinite(time)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)} 天前`;
  return iso.slice(0, 10);
}

function parseIssueTag(title: string): { tag: MessageTag; cleanTitle: string } {
  const match = title.match(/^\[(功能建议|问题反馈|交流留言)\]\s*(.*)$/);
  if (match) {
    return { tag: match[1] as MessageTag, cleanTitle: match[2] || match[1] };
  }
  return { tag: '交流留言', cleanTitle: title };
}

function extractBodyText(body: string | null): string {
  if (!body) return '';
  return body
    .replace(/\r\n/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

export function GuestbookModal({ open, onClose }: GuestbookModalProps) {
  const [tag, setTag] = useState<MessageTag>('功能建议');
  const [nickname, setNickname] = useState('');
  const [content, setContent] = useState('');
  const [copied, setCopied] = useState(false);

  const [messages, setMessages] = useState<GithubIssueItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchMessages = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(ISSUES_API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (res.status === 403 || res.status === 429) {
        throw new Error('当前网络请求 GitHub 次数已达上限，请直接点击下方前往 GitHub 查看全部留言。');
      }
      if (!res.ok) {
        throw new Error('暂无法拉取公共留言（可能当前网络无法直连 GitHub API）。');
      }
      const data = (await res.json()) as GithubIssueItem[];
      const onlyIssues = Array.isArray(data) ? data.filter((item) => !item.pull_request) : [];
      setMessages(onlyIssues);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : '加载留言失败，请点击前往 GitHub 留言区查看。',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    void fetchMessages();
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fetchMessages, open, onClose]);

  const buildPayload = () => {
    const trimmed = content.trim() || '来看看作者，顺便点个赞！';
    const firstLine = trimmed.split('\n')[0].slice(0, 38);
    const title = `[${tag}] ${firstLine}`;
    const bodyParts = [trimmed];
    if (nickname.trim()) bodyParts.push(`\n— 称呼：${nickname.trim()}`);
    bodyParts.push('\n> 来自 澄纸 PDF Studio 留言空间');
    return { title, body: bodyParts.join('\n') };
  };

  const handleSubmitGithub = () => {
    const { title, body } = buildPayload();
    const url = `${ISSUES_LIST_URL}/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopy = async () => {
    const { title, body } = buildPayload();
    try {
      await navigator.clipboard.writeText(`${title}\n\n${body}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="guestbook-title"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0b1120]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-5 py-4 sm:px-6 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600/15 to-cyan-500/20 text-blue-600 ring-1 ring-blue-500/20 dark:text-cyan-300 dark:ring-cyan-400/25">
              <MessageSquareHeart className="h-5 w-5" />
            </div>
            <div>
              <h2 id="guestbook-title" className="text-base font-bold text-slate-900 sm:text-lg dark:text-white">
                留言空间
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                全站公开共享 · 基于 GitHub Issues，零后端实时同步
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void fetchMessages()}
              disabled={loading}
              aria-label="刷新留言"
              title="刷新留言"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭留言空间"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 sm:px-6">
          {/* Composer */}
          <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {TAG_OPTIONS.map((opt) => {
                  const active = tag === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setTag(opt.id)}
                      className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                        active
                          ? 'border-blue-500 bg-blue-600 text-white shadow-sm'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-blue-400/60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <span>{opt.emoji}</span>
                      {opt.id}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={24}
                placeholder="你的称呼（选填）"
                className="w-36 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-800 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              maxLength={600}
              placeholder="说说你想增加的功能、遇到的 bug，或者留下一句鼓励..."
              className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />

            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setContent((prev) => (prev.trim() ? `${prev.trim()}\n${chip}` : chip))}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-600 transition hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:text-cyan-300"
                >
                  + {chip}
                </button>
              ))}
            </div>

            <div className="flex flex-col justify-between gap-2.5 pt-1 sm:flex-row sm:items-center">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300/90">
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                公开留言，请勿填写身份证号/手机号等隐私
              </span>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? '已复制' : '复制内容'}
                </button>
                <button
                  type="button"
                  onClick={handleSubmitGithub}
                  className="btn-shimmer inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-xs font-semibold text-white shadow-md shadow-blue-600/20 transition hover:opacity-95"
                >
                  <Send className="h-3.5 w-3.5" />
                  发布到公共留言区
                </button>
              </div>
            </div>
          </div>

          {/* Public Messages Feed */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-200">
                大家的留言 ({messages.length})
              </h3>
              <a
                href={ISSUES_LIST_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:underline dark:text-cyan-300"
              >
                去 GitHub 查看全部
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {loading ? (
              <div className="space-y-2.5">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-2xl border border-slate-200/70 bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/60"
                  />
                ))}
              </div>
            ) : loadError ? (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                <p>{loadError}</p>
                <a
                  href={ISSUES_LIST_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-semibold underline"
                >
                  打开 GitHub 留言区
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ) : messages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 py-10 text-center dark:border-slate-700 dark:bg-slate-900/30">
                <MessageSquareHeart className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
                <p className="mt-2 text-sm font-medium text-slate-600 dark:text-slate-300">
                  还没有人留言，来抢沙发吧！
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  点击上方「发布到公共留言区」，提交后所有访客刷新即可看到你的留言。
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {messages.map((item) => {
                  const parsed = parseIssueTag(item.title);
                  const tagMeta = TAG_OPTIONS.find((t) => t.id === parsed.tag) ?? TAG_OPTIONS[2];
                  const bodyText = extractBodyText(item.body);
                  return (
                    <a
                      key={item.id}
                      href={item.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:border-blue-400/60 hover:shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-cyan-400/50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2">
                          {item.user?.avatar_url && (
                            <img
                              src={item.user.avatar_url}
                              alt={item.user.login}
                              className="h-6 w-6 shrink-0 rounded-full border border-slate-200 dark:border-slate-700"
                            />
                          )}
                          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                            {item.user?.login ?? '匿名用户'}
                          </span>
                          <span
                            className={`inline-flex shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${tagMeta.badgeClass}`}
                          >
                            {tagMeta.emoji} {parsed.tag}
                          </span>
                          {item.state === 'closed' && (
                            <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                              已处理
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-[11px] text-slate-400">
                          {formatRelativeTime(item.created_at)}
                        </span>
                      </div>

                      <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                        {parsed.cleanTitle}
                      </p>
                      {bodyText && bodyText !== parsed.cleanTitle && (
                        <p className="mt-1 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                          {bodyText}
                        </p>
                      )}
                      <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                        <span>#{item.number}</span>
                        <span>
                          {item.comments > 0 ? `${item.comments} 条回复 · 查看对话` : '去回复'}
                        </span>
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
