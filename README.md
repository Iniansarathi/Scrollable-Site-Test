# BEYOND THE FRAME — Scroll-Controlled Cinematic Experience

A premium, scroll-driven cinematic web experience powered by HTML5 Video API, `requestAnimationFrame`, and React + Vite + TypeScript + Tailwind CSS.

## Local Video Assets

Large video binaries (`Video Clips/DJI_0232.MP4` and `optimized/DJI_0232-hq.mp4`) are excluded from Git because they exceed GitHub's 100 MB file limit.

1. Place your source drone clip at:
   `Video Clips/DJI_0232.MP4`
2. Generate the scrub-optimized QHD H.264 file (`2560×1440`, 2-frame GOP, zero B-frames, `faststart`) using FFmpeg:
   ```bash
   ffmpeg -y -i "Video Clips/DJI_0232.MP4" -vf scale=2560:1440 -c:v libx264 -preset fast -crf 17 -maxrate 45M -bufsize 90M -g 2 -keyint_min 2 -bf 0 -pix_fmt yuv420p -movflags +faststart -an "optimized/DJI_0232-hq.mp4"
   ```
3. `public/videos/DJI_0232-poster.jpg` is included in the repository as the initial frame poster.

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
