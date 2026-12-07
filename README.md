# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by HTML5 Video API, `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Hosting & Assets

- **Production (Vercel):** Set `VITE_VIDEO_URL` in Vercel **Environment Variables** to your public Vercel Blob URL for `DJI_0232-hq.mp4` (`2560×1440`, `libx264`, `-crf 17`, `-g 2`, `-bf 0`, `+faststart`).
- **Local Development / Preview:** Automatically falls back to `/videos/DJI_0232-hq.mp4`, served from `optimized/DJI_0232-hq.mp4` with HTTP `206` Range support via [vite.config.ts](vite.config.ts).
- **`public/videos/DJI_0232-poster.jpg`:** Initial Frame 0 poster committed in Git.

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
