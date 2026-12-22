import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  Flashlight,
  FlashlightOff,
  Grid3x3,
  ImagePlus,
  Maximize2,
  Minimize2,
  RefreshCw,
  X,
} from 'lucide-react';
import { canvasToBlob } from '../lib/format';

interface FullscreenCameraProps {
  open: boolean;
  existingCount: number;
  lastThumbUrl?: string | null;
  onClose: () => void;
  onCapture: (file: File) => Promise<void>;
  onImportFiles: (files: File[]) => Promise<void>;
}

interface TorchCapabilities extends MediaTrackCapabilities {
  torch?: boolean;
}

export function FullscreenCamera({
  open,
  existingCount,
  lastThumbUrl,
  onClose,
  onCapture,
  onImportFiles,
}: FullscreenCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const albumInputRef = useRef<HTMLInputElement | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 768 ? 'contain' : 'cover',
  );
  const [showGuide, setShowGuide] = useState(true);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [sessionCount, setSessionCount] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 1800);
  }, []);

  const startStream = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('当前浏览器不支持网页调用摄像头，请点击下方按钮直接打开系统相机或从相册导入。');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: mode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          const caps = videoTrack.getCapabilities() as TorchCapabilities;
          setTorchSupported(Boolean(caps.torch));
        }

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
          setCameraReady(true);
        }
      } catch {
        setCameraError(
          '未能开启摄像头（可能未授权权限或当前设备无可用镜头）。你仍可直接调用系统相机拍照或从相册多选导入。',
        );
      }
    },
    [stopStream],
  );

  // Lock page scroll, reset session counter, start camera, and bind Escape key
  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }

    setSessionCount(0);
    setToast(null);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === ' ' && cameraReady && !capturing) {
        e.preventDefault();
        void handleShutter();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      stopStream();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Start or switch camera stream when open or facingMode changes
  useEffect(() => {
    if (!open) return;
    void startStream(facingMode);
  }, [facingMode, open, startStream]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      showToast('当前设备不支持切换补光灯');
    }
  };

  const handleShutter = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || capturing) return;

    setCapturing(true);
    setFlashKey((k) => k + 1);
    try {
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      const ctx = c.getContext('2d');
      if (!ctx) return;

      // Mirror selfie camera only; keep rear document scans unmirrored
      if (facingMode === 'user') {
        ctx.translate(c.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, c.width, c.height);

      const blob = await canvasToBlob(c, 'image/jpeg', 0.92);
      const nextPageNum = existingCount + 1;
      const file = new File([blob], `拍照扫描_${nextPageNum}.jpg`, { type: 'image/jpeg' });
      await onCapture(file);
      setSessionCount((n) => n + 1);
      showToast(`已拍摄第 ${nextPageNum} 页，可继续连拍`);
    } finally {
      setCapturing(false);
    }
  };

  const handleAlbumPick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const list = Array.from(files);
    await onImportFiles(list);
    setSessionCount((n) => n + list.length);
    showToast(`已导入 ${list.length} 页`);
    onClose();
  };

  if (!open) return null;

  const totalCount = existingCount;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col overflow-hidden bg-black text-white select-none">
      {/* Live Video Layer fills the entire screen */}
      {!cameraError ? (
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`absolute inset-0 h-full w-full ${
            fitMode === 'cover' ? 'object-cover' : 'object-contain'
          } ${facingMode === 'user' ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-b from-slate-950 via-black to-slate-950 px-6 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-3xl bg-white/10 text-cyan-400">
            <Camera className="h-8 w-8" />
          </div>
          <p className="max-w-md text-sm leading-relaxed text-slate-200 sm:text-base">
            {cameraError}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg">
              <Camera className="h-4 w-4" />
              调用系统相机拍照
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleAlbumPick(e.target.files);
                  e.target.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => albumInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur-md hover:bg-white/20"
            >
              <ImagePlus className="h-4 w-4" />
              从相册多选
            </button>
          </div>
        </div>
      )}

      {/* A4 Framing Guide Overlay */}
      {!cameraError && showGuide && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 pt-20 pb-36">
          <div className="relative h-full max-h-[72vh] w-full max-w-[min(86vw,560px)] rounded-2xl border border-white/25">
            {/* Subtle rule-of-thirds grid */}
            <div className="absolute inset-x-0 top-1/3 border-t border-white/15" />
            <div className="absolute inset-x-0 top-2/3 border-t border-white/15" />
            <div className="absolute inset-y-0 left-1/3 border-l border-white/15" />
            <div className="absolute inset-y-0 left-2/3 border-l border-white/15" />

            {/* Crisp cyan corner brackets */}
            <span className="absolute -top-0.5 -left-0.5 h-8 w-8 rounded-tl-xl border-t-[3.5px] border-l-[3.5px] border-cyan-400" />
            <span className="absolute -top-0.5 -right-0.5 h-8 w-8 rounded-tr-xl border-t-[3.5px] border-r-[3.5px] border-cyan-400" />
            <span className="absolute -bottom-0.5 -left-0.5 h-8 w-8 rounded-bl-xl border-b-[3.5px] border-l-[3.5px] border-cyan-400" />
            <span className="absolute -right-0.5 -bottom-0.5 h-8 w-8 rounded-br-xl border-r-[3.5px] border-b-[3.5px] border-cyan-400" />

            <div className="absolute inset-x-0 -top-8 flex justify-center">
              <span className="rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                请将文档边缘尽量对齐框内 · 可连续拍多页
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Shutter Flash Effect */}
      {flashKey > 0 && (
        <div
          key={flashKey}
          className="shutter-flash pointer-events-none absolute inset-0 bg-white"
        />
      )}

      {/* Floating Top Bar */}
      <div className="relative z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/35 to-transparent px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-6 sm:px-6">
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭摄像头"
          className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md transition hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 rounded-full bg-black/45 px-3.5 py-1.5 text-xs font-semibold backdrop-blur-md">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          <span>{sessionCount > 0 ? `本次已拍 ${sessionCount} 页` : '连拍扫描模式'}</span>
        </div>

        <div className="flex items-center gap-2">
          {!cameraError && (
            <>
              <button
                type="button"
                onClick={() => setShowGuide((v) => !v)}
                aria-label="切换参考框"
                title={showGuide ? '隐藏参考框' : '显示参考框'}
                className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md transition ${
                  showGuide ? 'bg-cyan-500/35 text-cyan-200 ring-1 ring-cyan-400/50' : 'bg-black/45 text-white/80 hover:bg-white/20'
                }`}
              >
                <Grid3x3 className="h-4.5 w-4.5" />
              </button>

              <button
                type="button"
                onClick={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}
                aria-label="切换取景缩放"
                title={fitMode === 'cover' ? '切换到完整取景' : '切换到铺满全屏'}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-white/20"
              >
                {fitMode === 'cover' ? (
                  <Minimize2 className="h-4.5 w-4.5" />
                ) : (
                  <Maximize2 className="h-4.5 w-4.5" />
                )}
              </button>

              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void toggleTorch()}
                  aria-label="切换补光灯"
                  title={torchOn ? '关闭闪光灯' : '开启闪光灯'}
                  className={`flex h-10 w-10 items-center justify-center rounded-full backdrop-blur-md transition ${
                    torchOn ? 'bg-amber-400 text-slate-950' : 'bg-black/45 text-white/90 hover:bg-white/20'
                  }`}
                >
                  {torchOn ? <Flashlight className="h-4.5 w-4.5" /> : <FlashlightOff className="h-4.5 w-4.5" />}
                </button>
              )}

              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                aria-label="切换摄像头"
                title="切换前后镜头"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-black/45 text-white/90 backdrop-blur-md transition hover:bg-white/20"
              >
                <RefreshCw className="h-4.5 w-4.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Transient toast feedback */}
      {toast && (
        <div className="pointer-events-none absolute top-20 left-1/2 z-20 -translate-x-1/2 rounded-full bg-emerald-500/90 px-4 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md">
          {toast}
        </div>
      )}

      {/* Hidden multi-file album picker */}
      <input
        ref={albumInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleAlbumPick(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Floating Bottom Shutter Dock (3-col grid keeps shutter dead-center) */}
      <div className="relative z-10 mt-auto bg-gradient-to-t from-black/85 via-black/45 to-transparent px-6 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-lg grid-cols-3 items-center">
          {/* Left: Album import / last captured preview */}
          <div className="flex justify-start">
            <button
              type="button"
              onClick={() => albumInputRef.current?.click()}
              className="flex h-14 w-14 flex-col items-center justify-center overflow-hidden rounded-2xl border border-white/25 bg-black/45 text-white backdrop-blur-md transition hover:bg-white/20"
              title="从相册导入多张照片"
            >
              {lastThumbUrl && sessionCount > 0 ? (
                <div className="relative h-full w-full">
                  <img src={lastThumbUrl} alt="已拍缩略图" className="h-full w-full object-cover" />
                  <span className="absolute right-0.5 bottom-0.5 rounded bg-black/75 px-1 text-[10px] font-bold">
                    {totalCount}
                  </span>
                </div>
              ) : (
                <>
                  <ImagePlus className="h-5 w-5" />
                  <span className="mt-0.5 text-[10px]">相册</span>
                </>
              )}
            </button>
          </div>

          {/* Center: Tactile Shutter Button */}
          <div className="flex justify-center">
            <button
              type="button"
              disabled={Boolean(cameraError) || !cameraReady || capturing}
              onClick={() => void handleShutter()}
              aria-label="拍摄这一页"
              className="group relative flex h-20 w-20 items-center justify-center rounded-full border-[4px] border-white/95 bg-transparent transition active:scale-90 disabled:opacity-40"
            >
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white transition group-hover:scale-95 group-active:bg-cyan-200">
                {capturing && <span className="h-5 w-5 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />}
              </span>
            </button>
          </div>

          {/* Right: Done / Go adjust corners */}
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className={`inline-flex h-12 min-w-[5.25rem] items-center justify-center gap-1 rounded-full px-4 text-xs font-bold transition ${
                totalCount > 0
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-lg shadow-cyan-500/35 hover:opacity-95'
                  : 'border border-white/25 bg-black/45 text-white/90 backdrop-blur-md hover:bg-white/20'
              }`}
            >
              {totalCount > 0 ? (
                <>
                  <Check className="h-4 w-4" />
                  完成({totalCount})
                </>
              ) : (
                '取消'
              )}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
