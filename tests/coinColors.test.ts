import { Color } from 'three';
import { expect, it } from 'vitest';
import { colors, colorOf } from '../src/present/enamel/coins';

// Measure before scene lighting. Use OKLab so a large numerical RGB
// change within the same hue doesn't mask a hard-to-read pair.
function pigment(tier: number) {
  const { r, g, b } = new Color(colorOf(tier));
  const l = Math.cbrt(0.41222147 * r + 0.53633254 * g + 0.05144599 * b);
  const m = Math.cbrt(0.21190350 * r + 0.68069955 * g + 0.10739696 * b);
  const s = Math.cbrt(0.08830246 * r + 0.28171884 * g + 0.62997870 * b);
  return [
    0.21045426 * l + 0.79361779 * m - 0.00407205 * s,
    1.9779985 * l - 2.42859221 * m + 0.45059371 * s,
    0.02590404 * l + 0.78277177 * m - 0.80867577 * s,
  ];
}

it('keeps all pairs in a 14-tier window distinct, including across a palette wrap', () => {
  expect(colors).toHaveLength(14);
  for (let a = 7; a < 21; a++) {
    const first = pigment(a);
    for (let b = a + 1; b < 21; b++) {
      const second = pigment(b);
      const distance = Math.hypot(...first.map((v, i) => v - second[i]));
      expect(distance, 'tiers ' + a + ' / ' + b).toBeGreaterThan(0.135);
    }
  }
});

it.each([[7, 13], [9, 11], [2, 10], [8, 13], [13, 14]])(
  'retains a lightness difference on stacked %i and %i coins even without hue',
  (a, b) => expect(Math.abs(pigment(a)[0] - pigment(b)[0])).toBeGreaterThan(0.1),
);
