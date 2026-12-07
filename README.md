# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by HTML5 Video API, `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Architecture

- **`public/videos/DJI_0232-web.mp4`** (`2560×1440` QHD, `libx264`, `-crf 20`, `-maxrate 10M`, `-g 15`, `-bf 0`, `+faststart`, `85 MiB`): Streams from Vercel's regional Edge CDN into an in-memory `Blob` URL with real byte-level download progress (`0%–100%`), eliminating remote HTTP Range latency during forward and reverse scroll-scrubbing while preserving crisp QHD detail.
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
