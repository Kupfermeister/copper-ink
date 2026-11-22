import { INERTIA_DECAY, VELOCITY_WINDOW_MS } from '../core/constants.ts';

export interface Velocity {
  x: number;
  y: number;
}

export const VELOCITY_RING_SIZE = 16;

/** Ring buffer of timed samples; velocity is a least-squares slope over the recent window. */
export class VelocityTracker {
  t: Float64Array = new Float64Array(VELOCITY_RING_SIZE);
  x: Float64Array = new Float64Array(VELOCITY_RING_SIZE);
  y: Float64Array = new Float64Array(VELOCITY_RING_SIZE);
  n = 0;
  head = 0;

  reset(): void {
    this.n = 0;
  }

  add(time: number, x: number, y: number): void {
    this.t[this.head] = time;
    this.x[this.head] = x;
    this.y[this.head] = y;
    this.head = (this.head + 1) % VELOCITY_RING_SIZE;
    if (this.n < VELOCITY_RING_SIZE) this.n++;
  }

  velocity(now: number): Velocity {
    if (this.n < 2) return { x: 0, y: 0 };
    const last = (this.head - 1 + VELOCITY_RING_SIZE) % VELOCITY_RING_SIZE;
    const t0 = this.t[last];
    // Samples are stale: the pointer stopped before release.
    if (now - t0 > 50) return { x: 0, y: 0 };
    let count = 0;
    let sumT = 0;
    let sumX = 0;
    let sumY = 0;
    let sumTT = 0;
    let sumTX = 0;
    let sumTY = 0;
    for (let k = 0; k < this.n; k++) {
      const idx = (last - k + VELOCITY_RING_SIZE) % VELOCITY_RING_SIZE;
      const dt = this.t[idx] - t0;
      if (-dt > VELOCITY_WINDOW_MS) break;
      count++;
      sumT += dt;
      sumX += this.x[idx];
      sumY += this.y[idx];
      sumTT += dt * dt;
      sumTX += dt * this.x[idx];
      sumTY += dt * this.y[idx];
    }
    const denom = count * sumTT - sumT * sumT;
    return count < 2 || denom < 1e-6
      ? { x: 0, y: 0 }
      : { x: (count * sumTX - sumT * sumX) / denom, y: (count * sumTY - sumT * sumY) / denom };
  }
}

/** Exponential inertia decay over `dtMs` milliseconds. */
export const decayVelocity = (v: number, dtMs: number): number => v * Math.pow(INERTIA_DECAY, dtMs);
