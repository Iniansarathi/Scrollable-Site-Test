import { useCallback, useEffect, useRef, useState } from 'react';
import { CinemaHud } from './components/CinemaHud';
import { ClosingOverlay } from './components/ClosingOverlay';
import { HeroOverlay } from './components/HeroOverlay';
import { LoadingScreen } from './components/LoadingScreen';
import { StoryOverlay } from './components/StoryOverlay';
import {
  CLOSING_FADEIN_START,
  CLOSING_FULL_AT,
  HERO_FADEOUT_END,
  STORY_CHAPTERS,
} from './config/story';
import { useScrollVideo } from './hooks/useScrollVideo';
import { isWebCodecsSupported, useWebCodecsScroll } from './hooks/useWebCodecsScroll';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds * 10) % 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

const BLOB_VIDEO_URL = import.meta.env.VITE_VIDEO_URL?.trim() || '';
const VIDEO_SRC = BLOB_VIDEO_URL || '/videos/DJI_0232-web.mp4';

interface StageCallbacks {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  onFrameSync: (progress: number, currentTime: number, duration: number) => void;
  onStatusChange: (status: {
    isMetadataReady: boolean;
    isVideoReady: boolean;
    bufferedPercent: number | null;
    error: string | null;
    retryLoad: () => void;
  }) => void;
  onUnsupported: () => void;
}

const MOBILE_VIDEO_SRC = '/videos/DJI_0232-mobile.mp4';

function selectVideoUrl(): string {
  if (typeof window === 'undefined') return VIDEO_SRC;
  // Preserve full 4K source (Vercel Blob or local 4K web asset) on desktops, laptops
  // (including touchscreen 2-in-1s), and tablets; only use mobile 1080p stream on phones (< 640px).
  return window.innerWidth < 640 ? MOBILE_VIDEO_SRC : VIDEO_SRC;
}

function WebCodecsCanvasStage({
  scrollContainerRef,
  videoUrl,
  onFrameSync,
  onStatusChange,
  onUnsupported,
}: StageCallbacks & { videoUrl: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const {
    isSupported,
    isMetadataReady,
    isVideoReady,
    bufferedPercent,
    error,
    retryLoad,
  } = useWebCodecsScroll({
    scrollContainerRef,
    canvasRef,
    videoUrl,
    onFrameSync,
  });

  useEffect(() => {
    if (!isSupported) {
      onUnsupported();
      return;
    }
    onStatusChange({ isMetadataReady, isVideoReady, bufferedPercent, error, retryLoad });
  }, [
    bufferedPercent,
    error,
    isMetadataReady,
    isSupported,
    isVideoReady,
    onStatusChange,
    onUnsupported,
    retryLoad,
  ]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="scroll-canvas"
      aria-label="Aerial drone footage controlled by scrolling"
      className="block h-full w-full select-none"
    />
  );
}

function VideoFallbackStage({
  scrollContainerRef,
  videoUrl,
  onFrameSync,
  onStatusChange,
}: Omit<StageCallbacks, 'onUnsupported'> & { videoUrl: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { isMetadataReady, isVideoReady, bufferedPercent, error, retryLoad } =
    useScrollVideo({
      scrollContainerRef,
      videoRef,
      videoUrl,
      onFrameSync,
    });

  useEffect(() => {
    onStatusChange({ isMetadataReady, isVideoReady, bufferedPercent, error, retryLoad });
  }, [bufferedPercent, error, isMetadataReady, isVideoReady, onStatusChange, retryLoad]);

  return (
    <video
      ref={videoRef}
      data-testid="scroll-video"
      crossOrigin="anonymous"
      muted
      playsInline
      preload="auto"
      disablePictureInPicture
      poster="/videos/DJI_0232-poster.jpg"
      aria-label="Aerial drone footage controlled by scrolling"
      className="h-full w-full object-cover object-center select-none"
    />
  );
}

export function App() {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const heroScrimRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef<HTMLDivElement | null>(null);
  const chapterRefs = useRef<(HTMLDivElement | null)[]>([]);
  const hudRef = useRef<HTMLDivElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const timecodeRef = useRef<HTMLSpanElement | null>(null);
  const percentRef = useRef<HTMLSpanElement | null>(null);

  const [videoUrl] = useState(() => selectVideoUrl());
  const [useFallbackVideo, setUseFallbackVideo] = useState(() => !isWebCodecsSupported());
  const [loadStatus, setLoadStatus] = useState({
    isMetadataReady: false,
    isVideoReady: false,
    bufferedPercent: null as number | null,
    error: null as string | null,
    retryLoad: () => {},
  });

  const handleFrameSync = useCallback(
    (progress: number, currentTime: number, duration: number) => {
      if (heroRef.current) {
        const heroOpacity = 1 - smoothstep(0, HERO_FADEOUT_END, progress);
        const heroLift = (1 - heroOpacity) * -28;
        heroRef.current.style.opacity = heroOpacity.toFixed(4);
        heroRef.current.style.transform = `translate3d(0, ${heroLift.toFixed(2)}px, 0)`;
      }

      if (heroScrimRef.current) {
        const scrimOpacity = 1 - smoothstep(0.01, HERO_FADEOUT_END + 0.03, progress);
        heroScrimRef.current.style.opacity = scrimOpacity.toFixed(4);
      }

      for (let i = 0; i < STORY_CHAPTERS.length; i++) {
        const el = chapterRefs.current[i];
        if (!el) continue;
        const [start, peakIn, peakOut, end] = STORY_CHAPTERS[i].range;

        let opacity = 0;
        let shiftY = 18;
        if (progress > start && progress < end) {
          if (progress < peakIn) {
            const k = smoothstep(start, peakIn, progress);
            opacity = k;
            shiftY = (1 - k) * 18;
          } else if (progress <= peakOut) {
            opacity = 1;
            shiftY = 0;
          } else {
            const k = smoothstep(peakOut, end, progress);
            opacity = 1 - k;
            shiftY = -k * 14;
          }
        }
        el.style.opacity = opacity.toFixed(4);
        el.style.transform = `translate3d(0, ${shiftY.toFixed(2)}px, 0)`;
      }

      if (hudRef.current) {
        const hudIn = smoothstep(0.05, 0.1, progress);
        const hudOut = 1 - smoothstep(0.89, 0.94, progress);
        hudRef.current.style.opacity = (hudIn * hudOut).toFixed(4);
      }
      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${progress.toFixed(5)})`;
      }
      if (timecodeRef.current) {
        timecodeRef.current.textContent = `${formatTime(currentTime)} / ${formatTime(duration)}`;
      }
      if (percentRef.current) {
        percentRef.current.textContent = `${Math.round(progress * 100)}%`;
      }

      if (closingRef.current) {
        const closingOpacity = smoothstep(CLOSING_FADEIN_START, CLOSING_FULL_AT, progress);
        const closingShift = (1 - closingOpacity) * 18;
        closingRef.current.style.opacity = closingOpacity.toFixed(4);
        closingRef.current.style.transform = `translate3d(0, ${closingShift.toFixed(2)}px, 0)`;
        closingRef.current.style.pointerEvents = closingOpacity > 0.4 ? 'auto' : 'none';
      }
    },
    [],
  );

  const handleUnsupported = useCallback(() => {
    setUseFallbackVideo(true);
  }, []);

  const handleReplay = useCallback(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  return (
    <main className="relative bg-[#050608] text-[#f3f1ec]">
      <LoadingScreen
        isReady={loadStatus.isVideoReady}
        isMetadataReady={loadStatus.isMetadataReady}
        bufferedPercent={loadStatus.bufferedPercent}
        error={loadStatus.error}
        onRetry={loadStatus.retryLoad}
      />

      <div
        ref={scrollContainerRef}
        data-testid="scroll-stage"
        className="relative w-full"
        style={{ height: 'clamp(4200px, 650dvh, 7200px)' }}
      >
        <section
          aria-label="Scroll-controlled cinematic aerial film"
          className="sticky top-0 flex h-[100dvh] w-full items-center justify-center overflow-hidden bg-[#050608]"
        >
          {useFallbackVideo ? (
            <VideoFallbackStage
              scrollContainerRef={scrollContainerRef}
              videoUrl={videoUrl}
              onFrameSync={handleFrameSync}
              onStatusChange={setLoadStatus}
            />
          ) : (
            <WebCodecsCanvasStage
              scrollContainerRef={scrollContainerRef}
              videoUrl={videoUrl}
              onFrameSync={handleFrameSync}
              onStatusChange={setLoadStatus}
              onUnsupported={handleUnsupported}
            />
          )}

          <div className="cinema-vignette pointer-events-none absolute inset-0 z-10" />

          <div
            ref={heroScrimRef}
            className="pointer-events-none absolute inset-0 z-15 bg-gradient-to-b from-[#050608]/55 via-[#050608]/25 to-[#050608]/65"
            style={{ opacity: 1, willChange: 'opacity' }}
          />

          <HeroOverlay containerRef={heroRef} />
          <StoryOverlay chapters={STORY_CHAPTERS} chapterRefs={chapterRefs} />
          <CinemaHud
            hudRef={hudRef}
            progressBarRef={progressBarRef}
            timecodeRef={timecodeRef}
            percentRef={percentRef}
          />
          <ClosingOverlay containerRef={closingRef} onReplay={handleReplay} />
        </section>
      </div>
    </main>
  );
}

export default App;
