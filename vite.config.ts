import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

/**
 * Serves large local video assets (`Video Clips/` and `optimized/`) with full
 * HTTP 206 Range request support during both `vite dev` and `vite preview`,
 * avoiding duplicating multi-gigabyte media into `dist/` during builds.
 */
function serveLocalVideoClips(): Plugin {
  const clipsDir = path.resolve(__dirname, 'Video Clips');
  const optimizedDir = path.resolve(__dirname, 'optimized');

  const resolveMediaFile = (decodedUrl: string): string | null => {
    if (decodedUrl.startsWith('/Video Clips/')) {
      const rel = decodedUrl.slice('/Video Clips/'.length);
      const target = path.resolve(clipsDir, rel);
      if (target.startsWith(clipsDir + path.sep)) return target;
    }
    if (decodedUrl === '/videos/DJI_0232-hq.mp4') {
      const target = path.resolve(optimizedDir, 'DJI_0232-hq.mp4');
      if (target.startsWith(optimizedDir + path.sep)) return target;
    }
    return null;
  };

  const middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const rawUrl = (req.url || '').split('?')[0];
    let decoded = rawUrl;
    try {
      decoded = decodeURIComponent(rawUrl);
    } catch {
      return next();
    }

    const filePath = resolveMediaFile(decoded);
    if (!filePath || !fs.existsSync(filePath)) {
      return next();
    }

    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return next();

    const total = stat.size;
    const range = req.headers.range;
    const contentType = filePath.toLowerCase().endsWith('.mp4')
      ? 'video/mp4'
      : 'application/octet-stream';

    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      if (!match) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      const start = match[1] ? parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(parseInt(match[2], 10), total - 1) : total - 1;
      if (start >= total || end < start) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=3600',
    });
    fs.createReadStream(filePath).pipe(res);
  };

  return {
    name: 'serve-local-video-clips',
    configureServer(server) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serveLocalVideoClips()],
});
