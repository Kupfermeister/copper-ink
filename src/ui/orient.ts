import type { Orientation } from '../settings/types.ts';

/** Editor orientation: 'right' / 'left' turn the whole editor a quarter turn clockwise / counter-clockwise. */
export type Orient = Orientation | 'right';

export interface LocalRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ClientBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/** A screen rect (client coords) in the local space of the turned element whose bounding rect is `root`. */
export function toLocalRect(b: ClientBox, root: ClientBox, o: Orient): LocalRect {
  return o === 'right'
    ? { x: b.top - root.top, y: root.right - b.right, w: b.height, h: b.width }
    : o === 'left'
      ? { x: root.bottom - b.bottom, y: b.left - root.left, w: b.height, h: b.width }
      : { x: b.left - root.left, y: b.top - root.top, w: b.width, h: b.height };
}
