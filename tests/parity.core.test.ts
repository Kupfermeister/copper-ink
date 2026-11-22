// Pure ink math and styles must match v0.6.0 exactly.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pointSegDistSq, segSegDistSq } from '../src/core/geometry.ts';
import { douglasPeucker, fitKnots } from '../src/core/ink/fit.ts';
import { beziersOf, flattenBeziers } from '../src/core/ink/spline.ts';
import { loadReference, rng } from './helpers/reference.ts';

type Fn = (...a: unknown[]) => unknown;
const ref = loadReference() as unknown as Record<string, Fn>;

function polyline(r: () => number, n: number): Float64Array {
  const xy = new Float64Array(n * 2);
  let x = 0, y = 0, a = r() * 6;
  for (let i = 0; i < n; i++) {
    a += (r() - 0.5) * (r() < 0.05 ? 3 : 0.4);
    x += Math.cos(a) * (1 + r() * 4); y += Math.sin(a) * (1 + r() * 4);
    xy[2 * i] = x; xy[2 * i + 1] = y;
  }
  return xy;
}

describe('core parity with v0.6.0', () => {
  it('geometry distances', () => {
    const r = rng(11);
    for (let i = 0; i < 2000; i++) {
      const v = Array.from({ length: 8 }, () => (r() - 0.5) * (r() < 0.1 ? 0 : 200));
      expect(pointSegDistSq(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!)).toBe(ref.pointSegDistSq!(...v.slice(0, 6)));
      expect(segSegDistSq(v[0]!, v[1]!, v[2]!, v[3]!, v[4]!, v[5]!, v[6]!, v[7]!)).toBe(ref.segSegDistSq!(...v));
    }
  });

  it('stroke fitting, simplification and curve flattening', () => {
    const r = rng(5);
    for (let i = 0; i < 200; i++) {
      const n = 2 + Math.floor(r() * 300);
      const xy = polyline(r, n);
      const tol = 0.05 + r() * 1.5;
      expect(douglasPeucker(xy, 0, n - 1, tol)).toEqual(ref.douglasPeucker!(xy, 0, n - 1, tol));
      const corners = [Math.floor(n / 3), Math.floor((2 * n) / 3)].filter((c) => c > 0 && c < n - 1);
      const step = 2 ** -(2 + Math.floor(r() * 4));
      const mine = fitKnots(xy, n, corners, tol, step);
      expect(mine).toEqual(ref.fitKnots!(xy, n, corners, tol, step));
      const k = Array.from(xy).map((v) => Math.round(v / step) * step);
      const cs = corners.slice();
      expect(flattenBeziers(k, beziersOf(k, cs), tol)).toEqual(ref.flattenBeziers!(k, (ref.toBeziers!(k, n, (j: unknown) => cs.includes(j as number))), tol));
    }
  });

  it('styles split per area keep every rule of the original styles.css, in order', () => {
    const css = fs.readdirSync('styles').filter((f) => f.endsWith('.css') && !f.startsWith('95-')).sort()
      .map((f) => fs.readFileSync(`styles/${f}`, 'utf8')).join('\n');
    const norm = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
    expect(norm(css)).toBe(norm(fs.readFileSync('reference/styles.css', 'utf8')));
  });
});
