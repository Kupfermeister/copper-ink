/** Time and frame scheduling, injectable so input code can be driven by a fake clock in tests. */
export interface Clock {
  now(): number;
  raf(cb: FrameRequestCallback): number;
  caf(id: number): void;
  setTimeout(cb: () => void, ms?: number): number;
  clearTimeout(id: number | undefined): void;
}

export function browserClock(): Clock {
  return {
    now: () => performance.now(),
    raf: (cb) => window.requestAnimationFrame(cb),
    caf: (id) => window.cancelAnimationFrame(id),
    setTimeout: (cb, ms) => window.setTimeout(cb, ms),
    clearTimeout: (id) => window.clearTimeout(id),
  };
}
