import * as T from 'three';
import { DEPTH, FOOT, HEIGHT, LENGTH, ROW, WELL, WIDTH, slotX, slotY, type EnamelLayout } from './layout';

const ray = new T.Vector3();
const halfW = WIDTH / 2, halfH = HEIGHT / 2, column = slotX(1) - slotX(0);

function insideCorner(dx: number, dy: number, radius: number) {
  const x = Math.max(0, radius - dx), y = Math.max(0, radius - dy);
  return x * x + y * y <= radius * radius;
}

// The lobby eye sees the top and front of the case. Test those planes
// directly, avoiding triangle picks on the bevels during a long swipe.
export function caseSurface(camera: T.PerspectiveCamera, L: EnamelLayout, x: number, y: number):
    'brass' | 'wood' | 'felt' | 'latch' {
  const eye = camera.position;
  ray.set(2 * x / L.W - 1, 1 - 2 * y / L.H, 0).unproject(camera).sub(eye);
  const top = -eye.z / ray.z;
  const px = eye.x + top * ray.x, py = eye.y + top * ray.y;
  const dx = halfW - Math.abs(px), dy = halfH - Math.abs(py);
  if (insideCorner(dx, dy, 0.37)) {
    // Match both steps of the brass wrap in the maple shader.
    const end = Math.max(dx, dy), edge = Math.min(dx, dy);
    if ((end < 0.497 && edge < 0.173) || (end < 0.352 && edge < 0.212)) return 'brass';
    const col = Math.round(px / column) + 2, row = Math.round(py / ROW) + 1;
    if (col < 0 || col >= 5 || row < 0 || row >= 3) return 'wood';
    const slot = row * 5 + col;
    const u = WELL / 2 - Math.abs(px - slotX(slot));
    const v = LENGTH / 2 - Math.abs(py - slotY(slot));
    return insideCorner(u, v, 0.215) ? 'felt' : 'wood';
  }

  // Include the plate around the tiny button and a little finger clearance.
  const latch = (-halfH - 0.09 - eye.y) / ray.y;
  if (Math.abs(eye.x + latch * ray.x) < 0.41 && Math.abs(eye.z + latch * ray.z + 0.31) < 0.303)
    return 'latch';
  const front = (-halfH - eye.y) / ray.y;
  const z = eye.z + front * ray.z, side = halfW - Math.abs(eye.x + front * ray.x);
  if (z <= 0 && z >= -DEPTH && side >= 0) return side < 0.497 ? 'brass' : 'wood';

  // A ray grazing a rounded end can miss both planes yet hit the wrap.
  const base = (DEPTH + eye.z) / -ray.z;
  if (insideCorner(halfW - Math.abs(eye.x + base * ray.x), halfH - Math.abs(eye.y + base * ray.y), 0.37))
    return 'brass';
  const foot = (FOOT + eye.z) / -ray.z;
  if (Math.hypot(Math.abs(eye.x + foot * ray.x) - 2.31, eye.y + foot * ray.y + halfH - 0.211) < 0.22)
    return 'brass';
  return 'felt';
}
