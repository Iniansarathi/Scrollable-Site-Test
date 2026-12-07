import React from 'react';

interface ClosingOverlayProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  onReplay: () => void;
}

export const ClosingOverlay: React.FC<ClosingOverlayProps> = ({
  containerRef,
  onReplay,
}) => {
  return (
    <div
      ref={containerRef}
      data-testid="closing-overlay"
      className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#050608]/58 px-6 text-center backdrop-blur-[2px]"
      style={{
        opacity: 0,
        transform: 'translate3d(0, 16px, 0)',
        willChange: 'opacity, transform',
      }}
    >
      <span className="font-mono-tech text-[10px] tracking-[0.36em] text-[#f3f1ec]/60 uppercase">
        FINALE · END OF SEQUENCE
      </span>

      <h2 className="font-display mt-5 max-w-3xl text-3xl font-light tracking-[-0.03em] text-[#f3f1ec] drop-shadow-[0_6px_32px_rgba(0,0,0,0.7)] sm:text-5xl md:text-6xl lg:text-7xl">
        THE JOURNEY NEVER ENDS.
      </h2>

      <p className="mt-5 font-mono-tech text-xs tracking-[0.3em] text-[#f3f1ec]/80 uppercase">
        SCROLL TO REPLAY.
      </p>

      <button
        type="button"
        onClick={onReplay}
        data-testid="replay-button"
        className="mt-10 inline-flex cursor-pointer items-center gap-3 rounded-full border border-[#f3f1ec]/25 bg-[#050608]/50 px-7 py-3 font-mono-tech text-[11px] tracking-[0.28em] text-[#f3f1ec] uppercase transition duration-300 hover:border-[#f3f1ec]/70 hover:bg-[#f3f1ec]/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-[#f3f1ec]"
      >
        <span aria-hidden="true" className="text-sm leading-none">
          ↑
        </span>
        <span>Return to Start</span>
      </button>
    </div>
  );
};
