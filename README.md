# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by HTML5 Video API, `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Video Assets

- **`public/videos/DJI_0232-web.mp4`** — Deployment-ready `1920×1080` `libx264` MP4 (`~80 MB`, `-g 6`, `-bf 0`, `+faststart`, full `70.53s` timeline) included directly in the repository for GitHub + Vercel static CDN streaming with HTTP Range support.
- **`public/videos/DJI_0232-poster.jpg`** — Initial Frame 0 poster.
- **`Video Clips/DJI_0232.MP4`** — Original untouched 4K drone asset (ignored in Git due to GitHub's 100 MB limit).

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
