import React from 'react';

interface LoadingScreenProps {
  isReady: boolean;
  isMetadataReady: boolean;
  bufferedPercent: number | null;
  error: string | null;
  onRetry: () => void;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  isReady,
  isMetadataReady,
  bufferedPercent,
  error,
  onRetry,
}) => {
  return (
    <div
      aria-hidden={isReady}
      data-testid="loading-screen"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#050608] px-6 transition-all duration-700 ease-out ${
        isReady ? 'pointer-events-none opacity-0 scale-[1.01]' : 'opacity-100 scale-100'
      }`}
    >
      <div className="flex w-full max-w-xs flex-col items-center text-center">
        <span className="font-mono-tech text-[10px] tracking-[0.38em] text-[#f3f1ec]/45 uppercase">
          AERIAL SEQUENCE · 0232
        </span>

        {error ? (
          <div className="mt-8 flex flex-col items-center gap-4">
            <p className="text-sm font-light text-[#f3f1ec]/80">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="cursor-pointer rounded-full border border-[#f3f1ec]/25 px-5 py-2 text-xs tracking-[0.22em] text-[#f3f1ec] uppercase transition hover:border-[#f3f1ec]/60 hover:bg-[#f3f1ec]/5"
            >
              Retry Stream
            </button>
          </div>
        ) : (
          <>
            <div className="relative mt-8 h-[1px] w-full overflow-hidden bg-[#f3f1ec]/12">
              {bufferedPercent !== null && bufferedPercent > 0 ? (
                <div
                  className="h-full bg-[#f3f1ec]/85 transition-all duration-300 ease-out"
                  style={{ width: `${bufferedPercent}%` }}
                />
              ) : (
                <div className="animate-loader-sweep h-full w-2/5 bg-gradient-to-r from-transparent via-[#f3f1ec]/75 to-transparent" />
              )}
            </div>

            <div className="mt-4 flex w-full items-center justify-between font-mono-tech text-[11px] tracking-[0.22em] text-[#f3f1ec]/55 uppercase">
              <span>
                {isMetadataReady
                  ? 'DECODING FIRST FRAME'
                  : bufferedPercent !== null
                    ? 'BUFFERING STREAM'
                    : 'LOADING STREAM'}
              </span>
              <span data-testid="loading-percent">
                {bufferedPercent !== null ? `${bufferedPercent}%` : '···'}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
