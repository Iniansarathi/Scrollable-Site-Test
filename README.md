# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by **WebCodecs (`VideoDecoder` + `mp4box`)** on `<canvas>` (with HTML5 `<video>` fallback), `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Architecture

- **WebCodecs GOP Engine ([useWebCodecsScroll.ts](src/hooks/useWebCodecsScroll.ts), [mp4Demuxer.ts](src/lib/mp4Demuxer.ts)):** Parses the `moov` sample index from the initial 512 KB chunk, decodes GOP 0 immediately (`~1s` startup), maintains a sliding-window GPU `ImageBitmap` cache (`±105` frames) with automatic eviction, and streams remaining GOPs in the background (with instant HTTP `206` Range jumps if scrolling ahead).
- **`public/videos/DJI_0232-web.mp4`** (`1920×1080`, `libx264 -preset slow`, `-crf 20`, `-maxrate 6.2M`, `-g 30`, `-bf 0`, `+faststart`, `52.67 MiB`): Crisp long-GOP quality (`Avg QP: 25–27`) with zero macroblocking and `< 1 ms` cached frame draws.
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
