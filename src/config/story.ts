export interface StoryChapter {
  id: string;
  headline: string;
  caption: string;
  eyebrow: string;
  /** Scroll progress window [start, peakIn, peakOut, end] within 0..1 */
  range: [number, number, number, number];
  /** Safe-zone screen placement designed around DJI_0232.MP4 composition */
  position: 'bottom-left' | 'top-left' | 'bottom-right';
}

/**
 * Narrative beats choreographed directly to the aerial path of DJI_0232.MP4 (70.5s):
 * - 0%–8%: Initial reveal over Frame 0 (rooftops & distant coastal horizon)
 * - 13%–28%: Drone climbs & reveals the elevated highway crossing the greenery
 * - 35%–50%: Orbital sweep aligns directly down the long highway corridor
 * - 57%–72%: Sweeping pan across the dense tropical canopy & sea mist
 * - 77%–89%: Wide horizon expansion under dramatic coastal cloud cover
 * - 92%–100%: Final frame & closing sequence
 */
export const STORY_CHAPTERS: StoryChapter[] = [
  {
    id: 'perspective',
    eyebrow: '01 / ASCENT',
    headline: 'A DIFFERENT PERSPECTIVE.',
    caption: 'Rising above terracotta rooftops into open air.',
    range: [0.12, 0.16, 0.24, 0.28],
    position: 'bottom-left',
  },
  {
    id: 'story',
    eyebrow: '02 / CORRIDOR',
    headline: 'EVERY FRAME TELLS A STORY.',
    caption: 'Where engineered lines carve through coastal greenery.',
    range: [0.34, 0.38, 0.46, 0.50],
    position: 'top-left',
  },
  {
    id: 'motion',
    eyebrow: '03 / ORBIT',
    headline: 'MOMENTS IN MOTION.',
    caption: 'Suspended between emerald canopy and ocean mist.',
    range: [0.56, 0.60, 0.68, 0.72],
    position: 'bottom-left',
  },
  {
    id: 'unseen',
    eyebrow: '04 / HORIZON',
    headline: 'EXPLORE THE UNSEEN.',
    caption: 'Time and altitude shaped by your scroll.',
    range: [0.76, 0.80, 0.86, 0.90],
    position: 'top-left',
  },
];

export const HERO_FADEOUT_END = 0.085;
export const CLOSING_FADEIN_START = 0.915;
export const CLOSING_FULL_AT = 0.965;
