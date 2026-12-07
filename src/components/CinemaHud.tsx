import React from 'react';

interface CinemaHudProps {
  hudRef: React.RefObject<HTMLDivElement | null>;
  progressBarRef: React.RefObject<HTMLDivElement | null>;
  timecodeRef: React.RefObject<HTMLSpanElement | null>;
  percentRef: React.RefObject<HTMLSpanElement | null>;
}

export const CinemaHud: React.FC<CinemaHudProps> = ({
  hudRef,
  progressBarRef,
  timecodeRef,
  percentRef,
}) => {
  return (
    <div
      ref={hudRef}
      className="pointer-events-none absolute inset-x-0 bottom-0 z-25 flex flex-col px-6 pb-4 sm:px-12 sm:pb-6 md:px-16"
      style={{ opacity: 0, willChange: 'opacity' }}
    >
      <div className="mb-2.5 flex items-center justify-between font-mono-tech text-[10px] tracking-[0.26em] text-[#f3f1ec]/55 uppercase">
        <span ref={timecodeRef}>00:00.0 / 00:00.0</span>
        <span ref={percentRef}>0%</span>
      </div>
      <div className="h-[1px] w-full overflow-hidden bg-[#f3f1ec]/15">
        <div
          ref={progressBarRef}
          className="h-full w-full origin-left bg-[#f3f1ec]/80"
          style={{ transform: 'scaleX(0)', willChange: 'transform' }}
        />
      </div>
    </div>
  );
};
