// Debug panel self test (format round trip, stroke invariants, platform features) and the stats text.
import { computeStrokeBBox } from '../../core/ink/shape.ts';
import { inkWidth } from '../../core/paint.ts';
import type { Debug, InkDoc } from '../../core/types.ts';
import { decodeDoc } from '../../storage/decode.ts';
import { encodeDoc } from '../../storage/encode.ts';
import type { History } from '../../tools/tool.ts';

export function runSelfTest(debug: Debug, doc: InkDoc, history: History): void {
  const report = (name: string, ok: boolean, detail = ''): void => {
    // Called unbound, as in the bundle.
    const out = ok ? debug.log : debug.error;
    out(`SELF-TEST ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  };
  try {
    const a = encodeDoc(doc.data);
    const b = encodeDoc(decodeDoc(a));
    report('round-trip', a === b, `${(a.length / 1024).toFixed(1)} KB`);
  } catch (err) {
    report('round-trip', false, String(err));
  }
  let bad = 0;
  for (const page of doc.data.pages)
    for (const it of page.items) {
      if (it.kind !== 'stroke') continue;
      const knots = it.knots;
      const scale = 2 ** it.prec;
      const onGrid = knots.every((v) => Number.isFinite(v) && Number.isInteger(v * scale));
      const box = computeStrokeBBox(knots, it.corners, inkWidth(it.color, it.width));
      const boxOk =
        Math.abs(box.x - it.bbox.x) +
          Math.abs(box.y - it.bbox.y) +
          Math.abs(box.w - it.bbox.w) +
          Math.abs(box.h - it.bbox.h) <
        0.001;
      if (knots.length < 2 || knots.length % 2 !== 0 || !onGrid || !boxOk) bad++;
    }
  report('stroke invariants', bad === 0, `${bad} bad`);
  const proto = PointerEvent.prototype;
  report('getCoalescedEvents', 'getCoalescedEvents' in proto);
  report('ResizeObserver', typeof ResizeObserver < 'u');
  report('history', history.canUndo() || !history.canRedo());
}

/** The panel's stats block, one line per area. */
export function formatStats(debug: Debug, doc: InkDoc, vp: { zoom: number }): string {
  const avg = (name: string, digits = 1): string => {
    const s = debug.stat(name);
    return s ? s.avg.toFixed(digits) : '–';
  };
  const p95 = (name: string, digits = 1): string => {
    const s = debug.stat(name);
    return s ? s.p95.toFixed(digits) : '–';
  };
  const g = debug.gauges();
  const c = debug.counters();
  const ds = doc.stats();
  const raf = debug.stat('raf.interval');
  const save = debug.stat('save.bytes');
  return [
    `fps ${raf ? (1e3 / raf.avg).toFixed(0) : '–'}  (frame ${avg('raf.interval')} ms)`,
    `latency ${avg('input.latency')} avg / ${p95('input.latency')} p95 ms`,
    `pen ${avg('input.hz.pen', 0)} Hz \xB7 coalesced ${avg('input.coalesced')}`,
    `dirty ${avg('render.dirty', 2)} ms \xB7 full ${avg('render.full')} ms (${g['render.strokes'] ?? '–'} drawn)`,
    `last stroke ${g['stroke.fit'] ?? '–'}`,
    `fit ${avg('stroke.fitMs', 1)} ms \xB7 ${avg('stroke.bytes', 0)} B/stroke avg`,
    `doc ${ds.pages} pages \xB7 ${ds.items} items \xB7 ${ds.points} knots`,
    `zoom ${vp.zoom.toFixed(2)} \xB7 tool ${g.tool ?? '–'}`,
    `pointer ${g['pointer.kind'] ?? '–'} p=${g['pointer.pressure'] ?? '–'} tilt ${g['pointer.tilt'] ?? '–'}`,
    `touch ${g['touch.size'] ?? '–'} \xB7 palms ${c['touch.rejected'] ?? 0} \xB7 rollback ${c['touch.rollback'] ?? 0} \xB7 ${g['gesture.state'] ?? 'idle'} \xB7 taps2 ${c['tap.2'] ?? 0} taps3 ${c['tap.3'] ?? 0}`,
    `save ${avg('save.ms')} ms \xB7 ${save ? (save.last / 1024).toFixed(1) : '–'} KB \xB7 load ${avg('load.ms')} ms`,
  ].join('\n');
}
