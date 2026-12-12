import { describe, expect, it, vi } from 'vitest';
import { Feedback, type FeedbackKind } from '../src/present/feedback';
import { Sparks } from '../src/present/enamel/sparks';

function frame(fx: Feedback, sparks: Sparks) {
  sparks.begin(390, 844);
  fx.draw(sparks);
  return sparks.mesh.geometry.instanceCount;
}

describe('Screen-space feedback', () => {
  it('suppresses drag jitter, follows changes of direction and breaks the trail across jumps', () => {
    const fx = new Feedback(), sparks = new Sparks();
    const line = vi.spyOn(sparks, 'streak');
    fx.trail(70, 150, 60);
    for (let i = 0; i < 40; i++) fx.trail(70 + i % 3, 151, 60);
    expect(frame(fx, sparks)).toBe(1);
    fx.trail(86, 150, 60);
    fx.trail(86, 137, 60);
    fx.trail(290, 30, 60);
    frame(fx, sparks);
    expect(line.mock.calls.map(args => args[4])).toEqual([0, -Math.PI / 2]);
    fx.update(0.15);
    expect(fx.active).toBe(false);
  });

  it('fans the landing impulse out and up from the contact point', () => {
    const fx = new Feedback(), sparks = new Sparks();
    const line = vi.spyOn(sparks, 'streak');
    fx.emit('land', 75, 125, 24);
    frame(fx, sparks);
    fx.update(0.065);
    expect(frame(fx, sparks)).toBeLessThanOrEqual(4);
    const [start, , left, right] = line.mock.calls;
    expect(start[0]).toBe(75);
    expect(start[1]).toBeGreaterThan(125);
    expect(left[0]).toBeLessThan(75);
    expect(right[0]).toBeGreaterThan(75);
    expect(left[1]).toBeLessThan(start[1]);
    expect(right[1]).toBeCloseTo(left[1]);
  });

  it('reserves the second impact and tumbling flakes for a promotion within the same batch budget', () => {
    for (const promoted of [false, true]) {
      const fx = new Feedback(), sparks = new Sparks();
      const rings = vi.spyOn(sparks, 'ring'), flakes = vi.spyOn(sparks, 'confetti');
      fx.merge(160, 240, 36, promoted, { x: 157, y: 208 });
      fx.update(0.12);
      expect(frame(fx, sparks)).toBeLessThanOrEqual(18);
      expect(rings).toHaveBeenCalledTimes(promoted ? 2 : 1);
      expect(flakes).toHaveBeenCalledTimes(promoted ? 4 : 0);
      fx.update(0.26);
      expect(frame(fx, sparks)).toBeGreaterThan(0);
      expect(rings).toHaveBeenCalledTimes(promoted ? 2 : 1);
      fx.update(0.22);
      expect(fx.active).toBe(false);
    }
  });

  it('moves the last two reflections to the newly seated face and clears its offset on reuse', () => {
    const fx = new Feedback(), sparks = new Sparks();
    const stars = vi.spyOn(sparks, 'put');
    for (const dest of [{ x: 157, y: 208 }, undefined]) {
      fx.merge(160, 240, 36, false, dest);
      fx.update(0.34);
      frame(fx, sparks);
      expect(stars).toHaveBeenCalledTimes(2);
      for (const [x, y] of stars.mock.calls) {
        expect(Math.hypot(x - (dest?.x ?? 160), y - (dest?.y ?? 240))).toBeLessThan(43);
      }
      stars.mockClear();
      fx.update(0.6);
    }
  });

  it('schedules in seconds, skips expired cues and clears delayed events', () => {
    const fx = new Feedback(),
      sparks = new Sparks();
    fx.emit('merge', 100, 200, 26, 0.5);
    fx.emit('pick', 100, 200, 26, 1.5);
    fx.update(0.3);
    expect(frame(fx, sparks)).toBe(0);
    fx.update(0.22);
    expect(frame(fx, sparks)).toBeGreaterThan(0);
    fx.update(0.67);
    expect(frame(fx, sparks)).toBe(0);
    expect(fx.active).toBe(true);
    fx.clear();
    fx.update(0.35);
    expect(frame(fx, sparks)).toBe(0);
    expect(fx.active).toBe(false);
  });

  it('reserves room for the board and keeps a win burst through saturated trails', () => {
    const fx = new Feedback(),
      sparks = new Sparks();
    for (let i = 0; i < 100; i++) fx.trail(i, 30, 56);
    fx.emit('win', 195, 320, 26);
    fx.update(0.25);
    // Compare the same timestamp. The card masks pieces along their paths,
    // so the number of visible quads can change during one celebration.
    const control = new Feedback();
    for (let i = 0; i < 100; i++) control.trail(i, 30, 56);
    control.emit('win', 195, 320, 26);
    control.update(0.25);
    const winCount = frame(fx, sparks);
    expect(winCount).toBeGreaterThan(0);
    for (let i = 0; i < 100; i++) fx.trail(i, 30, 56);
    expect(frame(fx, sparks)).toBeLessThanOrEqual(96);
    fx.update(0.18);
    control.update(0.18);
    const expected = frame(control, sparks);
    expect(expected).toBeGreaterThan(0);
    expect(frame(fx, sparks)).toBe(expected);
    fx.update(2);
    expect(frame(fx, sparks)).toBe(0);
    expect(sparks.mesh.visible).toBe(false);
    expect(fx.active).toBe(false);
  });

  it('emits finite quads for every cue and settles without a persistent animation', () => {
    const kinds: FeedbackKind[] = [
      'start',
      'press',
      'pick',
      'snap',
      'miss',
      'land',
      'deal',
      'merge',
      'open',
      'hammer',
      'shuffle',
      'reverse',
      'undo',
      'rent',
      'free',
      'goal',
      'reward',
      'win',
      'fail',
      'warn',
    ];
    const fx = new Feedback(),
      sparks = new Sparks();
    for (const kind of kinds) {
      fx.emit(kind, 92, 104, 26);
      let total = 0;
      for (let i = 0; i < 46 && fx.active; i++) {
        fx.update(1 / 30);
        const count = frame(fx, sparks);
        total += count;
        for (const attr of ['pose', 'shape', 'tint']) {
          const values = sparks.mesh.geometry.getAttribute(attr).array;
          expect(values.slice(0, count * 4).every(Number.isFinite)).toBe(true);
        }
      }
      expect(total, kind).toBeGreaterThan(0);
      expect(fx.active, kind).toBe(false);
    }
  });
});
