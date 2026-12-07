import { useCallback, useEffect, useRef, useState } from 'react';

export interface ScrollVideoState {
  isMetadataReady: boolean;
  isVideoReady: boolean;
  bufferedPercent: number | null;
  duration: number;
  error: string | null;
}

export interface UseScrollVideoOptions {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  videoUrl: string;
  onFrameSync: (progress: number, currentTime: number, duration: number) => void;
}

const SEEK_EPSILON = 0.008; // ~1/4 of a 29.97fps frame
const SEEK_WATCHDOG_MS = 110;
const END_FRAME_OFFSET = 0.034; // Stay inside the final decoded frame PTS to prevent EOF black frame

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function useScrollVideo({
  scrollContainerRef,
  videoRef,
  videoUrl,
  onFrameSync,
}: UseScrollVideoOptions) {
  const [state, setState] = useState<ScrollVideoState>({
    isMetadataReady: false,
    isVideoReady: false,
    bufferedPercent: null,
    duration: 0,
    error: null,
  });
  const [reloadNonce, setReloadNonce] = useState(0);

  const progressRef = useRef(0);
  const targetTimeRef = useRef(0);
  const durationRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);
  const lastSeekAtRef = useRef(0);
  const readyRef = useRef(false);
  const initializedRef = useRef(false);
  const onFrameSyncRef = useRef(onFrameSync);
  onFrameSyncRef.current = onFrameSync;

  const computeScrollTarget = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return { progress: 0, targetTime: 0 };

    const maxScroll = Math.max(1, container.offsetHeight - window.innerHeight);
    const rect = container.getBoundingClientRect();
    const scrolled = clamp(-rect.top, 0, maxScroll);
    const progress = clamp(scrolled / maxScroll, 0, 1);

    const dur = durationRef.current;
    const safeEnd = dur > END_FRAME_OFFSET * 2 ? dur - END_FRAME_OFFSET : dur;
    const targetTime = dur > 0 ? clamp(progress * safeEnd, 0, safeEnd) : 0;

    progressRef.current = progress;
    targetTimeRef.current = targetTime;
    return { progress, targetTime };
  }, [scrollContainerRef]);

  const runFrame = useCallback(() => {
    rafIdRef.current = null;
    const video = videoRef.current;
    const duration = durationRef.current;

    onFrameSyncRef.current(progressRef.current, targetTimeRef.current, duration);

    if (!video || !readyRef.current || duration <= 0) return;

    // Enforce paused state so the video never plays independently of scroll
    if (!video.paused) {
      video.pause();
    }

    const target = targetTimeRef.current;
    const diff = Math.abs(video.currentTime - target);
    const atBoundary =
      (target === 0 && video.currentTime > 0.001) ||
      (progressRef.current >= 0.999 && diff > 0.004);

    if (diff > SEEK_EPSILON || atBoundary) {
      const now = performance.now();
      if (!video.seeking || now - lastSeekAtRef.current > SEEK_WATCHDOG_MS) {
        lastSeekAtRef.current = now;
        try {
          video.currentTime = target;
        } catch {
          // Ignore transient InvalidStateError if media state shifts
        }
      }
    }
  }, [videoRef]);

  const scheduleFrame = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = window.requestAnimationFrame(runFrame);
  }, [runFrame]);

  // Lock page scrolling until metadata + first frame are ready
  useEffect(() => {
    if (!state.isVideoReady) {
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      window.scrollTo(0, 0);
    } else {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    }
    return () => {
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
    };
  }, [state.isVideoReady]);

  const retryLoad = useCallback(() => {
    readyRef.current = false;
    initializedRef.current = false;
    setState({
      isMetadataReady: false,
      isVideoReady: false,
      bufferedPercent: null,
      duration: 0,
      error: null,
    });
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let cancelled = false;
    let objectUrl: string | null = null;
    const abortController = new AbortController();

    const syncInitialMetadata = () => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (dur <= 0) return;
      durationRef.current = dur;
      video.pause();
      if (!initializedRef.current) {
        initializedRef.current = true;
        if (video.currentTime !== 0) {
          video.currentTime = 0;
        }
      }
      setState((prev) =>
        prev.isMetadataReady
          ? prev
          : {
              ...prev,
              isMetadataReady: true,
              duration: dur,
            },
      );
    };

    const markReadyIfPainted = () => {
      if (readyRef.current) return;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : durationRef.current;
      if (dur <= 0 || video.readyState < 2) return;
      durationRef.current = dur;
      readyRef.current = true;
      video.pause();
      computeScrollTarget();
      scheduleFrame();
      setState((prev) => ({
        ...prev,
        isMetadataReady: true,
        isVideoReady: true,
        duration: dur,
        error: null,
      }));
    };

    const handleLoadedMetadata = () => {
      syncInitialMetadata();
    };

    const handleLoadedData = () => {
      syncInitialMetadata();
      markReadyIfPainted();
    };

    const handleCanPlay = () => {
      syncInitialMetadata();
      markReadyIfPainted();
    };

    const handleSeeked = () => {
      if (!readyRef.current) return;
      const diff = Math.abs(video.currentTime - targetTimeRef.current);
      if (diff > SEEK_EPSILON) {
        scheduleFrame();
      }
    };

    const handlePlayAttempt = () => {
      video.pause();
    };

    const handleError = () => {
      if (cancelled) return;
      const mediaErr = video.error;
      const msg = mediaErr
        ? `Unable to load video stream (code ${mediaErr.code}).`
        : 'Unable to load the video asset.';
      setState((prev) => ({ ...prev, error: msg }));
    };

    video.addEventListener('loadedmetadata', handleLoadedMetadata);
    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('canplay', handleCanPlay);
    video.addEventListener('seeked', handleSeeked);
    video.addEventListener('play', handlePlayAttempt);
    video.addEventListener('error', handleError);

    // Preload the entire MP4 into an in-memory Blob URL so scroll-scrubbing runs
    // purely from RAM (0ms network latency) with real byte-level progress.
    const preloadIntoMemory = async () => {
      try {
        const res = await fetch(videoUrl, { signal: abortController.signal });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} loading video asset.`);
        }
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
          throw new Error('Unexpected HTML response instead of MP4 video stream.');
        }

        const contentLengthHeader = res.headers.get('content-length');
        const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

        let blob: Blob;
        if (res.body && totalBytes > 0) {
          const reader = res.body.getReader();
          const chunks: Uint8Array<ArrayBuffer>[] = [];
          let receivedBytes = 0;
          let lastReportedPct = -1;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (cancelled) {
              await reader.cancel();
              return;
            }
            if (value) {
              chunks.push(new Uint8Array(value));
              receivedBytes += value.byteLength;
              const pct = clamp(Math.round((receivedBytes / totalBytes) * 100), 0, 100);
              if (pct !== lastReportedPct) {
                lastReportedPct = pct;
                setState((prev) => ({ ...prev, bufferedPercent: pct }));
              }
            }
          }
          blob = new Blob(chunks, { type: 'video/mp4' });
        } else {
          blob = await res.blob();
          if (cancelled) return;
        }

        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        video.src = objectUrl;
        video.load();
      } catch (err) {
        if (cancelled || abortController.signal.aborted) return;
        const message = err instanceof Error ? err.message : 'Unable to fetch video stream.';
        setState((prev) => ({ ...prev, error: message }));
      }
    };

    void preloadIntoMemory();

    const handleScroll = () => {
      if (!readyRef.current) return;
      computeScrollTarget();
      scheduleFrame();
    };

    const handleResize = () => {
      computeScrollTarget();
      scheduleFrame();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      cancelled = true;
      abortController.abort();
      video.removeEventListener('loadedmetadata', handleLoadedMetadata);
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('canplay', handleCanPlay);
      video.removeEventListener('seeked', handleSeeked);
      video.removeEventListener('play', handlePlayAttempt);
      video.removeEventListener('error', handleError);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [computeScrollTarget, reloadNonce, scheduleFrame, videoRef, videoUrl]);

  return { ...state, retryLoad };
}
