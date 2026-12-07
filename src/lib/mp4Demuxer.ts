import {
  createFile,
  DataStream,
  Endianness,
  MP4BoxBuffer,
  type Movie,
  type Sample,
} from 'mp4box';

export interface VideoSampleMeta {
  index: number;
  offset: number;
  size: number;
  isSync: boolean;
  timeSeconds: number;
}

export interface GopMeta {
  index: number;
  startFrame: number;
  endFrame: number;
  minByteOffset: number;
  maxByteEnd: number;
}

export interface ParsedMp4Index {
  codec: string;
  codedWidth: number;
  codedHeight: number;
  duration: number;
  description: Uint8Array;
  samples: VideoSampleMeta[];
  gops: GopMeta[];
  frameToGop: Int32Array;
}

/**
 * Parses the `moov` header from an initial byte chunk of a `+faststart` MP4
 * using `mp4box` and builds sample + GOP byte-range tables for WebCodecs.
 */
export function parseMp4Header(initialChunk: ArrayBuffer): Promise<ParsedMp4Index> {
  return new Promise((resolve, reject) => {
    const mp4 = createFile();
    let settled = false;

    mp4.onError = (_module: string, msg: string) => {
      if (settled) return;
      settled = true;
      reject(new Error(`MP4 parse error: ${msg}`));
    };

    mp4.onReady = (info: Movie) => {
      if (settled) return;
      settled = true;

      try {
        const videoTrack = info.videoTracks[0];
        if (!videoTrack || !videoTrack.video) {
          reject(new Error('No video track found in MP4.'));
          return;
        }

        const trak = mp4.getTrackById(videoTrack.id);
        const stsdEntry = trak?.mdia?.minf?.stbl?.stsd?.entries?.[0] as
          | { avcC?: { write: (s: DataStream) => void }; hvcC?: { write: (s: DataStream) => void } }
          | undefined;

        const configBox = stsdEntry?.avcC ?? stsdEntry?.hvcC;
        if (!configBox) {
          reject(new Error('Missing avcC/hvcC codec configuration box in MP4.'));
          return;
        }

        const ds = new DataStream(undefined, 0, Endianness.BIG_ENDIAN);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        configBox.write(ds as any);
        const description = new Uint8Array(ds.buffer, 8).slice();

        const rawSamples: Sample[] = mp4.getTrackSamplesInfo(videoTrack.id);
        if (!rawSamples || rawSamples.length === 0) {
          reject(new Error('No video samples indexed in MP4.'));
          return;
        }

        const samples: VideoSampleMeta[] = new Array(rawSamples.length);
        const gops: GopMeta[] = [];
        const frameToGop = new Int32Array(rawSamples.length);

        let currentGop: GopMeta | null = null;
        for (let i = 0; i < rawSamples.length; i++) {
          const s = rawSamples[i];
          const isSync = Boolean(s.is_sync);
          const byteEnd = s.offset + s.size;
          const timeSeconds = s.timescale > 0 ? s.cts / s.timescale : i / 29.97;

          samples[i] = {
            index: i,
            offset: s.offset,
            size: s.size,
            isSync,
            timeSeconds,
          };

          if (isSync || currentGop === null) {
            if (currentGop) {
              gops.push(currentGop);
            }
            currentGop = {
              index: gops.length,
              startFrame: i,
              endFrame: i,
              minByteOffset: s.offset,
              maxByteEnd: byteEnd,
            };
          } else {
            currentGop.endFrame = i;
            if (s.offset < currentGop.minByteOffset) {
              currentGop.minByteOffset = s.offset;
            }
            if (byteEnd > currentGop.maxByteEnd) {
              currentGop.maxByteEnd = byteEnd;
            }
          }
          frameToGop[i] = currentGop.index;
        }
        if (currentGop) {
          gops.push(currentGop);
        }

        const duration =
          videoTrack.timescale > 0
            ? videoTrack.duration / videoTrack.timescale
            : info.duration / info.timescale;

        resolve({
          codec: videoTrack.codec,
          codedWidth: videoTrack.video.width,
          codedHeight: videoTrack.video.height,
          duration,
          description,
          samples,
          gops,
          frameToGop,
        });
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to index MP4 metadata.'));
      }
    };

    const buf = MP4BoxBuffer.fromArrayBuffer(initialChunk.slice(0), 0);
    mp4.appendBuffer(buf);
    mp4.flush();

    if (!settled) {
      settled = true;
      reject(new Error('Initial chunk did not contain complete MP4 moov metadata.'));
    }
  });
}
