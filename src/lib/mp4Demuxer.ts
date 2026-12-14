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

export interface MoovLocation {
  ftypEnd: number;
  moovOffset: number;
  moovSize: number;
  totalBytes: number;
}

/**
 * Replaces top-level `udta` box tags inside a `moov` atom with `free` in memory
 * so `mp4box` cleanly skips QuickTime metadata atoms (such as DJI `©xyz`) without
 * shifting any `stco`/`co64` sample byte offsets.
 */
function maskUdtaInBuffer(bytes: Uint8Array): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;

  while (pos + 8 <= bytes.byteLength) {
    let boxSize = view.getUint32(pos, false);
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7],
    );
    let headerLen = 8;
    if (boxSize === 1 && pos + 16 <= bytes.byteLength) {
      boxSize = Number(view.getBigUint64(pos + 8, false));
      headerLen = 16;
    } else if (boxSize === 0) {
      boxSize = bytes.byteLength - pos;
    }
    if (boxSize < 8) break;

    if (type === 'moov') {
      let inner = pos + headerLen;
      const moovEnd = Math.min(bytes.byteLength, pos + boxSize);
      while (inner + 8 <= moovEnd) {
        let subSize = view.getUint32(inner, false);
        const subType = String.fromCharCode(
          bytes[inner + 4],
          bytes[inner + 5],
          bytes[inner + 6],
          bytes[inner + 7],
        );
        if (subSize === 1 && inner + 16 <= moovEnd) {
          subSize = Number(view.getBigUint64(inner + 8, false));
        } else if (subSize === 0) {
          subSize = moovEnd - inner;
        }
        if (subSize < 8) break;
        if (subType === 'udta') {
          // Overwrite 'udta' -> 'free'
          bytes[inner + 4] = 0x66;
          bytes[inner + 5] = 0x72;
          bytes[inner + 6] = 0x65;
          bytes[inner + 7] = 0x65;
        }
        inner += subSize;
      }
      break;
    }
    pos += boxSize;
  }
}

/**
 * Walks top-level MP4 boxes via small HTTP Range requests when `moov` is stored
 * after `mdat` (non-faststart camera MP4s such as raw DJI 4K clips).
 */
export async function findMoovLocation(
  headBytes: Uint8Array,
  totalBytes: number,
  fetchRange: (start: number, endInclusive: number) => Promise<Uint8Array>,
): Promise<MoovLocation | null> {
  if (totalBytes <= 16) return null;
  let pos = 0;
  let ftypEnd = 0;

  for (let hops = 0; hops < 24 && pos + 8 <= totalBytes; hops++) {
    let header: Uint8Array;
    if (pos + 16 <= headBytes.byteLength) {
      header = headBytes.subarray(pos, pos + 16);
    } else {
      const end = Math.min(totalBytes - 1, pos + 15);
      header = await fetchRange(pos, end);
    }
    if (header.byteLength < 8) break;

    const view = new DataView(header.buffer, header.byteOffset, header.byteLength);
    let boxSize = view.getUint32(0, false);
    const type = String.fromCharCode(header[4], header[5], header[6], header[7]);
    if (boxSize === 1 && header.byteLength >= 16) {
      boxSize = Number(view.getBigUint64(8, false));
    } else if (boxSize === 0) {
      boxSize = totalBytes - pos;
    }
    if (boxSize < 8) break;

    if (type === 'ftyp') {
      ftypEnd = pos + boxSize;
    } else if (type === 'moov') {
      return { ftypEnd: Math.max(ftypEnd, 28), moovOffset: pos, moovSize: boxSize, totalBytes };
    }
    pos += boxSize;
  }
  return null;
}

/**
 * Parses the `moov` header from an initial byte chunk (or concatenated `ftyp` + `moov`)
 * using `mp4box` and builds sample + GOP byte-range tables for WebCodecs.
 */
export function parseMp4Header(initialChunk: ArrayBuffer): Promise<ParsedMp4Index> {
  return new Promise((resolve, reject) => {
    const cleanBuf = initialChunk.slice(0);
    maskUdtaInBuffer(new Uint8Array(cleanBuf));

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

    const buf = MP4BoxBuffer.fromArrayBuffer(cleanBuf, 0);
    mp4.appendBuffer(buf);
    mp4.flush();

    if (!settled) {
      settled = true;
      reject(new Error('Initial chunk did not contain complete MP4 moov metadata.'));
    }
  });
}
