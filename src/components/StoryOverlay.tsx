import React from 'react';
import type { StoryChapter } from '../config/story';

interface StoryOverlayProps {
  chapters: StoryChapter[];
  chapterRefs: React.MutableRefObject<(HTMLDivElement | null)[]>;
}

const POSITION_CLASSES: Record<StoryChapter['position'], string> = {
  'bottom-left': 'bottom-14 left-6 sm:bottom-20 sm:left-12 md:left-16 items-start text-left',
  'top-left': 'top-14 left-6 sm:top-20 sm:left-12 md:left-16 items-start text-left',
  'bottom-right': 'bottom-14 right-6 sm:bottom-20 sm:right-12 md:right-16 items-end text-right',
};

export const StoryOverlay: React.FC<StoryOverlayProps> = ({ chapters, chapterRefs }) => {
  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {chapters.map((chapter, idx) => (
        <div
          key={chapter.id}
          ref={(el) => {
            chapterRefs.current[idx] = el;
          }}
          data-testid={`story-chapter-${chapter.id}`}
          className={`absolute flex max-w-md flex-col sm:max-w-lg ${POSITION_CLASSES[chapter.position]}`}
          style={{
            opacity: 0,
            transform: 'translate3d(0, 18px, 0)',
            willChange: 'opacity, transform',
          }}
        >
          <span className="font-mono-tech text-[10px] tracking-[0.34em] text-[#f3f1ec]/65 uppercase drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
            {chapter.eyebrow}
          </span>
          <h2 className="font-display mt-2.5 text-2xl font-light tracking-[-0.02em] text-[#f3f1ec] drop-shadow-[0_4px_24px_rgba(0,0,0,0.8)] sm:text-4xl md:text-[2.65rem] md:leading-[1.06]">
            {chapter.headline}
          </h2>
          <p className="mt-2.5 max-w-sm text-xs font-light leading-relaxed tracking-[0.04em] text-[#f3f1ec]/80 drop-shadow-[0_2px_12px_rgba(0,0,0,0.85)] sm:text-sm">
            {chapter.caption}
          </p>
        </div>
      ))}
    </div>
  );
};
