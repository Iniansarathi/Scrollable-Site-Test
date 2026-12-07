# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by **WebCodecs (`VideoDecoder` + `mp4box`)** on `<canvas>` (with HTML5 `<video>` fallback), `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Architecture

- **WebCodecs GOP Engine ([useWebCodecsScroll.ts](src/hooks/useWebCodecsScroll.ts), [mp4Demuxer.ts](src/lib/mp4Demuxer.ts)):** Parses the `moov` sample index from the initial 512 KB chunk, decodes GOP 0 immediately (`~1s` startup), maintains a sliding-window GPU `ImageBitmap` cache (`±105` frames) with automatic eviction, and streams remaining GOPs in the background (with instant HTTP `206` Range jumps if scrolling ahead).
- **`public/videos/DJI_0232-web.mp4`** (`3840×2160` native 4K, `libx264 -preset medium`, `-crf 19`, `-maxrate 28M`, `-g 4`, `-bf 0`, `+faststart`, `49.7 MiB`, `14.1s` `5×` full-orbit cut): Delivers razor-sharp 4K detail across the entire flight while fitting under GitHub's `50 MB` recommendation and decoding 4-frame GOPs cleanly in `< 20 ms`.
- **`public/videos/DJI_0232-poster.jpg`:** Initial Frame 0 poster.

## Running Locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`, or pass `-- --port 3000` to use another port).

### Production Preview

```bash
npm run build
npm run preview
```
