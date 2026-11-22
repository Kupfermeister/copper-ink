/** Ring-buffer size for log entries. */
export const MAX_LOG_ENTRIES = 500;
/** Number of samples kept per metric. */
export const SAMPLE_WINDOW = 240;
/** Ring-buffer size for recorded input points. */
export const MAX_POINTS = 2e3;

export function formatArg(value: unknown): string {
  if (typeof value == "string") return value;
  if (value instanceof Error)
    return `${value.name}: ${value.message}${value.stack ? `\n${value.stack}` : ""}`;
  try {
    // JSON.stringify returns undefined for functions/undefined/symbols.
    return (JSON.stringify(value) as string | undefined) ?? String(value);
  } catch {
    return String(value);
  }
}

export interface MetricSummary {
  last: number;
  avg: number;
  min: number;
  max: number;
  p95: number;
  n: number;
}

/** Stats over a sample list; an empty list yields undefined/NaN fields, as in the original. */
export function summarize(samples: number[]): MetricSummary {
  const sorted = samples.slice().sort((a, b) => a - b);
  const total = samples.reduce((acc, v) => acc + v, 0);
  return {
    last: samples[samples.length - 1],
    avg: total / samples.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    n: samples.length,
  };
}
