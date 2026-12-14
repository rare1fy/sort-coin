import { LENGTH, WELL } from './layout';

// A pivot runs through the two brass pins in the ends of the lid. Opening
// the shutter inside its own well also leaves room for an adjoining shutter.
export const PIN_Z = 0.013;
export const PANEL_HALF = (WELL - 0.04) * 0.5;
export const PANEL_END = (LENGTH - 0.04) * 0.5;
export const PANEL_DEPTH = 0.125;

function ease(t: number) {
  const f = Math.min(1, Math.max(0, t));
  return f * f * (3 - 2 * f);
}

/** The same path runs in reverse for a completed calendar well. */
export function lidPose(index: number, u: number, shake = 0) {
  const side = index % 5 < 2 ? -1 : 1;
  const flip = ease(u / 0.64);
  // The catch gives slightly, then the pins travel down the recessed tracks.
  const angle = side * (1.975 * flip - 0.123 * ease((u - 0.64) / 0.17)) + shake * (1 - flip);
  const sink = ease((u - 0.64) / 0.36);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  // Rigid transform T(pin) R T(-pin), followed by the carriage descent.
  const x = -PIN_Z * sin;
  const z = PIN_Z * (1 - cos) - 1.36 * sink;
  return { x, z, angle, sin, cos, sink };
}
