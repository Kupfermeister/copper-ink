import { formatArg, MAX_LOG_ENTRIES, SAMPLE_WINDOW, MAX_POINTS, summarize } from '../../core/debug.ts';
import type { MetricSummary } from '../../core/debug.ts';
import { Emitter } from '../../core/emitter.ts';
import type { Debug, DebugPoint, GaugeValue, LogEntry } from '../../core/types.ts';

export type EnvironmentInfo = Record<string, string>;
export type ExtraEnvironment = () => Record<string, string | number | boolean> | undefined;

/** Browser/input capabilities, for the debug report. */
export function environmentInfo(): EnvironmentInfo {
  const proto = typeof PointerEvent < "u" ? PointerEvent.prototype : null;
  let desynchronized: string;
  try {
    const ctx = document.createElement("canvas").getContext("2d", { desynchronized: true });
    desynchronized = String(ctx?.getContextAttributes?.().desynchronized === true);
  } catch {
    desynchronized = "error";
  }
  return {
    userAgent: navigator.userAgent,
    dpr: String(window.devicePixelRatio),
    screen: `${screen.width}\xD7${screen.height}`,
    viewport: `${window.innerWidth}\xD7${window.innerHeight}`,
    PointerEvent: String(!!proto),
    getCoalescedEvents: String(!!proto && "getCoalescedEvents" in proto),
    getPredictedEvents: String(!!proto && "getPredictedEvents" in proto),
    desynchronizedCanvas: desynchronized,
    OffscreenCanvas: String(typeof OffscreenCanvas < "u"),
  };
}

export function createDebug(initiallyEnabled: boolean, extraEnv?: ExtraEnvironment): Debug {
  let enabled = initiallyEnabled;
  const log: LogEntry[] = [];
  const samples = new Map<string, number[]>();
  const counters: Record<string, number> = {};
  const gauges: Record<string, GaugeValue> = {};
  let points: DebugPoint[] = [];
  const updates = new Emitter<void>();
  let updateTimer = 0;

  /** Coalesces change notifications to one per 250 ms. */
  function scheduleUpdate(): void {
    if (updateTimer) return;
    updateTimer = window.setTimeout(() => {
      updateTimer = 0;
      updates.emit();
    }, 250);
  }

  function push(level: LogEntry['level'], args: unknown[]): void {
    log.push({ t: Date.now(), level, msg: args.map(formatArg).join(" ") });
    if (log.length > MAX_LOG_ENTRIES) log.splice(0, log.length - MAX_LOG_ENTRIES);
    if (level === "error") console.error("[pencil-notes]", ...args);
    scheduleUpdate();
  }

  const debug: Debug = {
    get enabled() {
      return enabled;
    },
    setEnabled(on) {
      enabled = on;
      scheduleUpdate();
    },
    log: (...a) => push("log", a),
    warn: (...a) => push("warn", a),
    error: (...a) => push("error", a),
    sample(name, v) {
      if (!enabled || !Number.isFinite(v)) return;
      let list = samples.get(name);
      if (!list) samples.set(name, (list = []));
      list.push(v);
      if (list.length > SAMPLE_WINDOW) list.shift();
      scheduleUpdate();
    },
    count(name, n = 1) {
      if (!enabled) return;
      counters[name] = (counters[name] ?? 0) + n;
      scheduleUpdate();
    },
    gauge(name, v) {
      if (!enabled) return;
      gauges[name] = v;
      scheduleUpdate();
    },
    point(world, kind, r = 0) {
      if (!enabled) return;
      points.push({ x: world.x, y: world.y, kind, r, t: performance.now() });
      // Trim in batches rather than on every push.
      if (points.length > MAX_POINTS + 400) points = points.slice(-MAX_POINTS);
    },
    points: () => points,
    stat(name) {
      const list = samples.get(name);
      return list && list.length > 0 ? summarize(list) : undefined;
    },
    metrics() {
      const out: Record<string, MetricSummary> = {};
      for (const [name, list] of samples) if (list.length > 0) out[name] = summarize(list);
      return out;
    },
    counters: () => ({ ...counters }),
    gauges: () => ({ ...gauges }),
    entries: () => log,
    report() {
      const lines = [`Copper Ink debug report — ${new Date().toISOString()}`, "", "## Environment"];
      const env = { ...environmentInfo(), ...(extraEnv?.() ?? {}) };
      for (const [k, v] of Object.entries(env)) lines.push(`${k}: ${v}`);
      lines.push("", "## Metrics (last / avg / p95 / min / max / n)");
      for (const [name, s] of Object.entries(debug.metrics())) {
        const f = (v: number): string => v.toFixed(2);
        lines.push(`${name}: ${f(s.last)} / ${f(s.avg)} / ${f(s.p95)} / ${f(s.min)} / ${f(s.max)} / ${s.n}`);
      }
      lines.push("", "## Counters");
      for (const [k, v] of Object.entries(counters)) lines.push(`${k}: ${v}`);
      lines.push("", "## Gauges");
      for (const [k, v] of Object.entries(gauges)) lines.push(`${k}: ${v}`);
      lines.push("", "## Log");
      for (const e of log.slice(-300))
        lines.push(`${new Date(e.t).toISOString().slice(11, 23)} ${e.level.toUpperCase()} ${e.msg}`);
      return lines.join("\n");
    },
    clear() {
      log.length = 0;
      samples.clear();
      for (const k of Object.keys(counters)) delete counters[k];
      for (const k of Object.keys(gauges)) delete gauges[k];
      points = [];
      scheduleUpdate();
    },
    onUpdate: (fn) => updates.on(fn),
  };
  return debug;
}
