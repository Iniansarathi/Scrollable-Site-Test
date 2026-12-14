import { useCallback, useEffect, useRef, useState } from 'react';
import { findMoovLocation, parseMp4Header, type ParsedMp4Index } from '../lib/mp4Demuxer';

export interface WebCodecsScrollState {
  isSupported: boolean;
  isMetadataReady: boolean;
  isVideoReady: boolean;
  bufferedPercent: number | null;
  duration: number;
  error: string | null;
}

export interface UseWebCodecsScrollOptions {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  videoUrl: string;
  onFrameSync: (progress: number, currentTime: number, duration: number) => void;
}

const INITIAL_HEADER_BYTES = 2_097_152; // 2 MB covers ftyp + moov + GOPs 0..2 in 1 round-trip
const MAX_COMPRESSED_CACHE_BYTES = 96 * 1024 * 1024; // Cap GOP byte cache so 882MB+ streams stay bounded
const LARGE_STREAM_PREFETCH_THRESHOLD = 120 * 1024 * 1024; // Avoid eager full-file download on large 4K streams
const GLIDE_SPEED = 34; // Snappy damping (~110ms settle) for tight scroll sync without stutter
const GLIDE_EPSILON = 0.003;

const PIXEL_LUMA_THRESHOLD = 4;

function getMaxCachedFrames(): number {
  if (typeof window === 'undefined') return 48;
  return window.innerWidth < 640 ? 18 : 64; // 64 desktop frames hold ~2 full 30-frame 4K GOPs smoothly
}

function canvasHasVisiblePixels(canvas: HTMLCanvasElement): boolean {
  if (canvas.width <= 0 || canvas.height <= 0) return false;
  const probe = document.createElement('canvas');
  probe.width = 16;
  probe.height = 16;
  const pctx = probe.getContext('2d');
  if (!pctx) return true;
  pctx.drawImage(canvas, 0, 0, 16, 16);
  const { data } = pctx.getImageData(0, 0, 16, 16);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    sum += data[i] + data[i + 1] + data[i + 2];
  }
  return sum / (16 * 16 * 3) >= PIXEL_LUMA_THRESHOLD;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function drawCoverFrame(
  ctx: CanvasRenderingContext2D,
  frame: ImageBitmap,
  canvasWidth: number,
  canvasHeight: number,
) {
  const vw = frame.width;
  const vh = frame.height;
  if (vw <= 0 || vh <= 0 || canvasWidth <= 0 || canvasHeight <= 0) return;

  const scale = Math.max(canvasWidth / vw, canvasHeight / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (canvasWidth - dw) * 0.5;
  const dy = (canvasHeight - dh) * 0.5;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frame, dx, dy, dw, dh);
}

export function isWebCodecsSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'VideoDecoder' in window &&
    'EncodedVideoChunk' in window
  );
}

export function useWebCodecsScroll({
  scrollContainerRef,
  canvasRef,
  videoUrl,
  onFrameSync,
}: UseWebCodecsScrollOptions) {
  const supported = isWebCodecsSupported();

  const [state, setState] = useState<WebCodecsScrollState>({
    isSupported: supported,
    isMetadataReady: false,
    isVideoReady: false,
    bufferedPercent: null,
    duration: 0,
    error: null,
  });
  const [reloadNonce, setReloadNonce] = useState(0);

  const targetProgressRef = useRef(0);
  const renderedProgressRef = useRef(0);
  const targetTimeRef = useRef(0);
  const renderedTimeRef = useRef(0);
  const durationRef = useRef(0);
  const readyRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const lastFrameAtRef = useRef<number | null>(null);
  const lastDrawnFrameIdxRef = useRef(-1);
  const desiredFrameIdxRef = useRef(0);
  const onFrameSyncRef = useRef(onFrameSync);
  onFrameSyncRef.current = onFrameSync;

  const computeScrollTarget = useCallback(
    (index: ParsedMp4Index | null) => {
      const container = scrollContainerRef.current;
      if (!container) return { progress: 0, targetTime: 0, frameIdx: 0 };

      const maxScroll = Math.max(1, container.offsetHeight - window.innerHeight);
      const rect = container.getBoundingClientRect();
      const scrolled = clamp(-rect.top, 0, maxScroll);
      const progress = clamp(scrolled / maxScroll, 0, 1);

      const dur = durationRef.current;
      const totalFrames = index ? index.samples.length : 0;
      const frameIdx =
        totalFrames > 1
          ? clamp(Math.round(progress * (totalFrames - 1)), 0, totalFrames - 1)
          : 0;
      const targetTime =
        index && totalFrames > 0 ? index.samples[frameIdx].timeSeconds : progress * dur;

      targetProgressRef.current = progress;
      targetTimeRef.current = targetTime;
      desiredFrameIdxRef.current = frameIdx;
      return { progress, targetTime, frameIdx };
    },
    [scrollContainerRef],
  );

  useEffect(() => {
    if (!state.isSupported) return;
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
  }, [state.isSupported, state.isVideoReady]);

  const retryLoad = useCallback(() => {
    readyRef.current = false;
    lastFrameAtRef.current = null;
    lastDrawnFrameIdxRef.current = -1;
    setState({
      isSupported: isWebCodecsSupported(),
      isMetadataReady: false,
      isVideoReady: false,
      bufferedPercent: null,
      duration: 0,
      error: null,
    });
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!supported) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    let selectedHardwareAccel: HardwareAcceleration = 'prefer-hardware';
    let preferCanvasCopy = false;
    let scratchCanvas: HTMLCanvasElement | null = null;
    let scratchCtx: CanvasRenderingContext2D | null = null;
    if (!ctx) return;

    let cancelled = false;
    const abortController = new AbortController();

    let mp4Index: ParsedMp4Index | null = null;
    let decoder: VideoDecoder | null = null;
    let totalFileBytes = 0;

    const frameCache = new Map<number, ImageBitmap>();
    const decodedGops = new Set<number>();
    const gopCompressedCache = new Map<number, Uint8Array>();
    const pendingGopByteFetches = new Map<number, Promise<Uint8Array>>();
    let pendingBitmapTasks: Promise<void>[] = [];

    let isDecodingLoopRunning = false;
    let currentDecodeTargetGop = -1;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        lastDrawnFrameIdxRef.current = -1;
      }
    };

    const drawBestFrame = (targetIdx: number): boolean => {
      const exact = frameCache.get(targetIdx);
      if (exact) {
        if (lastDrawnFrameIdxRef.current !== targetIdx) {
          drawCoverFrame(ctx, exact, canvas.width, canvas.height);
          lastDrawnFrameIdxRef.current = targetIdx;
        }
        return true;
      }

      let bestIdx = -1;
      let bestDist = Infinity;
      for (const idx of frameCache.keys()) {
        const dist = Math.abs(idx - targetIdx);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = idx;
        }
      }
      if (bestIdx !== -1 && (lastDrawnFrameIdxRef.current === -1 || bestDist <= 4)) {
        const fallbackFrame = frameCache.get(bestIdx);
        if (fallbackFrame && lastDrawnFrameIdxRef.current !== bestIdx) {
          drawCoverFrame(ctx, fallbackFrame, canvas.width, canvas.height);
          lastDrawnFrameIdxRef.current = bestIdx;
        }
      }
      return false;
    };

    const evictDistantFrames = (anchorIdx: number) => {
      const maxFrames = getMaxCachedFrames();
      if (frameCache.size <= maxFrames || !mp4Index) return;
      const entries = Array.from(frameCache.keys()).sort(
        (a, b) => Math.abs(b - anchorIdx) - Math.abs(a - anchorIdx),
      );
      while (frameCache.size > maxFrames && entries.length > 0) {
        const evictIdx = entries.shift()!;
        const frame = frameCache.get(evictIdx);
        if (frame) {
          frame.close();
          frameCache.delete(evictIdx);
        }
        const gopIdx = mp4Index.frameToGop[evictIdx];
        decodedGops.delete(gopIdx);
      }
    };

    const fetchRangeBytes = async (start: number, endInclusive: number): Promise<Uint8Array> => {
      const res = await fetch(videoUrl, {
        headers: { Range: `bytes=${start}-${endInclusive}` },
        signal: abortController.signal,
      });
      if (!res.ok && res.status !== 206) {
        throw new Error(`HTTP ${res.status} fetching video range.`);
      }
      const ab = await res.arrayBuffer();
      return new Uint8Array(ab);
    };

    let gopCompressedTotalBytes = 0;

    const setGopCompressedBytes = (gopIdx: number, bytes: Uint8Array) => {
      const existing = gopCompressedCache.get(gopIdx);
      if (existing) {
        gopCompressedTotalBytes -= existing.byteLength;
      }
      gopCompressedCache.set(gopIdx, bytes);
      gopCompressedTotalBytes += bytes.byteLength;

      if (gopCompressedTotalBytes > MAX_COMPRESSED_CACHE_BYTES && mp4Index) {
        const anchorGop = mp4Index.frameToGop[clamp(desiredFrameIdxRef.current, 0, mp4Index.frameToGop.length - 1)] ?? 0;
        const candidates = Array.from(gopCompressedCache.keys()).sort(
          (a, b) => Math.abs(b - anchorGop) - Math.abs(a - anchorGop),
        );
        for (const evictGop of candidates) {
          if (gopCompressedTotalBytes <= MAX_COMPRESSED_CACHE_BYTES) break;
          if (evictGop === currentDecodeTargetGop || Math.abs(evictGop - anchorGop) <= 1) continue;
          const b = gopCompressedCache.get(evictGop);
          if (b) {
            gopCompressedTotalBytes -= b.byteLength;
            gopCompressedCache.delete(evictGop);
          }
        }
      }
    };

    const ensureGopBytes = async (gopIdx: number): Promise<Uint8Array> => {
      const cached = gopCompressedCache.get(gopIdx);
      if (cached) return cached;

      const inflight = pendingGopByteFetches.get(gopIdx);
      if (inflight) return inflight;

      if (!mp4Index) throw new Error('MP4 index not initialized.');
      const gop = mp4Index.gops[gopIdx];
      const promise = fetchRangeBytes(gop.minByteOffset, gop.maxByteEnd - 1)
        .then((bytes) => {
          setGopCompressedBytes(gopIdx, bytes);
          pendingGopByteFetches.delete(gopIdx);
          return bytes;
        })
        .catch((err) => {
          pendingGopByteFetches.delete(gopIdx);
          throw err;
        });

      pendingGopByteFetches.set(gopIdx, promise);
      return promise;
    };

    const decodeSingleGop = async (gopIdx: number) => {
      if (!mp4Index || !decoder || cancelled || decodedGops.has(gopIdx)) return;

      const gop = mp4Index.gops[gopIdx];
      const bytes = await ensureGopBytes(gopIdx);
      if (cancelled || !decoder) return;

      if (decoder.state !== 'configured') {
        decoder.configure({
          codec: mp4Index.codec,
          codedWidth: mp4Index.codedWidth,
          codedHeight: mp4Index.codedHeight,
          description: mp4Index.description,
          hardwareAcceleration: selectedHardwareAccel,
        });
      }

      currentDecodeTargetGop = gopIdx;
      for (let i = gop.startFrame; i <= gop.endFrame; i++) {
        const s = mp4Index.samples[i];
        const rel = s.offset - gop.minByteOffset;
        const chunkData = bytes.subarray(rel, rel + s.size);
        decoder.decode(
          new EncodedVideoChunk({
            type: s.isSync ? 'key' : 'delta',
            timestamp: i * 1000,
            duration: 33_367,
            data: chunkData,
          }),
        );
      }

      await decoder.flush();
      if (pendingBitmapTasks.length > 0) {
        const tasks = pendingBitmapTasks;
        pendingBitmapTasks = [];
        await Promise.all(tasks);
      }
      if (!cancelled) {
        decodedGops.add(gopIdx);
        evictDistantFrames(desiredFrameIdxRef.current);
      }
    };

    const pickNextGopToDecode = (): number | null => {
      if (!mp4Index) return null;
      const idx = clamp(desiredFrameIdxRef.current, 0, mp4Index.samples.length - 1);
      const targetGop = mp4Index.frameToGop[idx];

      if (!decodedGops.has(targetGop)) return targetGop;
      if (targetGop + 1 < mp4Index.gops.length && !decodedGops.has(targetGop + 1)) {
        return targetGop + 1;
      }
      if (targetGop - 1 >= 0 && !decodedGops.has(targetGop - 1)) {
        return targetGop - 1;
      }
      return null;
    };

    const runDecodeLoop = async () => {
      if (isDecodingLoopRunning || !mp4Index || !decoder) return;
      isDecodingLoopRunning = true;

      try {
        while (!cancelled) {
          const gopIdx = pickNextGopToDecode();
          if (gopIdx === null) break;

          await decodeSingleGop(gopIdx);

          if (!cancelled && mp4Index && readyRef.current) {
            const activeFrame = clamp(
              Math.round(renderedProgressRef.current * (mp4Index.samples.length - 1)),
              0,
              mp4Index.samples.length - 1,
            );
            drawBestFrame(activeFrame);
            canvas.dataset.currentTime = renderedTimeRef.current.toFixed(4);
            canvas.dataset.frameIndex = String(activeFrame);
          }
        }
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Video decode failure.';
          setState((prev) => ({ ...prev, error: msg }));
        }
      } finally {
        isDecodingLoopRunning = false;
      }
    };

    const runAnimationFrame = (now: number) => {
      rafIdRef.current = null;
      if (cancelled) return;

      const prevTime = lastFrameAtRef.current ?? now;
      const dt = clamp((now - prevTime) / 1000, 0.001, 0.05);
      lastFrameAtRef.current = now;

      const targetTime = targetTimeRef.current;
      const targetProgress = targetProgressRef.current;
      const timeGap = targetTime - renderedTimeRef.current;
      const progressGap = targetProgress - renderedProgressRef.current;

      let needsMore = false;
      if (Math.abs(timeGap) > GLIDE_EPSILON || Math.abs(progressGap) > 0.0002) {
        const alpha = 1 - Math.exp(-GLIDE_SPEED * dt);
        renderedTimeRef.current += timeGap * alpha;
        renderedProgressRef.current += progressGap * alpha;
        needsMore = true;
      } else {
        renderedTimeRef.current = targetTime;
        renderedProgressRef.current = targetProgress;
        lastFrameAtRef.current = null;
      }

      onFrameSyncRef.current(
        renderedProgressRef.current,
        renderedTimeRef.current,
        durationRef.current,
      );

      if (mp4Index && readyRef.current) {
        const totalFrames = mp4Index.samples.length;
        const frameIdx = clamp(
          Math.round(renderedProgressRef.current * (totalFrames - 1)),
          0,
          totalFrames - 1,
        );
        desiredFrameIdxRef.current = frameIdx;
        canvas.dataset.currentTime = renderedTimeRef.current.toFixed(4);
        canvas.dataset.frameIndex = String(frameIdx);

        const drawnExact = drawBestFrame(frameIdx);
        if (!drawnExact || pickNextGopToDecode() !== null) {
          void runDecodeLoop();
        }
      }

      if (needsMore) {
        rafIdRef.current = window.requestAnimationFrame(runAnimationFrame);
      }
    };

    const scheduleFrame = () => {
      if (rafIdRef.current !== null || cancelled) return;
      rafIdRef.current = window.requestAnimationFrame(runAnimationFrame);
    };

    const startBackgroundPrefetch = async (index: ParsedMp4Index, startOffset: number) => {
      try {
        const firstUnloadedGop = index.gops.find((g) => !gopCompressedCache.has(g.index));
        if (!firstUnloadedGop) {
          setState((prev) => ({ ...prev, bufferedPercent: 100 }));
          return;
        }
        const fetchFrom = Math.min(startOffset, firstUnloadedGop.minByteOffset);
        const res = await fetch(videoUrl, {
          headers: { Range: `bytes=${fetchFrom}-` },
          signal: abortController.signal,
        });
        if (!res.ok && res.status !== 206) return;
        if (!res.body) return;

        const reader = res.body.getReader();
        let buffer = new Uint8Array(0);
        let bufferStart = fetchFrom;
        let nextGopIdx = index.gops.findIndex((g) => g.maxByteEnd > fetchFrom);
        if (nextGopIdx === -1) nextGopIdx = index.gops.length;

        while (true) {
          const { done, value } = await reader.read();
          if (cancelled) {
            await reader.cancel();
            return;
          }
          if (value && value.byteLength > 0) {
            const combined = new Uint8Array(buffer.byteLength + value.byteLength);
            combined.set(buffer, 0);
            combined.set(value, buffer.byteLength);
            buffer = combined;

            while (nextGopIdx < index.gops.length) {
              const gop = index.gops[nextGopIdx];
              const relStart = gop.minByteOffset - bufferStart;
              const relEnd = gop.maxByteEnd - bufferStart;
              if (relEnd > buffer.byteLength) break;

              if (relStart >= 0 && !gopCompressedCache.has(gop.index)) {
                setGopCompressedBytes(gop.index, buffer.slice(relStart, relEnd));
              }
              nextGopIdx += 1;

              if (nextGopIdx < index.gops.length) {
                const keepFrom = Math.max(0, index.gops[nextGopIdx].minByteOffset - bufferStart);
                if (keepFrom > 0 && keepFrom <= buffer.byteLength) {
                  buffer = buffer.slice(keepFrom);
                  bufferStart += keepFrom;
                }
              }
            }

            const pct =
              totalFileBytes > 0
                ? clamp(Math.round(((bufferStart + buffer.byteLength) / totalFileBytes) * 100), 1, 100)
                : null;
            if (pct !== null) {
              setState((prev) =>
                prev.bufferedPercent === pct ? prev : { ...prev, bufferedPercent: pct },
              );
            }
          }
          if (done) break;
        }

        if (!cancelled) {
          setState((prev) => ({ ...prev, bufferedPercent: 100 }));
        }
      } catch {
        // Non-fatal: on-demand Range requests handle any un-prefetched GOPs
      }
    };

    const initialize = async () => {
      try {
        resizeCanvas();
        const headRes = await fetch(videoUrl, {
          headers: { Range: `bytes=0-${INITIAL_HEADER_BYTES - 1}` },
          signal: abortController.signal,
        });
        if (!headRes.ok && headRes.status !== 206) {
          throw new Error(`HTTP ${headRes.status} loading video header.`);
        }
        const contentType = headRes.headers.get('content-type') || '';
        if (contentType.includes('text/html')) {
          throw new Error('Unexpected HTML response instead of MP4 video.');
        }

        const contentRange = headRes.headers.get('content-range');
        if (contentRange) {
          const match = /\/(\d+)$/.exec(contentRange);
          if (match) totalFileBytes = parseInt(match[1], 10);
        }
        if (totalFileBytes <= 0 && headRes.status === 206) {
          // Cross-origin hosts (e.g. Vercel Blob without Access-Control-Expose-Headers: Content-Range)
          // omit Content-Range from JS headers(); HEAD exposes the full Content-Length.
          try {
            const headSizeRes = await fetch(videoUrl, {
              method: 'HEAD',
              signal: abortController.signal,
            });
            const fullLength = headSizeRes.headers.get('content-length');
            if (fullLength) totalFileBytes = parseInt(fullLength, 10);
          } catch {
            // Fall back to response Content-Length below
          }
        }
        if (totalFileBytes <= 0) {
          const cl = headRes.headers.get('content-length');
          if (cl) totalFileBytes = parseInt(cl, 10);
        }

        const headBuf = await headRes.arrayBuffer();
        if (cancelled) return;

        const headBytes = new Uint8Array(headBuf);
        let parsed: ParsedMp4Index;
        try {
          parsed = await parseMp4Header(headBuf);
        } catch (initialParseErr) {
          // Support non-faststart MP4s (e.g. raw 4K camera files with `moov` at EOF)
          const moovLoc =
            totalFileBytes > headBytes.byteLength
              ? await findMoovLocation(headBytes, totalFileBytes, fetchRangeBytes)
              : null;
          if (!moovLoc) {
            throw initialParseErr;
          }
          const moovBytes = await fetchRangeBytes(
            moovLoc.moovOffset,
            moovLoc.moovOffset + moovLoc.moovSize - 1,
          );
          if (cancelled) return;
          const ftypBytes = headBytes.subarray(0, moovLoc.ftypEnd);
          const combined = new Uint8Array(ftypBytes.byteLength + moovBytes.byteLength);
          combined.set(ftypBytes, 0);
          combined.set(moovBytes, ftypBytes.byteLength);
          parsed = await parseMp4Header(combined.buffer);
        }
        if (cancelled) return;

        const hwCheck = await VideoDecoder.isConfigSupported({
          codec: parsed.codec,
          codedWidth: parsed.codedWidth,
          codedHeight: parsed.codedHeight,
          description: parsed.description,
          hardwareAcceleration: 'prefer-hardware',
        });
        if (hwCheck.supported) {
          selectedHardwareAccel = 'prefer-hardware';
        } else {
          const fallbackCheck = await VideoDecoder.isConfigSupported({
            codec: parsed.codec,
            codedWidth: parsed.codedWidth,
            codedHeight: parsed.codedHeight,
            description: parsed.description,
            hardwareAcceleration: 'no-preference',
          });
          if (!fallbackCheck.supported) {
            setState((prev) => ({ ...prev, isSupported: false }));
            return;
          }
          selectedHardwareAccel = 'no-preference';
        }

        mp4Index = parsed;
        durationRef.current = parsed.duration;
        canvas.dataset.duration = parsed.duration.toFixed(4);
        canvas.dataset.videoWidth = String(parsed.codedWidth);
        canvas.dataset.videoHeight = String(parsed.codedHeight);

        for (const gop of parsed.gops) {
          if (gop.maxByteEnd <= headBytes.byteLength) {
            setGopCompressedBytes(gop.index, headBytes.slice(gop.minByteOffset, gop.maxByteEnd));
          } else {
            break;
          }
        }

        setState((prev) => ({
          ...prev,
          isMetadataReady: true,
          duration: parsed.duration,
          bufferedPercent:
            totalFileBytes > 0
              ? clamp(Math.round((headBytes.byteLength / totalFileBytes) * 100), 1, 100)
              : null,
        }));

        const copyFrameViaCanvas = async (vf: VideoFrame): Promise<ImageBitmap> => {
          const vw = vf.displayWidth || vf.codedWidth;
          const vh = vf.displayHeight || vf.codedHeight;
          if (!scratchCanvas) {
            scratchCanvas = document.createElement('canvas');
          }
          if (scratchCanvas.width !== vw || scratchCanvas.height !== vh) {
            scratchCanvas.width = vw;
            scratchCanvas.height = vh;
            scratchCtx = scratchCanvas.getContext('2d', { alpha: false });
          }
          if (!scratchCtx) {
            throw new Error('Unable to create offscreen canvas for video frame snapshot.');
          }
          scratchCtx.drawImage(vf, 0, 0, vw, vh);
          return createImageBitmap(scratchCanvas);
        };

        let decoderFailedOnStartup = false;
        decoder = new VideoDecoder({
          output: (vf: VideoFrame) => {
            const frameIdx = Math.round(vf.timestamp / 1000);
            const task = (async () => {
              try {
                let bm: ImageBitmap;
                if (preferCanvasCopy) {
                  bm = await copyFrameViaCanvas(vf);
                } else {
                  try {
                    bm = await createImageBitmap(vf);
                  } catch {
                    // Some mobile WebKit builds cannot convert VideoFrame directly via createImageBitmap
                    preferCanvasCopy = true;
                    bm = await copyFrameViaCanvas(vf);
                  }
                }
                if (cancelled) {
                  bm.close();
                  return;
                }
                const existing = frameCache.get(frameIdx);
                if (existing) existing.close();
                frameCache.set(frameIdx, bm);
                if (readyRef.current && Math.abs(frameIdx - desiredFrameIdxRef.current) <= 2) {
                  scheduleFrame();
                }
              } catch {
                // Handled by empty-frame verification gate if startup fails
              } finally {
                try {
                  vf.close();
                } catch {
                  // Ignore already-closed VideoFrame
                }
              }
            })();
            pendingBitmapTasks.push(task);
          },
          error: (err) => {
            if (cancelled) return;
            if (!readyRef.current) {
              decoderFailedOnStartup = true;
              setState((prev) => ({ ...prev, isSupported: false, error: null }));
              return;
            }
            setState((prev) => ({
              ...prev,
              error: `Decoder error on GOP ${currentDecodeTargetGop}: ${err.message}`,
            }));
          },
        });

        decoder.configure({
          codec: parsed.codec,
          codedWidth: parsed.codedWidth,
          codedHeight: parsed.codedHeight,
          description: parsed.description,
          hardwareAcceleration: selectedHardwareAccel,
        });

        // Decode Frame 0 immediately: if GOP 0 is already buffered in headBytes, decode all of GOP 0;
        // otherwise decode just Frame 0 keyframe from headBytes for instant first paint, then decode GOP 0 in background.
        try {
          const s0 = parsed.samples[0];
          if (!gopCompressedCache.has(0) && s0.isSync && s0.offset + s0.size <= headBytes.byteLength) {
            currentDecodeTargetGop = 0;
            decoder.decode(
              new EncodedVideoChunk({
                type: 'key',
                timestamp: 0,
                duration: 33_367,
                data: headBytes.subarray(s0.offset, s0.offset + s0.size),
              }),
            );
            await decoder.flush();
            if (pendingBitmapTasks.length > 0) {
              const tasks = pendingBitmapTasks;
              pendingBitmapTasks = [];
              await Promise.all(tasks);
            }
          } else {
            await decodeSingleGop(0);
          }
        } catch {
          if (!cancelled) {
            setState((prev) => ({ ...prev, isSupported: false, error: null }));
          }
          return;
        }
        if (cancelled || decoderFailedOnStartup) return;

        const { progress, targetTime, frameIdx } = computeScrollTarget(parsed);
        renderedProgressRef.current = progress;
        renderedTimeRef.current = targetTime;
        canvas.dataset.currentTime = targetTime.toFixed(4);
        canvas.dataset.frameIndex = String(frameIdx);
        drawBestFrame(frameIdx);

        // Verify a real non-black frame actually rendered before dismissing the loading curtain
        if (frameCache.size === 0 || !canvasHasVisiblePixels(canvas)) {
          setState((prev) => ({ ...prev, isSupported: false, error: null }));
          return;
        }

        readyRef.current = true;
        scheduleFrame();

        setState((prev) => ({
          ...prev,
          isMetadataReady: true,
          isVideoReady: true,
          duration: parsed.duration,
          error: null,
        }));

        // Decode neighboring GOPs + stream remaining file bytes non-blocking in background
        // (skip blind full-file download for large >120MB streams; fetch on-demand GOPs via Range instead)
        void runDecodeLoop();
        if (
          headRes.status !== 200 &&
          headBytes.byteLength < totalFileBytes &&
          totalFileBytes <= LARGE_STREAM_PREFETCH_THRESHOLD
        ) {
          void startBackgroundPrefetch(parsed, headBytes.byteLength);
        } else {
          setState((prev) => ({ ...prev, bufferedPercent: 100 }));
        }
      } catch (err) {
        if (cancelled || abortController.signal.aborted) return;
        // If startup fails on external/CORS URL before initial frame, gracefully fall back to <video>
        if (!readyRef.current && /^https?:\/\//i.test(videoUrl)) {
          setState((prev) => ({ ...prev, isSupported: false, error: null }));
          return;
        }
        const message = err instanceof Error ? err.message : 'Failed to initialize video stream.';
        setState((prev) => ({ ...prev, error: message }));
      }
    };

    void initialize();

    const handleScroll = () => {
      if (!readyRef.current || !mp4Index) return;
      computeScrollTarget(mp4Index);
      scheduleFrame();
    };

    const handleResize = () => {
      resizeCanvas();
      if (!mp4Index) return;
      const { progress, targetTime, frameIdx } = computeScrollTarget(mp4Index);
      renderedProgressRef.current = progress;
      renderedTimeRef.current = targetTime;
      drawBestFrame(frameIdx);
      scheduleFrame();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleResize, { passive: true });

    return () => {
      cancelled = true;
      abortController.abort();
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (decoder && decoder.state !== 'closed') {
        try {
          decoder.close();
        } catch {
          // Ignore close errors during teardown
        }
      }
      for (const vf of frameCache.values()) {
        vf.close();
      }
      frameCache.clear();
      gopCompressedCache.clear();
    };
  }, [canvasRef, computeScrollTarget, reloadNonce, supported, videoUrl]);

  return { ...state, retryLoad };
}
