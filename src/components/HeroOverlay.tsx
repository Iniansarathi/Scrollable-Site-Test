import React from 'react';

interface HeroOverlayProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
}

export const HeroOverlay: React.FC<HeroOverlayProps> = ({ containerRef }) => {
  return (
    <div
      ref={containerRef}
      data-testid="hero-overlay"
      className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between px-6 py-10 sm:px-12 sm:py-14 md:px-16"
      style={{
        opacity: 1,
        transform: 'translate3d(0, 0, 0)',
        willChange: 'opacity, transform',
      }}
    >
      {/* Top editorial bar */}
      <div className="flex items-center justify-between">
        <span className="font-mono-tech text-[10px] tracking-[0.34em] text-[#f3f1ec]/70 uppercase">
          CHAPTER 00 / ORIGIN
        </span>
        <span className="hidden font-mono-tech text-[10px] tracking-[0.28em] text-[#f3f1ec]/55 uppercase sm:inline">
          SCROLL-DRIVEN CINEMA
        </span>
      </div>

      {/* Center-bottom minimal hero headline */}
      <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
        <h1 className="font-display text-4xl font-light tracking-[-0.03em] text-[#f3f1ec] drop-shadow-[0_6px_32px_rgba(0,0,0,0.65)] sm:text-6xl md:text-7xl lg:text-[5.25rem] lg:leading-[0.98]">
          BEYOND THE FRAME.
        </h1>
        <p className="mt-4 text-sm font-light tracking-[0.18em] text-[#f3f1ec]/85 uppercase drop-shadow-[0_2px_14px_rgba(0,0,0,0.75)] sm:mt-5 sm:text-base">
          An experience in motion.
        </p>
      </div>

      {/* Bottom center animated scroll indicator */}
      <div className="flex flex-col items-center gap-3 pb-2">
        <span className="font-mono-tech text-[10px] tracking-[0.34em] text-[#f3f1ec]/65 uppercase">
          SCROLL TO BEGIN
        </span>
        <div className="relative h-10 w-[1px] overflow-hidden bg-[#f3f1ec]/20">
          <div className="animate-scroll-line absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-transparent via-[#f3f1ec] to-transparent" />
        </div>
      </div>
    </div>
  );
};
