# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by HTML5 Video API, `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Architecture

- **`public/videos/DJI_0232-web.mp4`** (`1920×1080`, `libx264 -preset slow`, `-crf 20`, `-maxrate 5.6M`, `-g 4`, `-bf 0`, `+faststart`, `~48 MB`): Streams from Vercel's regional Edge CDN into an in-memory `Blob` URL with real byte-level download progress (`0%–100%`), giving `~12 ms` in-RAM seeking paired with smooth `rAF` scroll-glide interpolation.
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
