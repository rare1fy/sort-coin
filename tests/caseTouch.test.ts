import { describe, expect, it } from 'vitest';
import { caseSurface } from '../src/present/enamel/caseTouch';
import { HEIGHT, WIDTH, layoutFor, slotX, slotY } from '../src/present/enamel/layout';
import { Finish, tray } from '../src/present/enamel/model';
import { Showcase } from '../src/present/enamel/showcase';

describe('Lobby case', () => {
  it('picks the angled front, corner plates, dividers and exposed lining in screen space', () => {
    const display = new Showcase();
    display.home();
    for (const [w, h] of [[320, 568], [390, 844], [768, 1024], [650, 370]]) {
      const L = layoutFor(w, h, { top: 0, bottom: 0, left: 0, right: 0 });
      display.frame(L);
      const surface = (x: number, y: number, z = 0) => {
        const p = display.screen(L, { x, y, z });
        return caseSurface(display.camera, L, p.x, p.y);
      };
      for (const s of [-1, 1]) {
        for (const end of [-1, 1]) {
          expect(surface(s * 2.59, end * (HEIGHT / 2 - 0.184), 0.042)).toBe('brass');
        }
        expect(surface(s * 2.47, -HEIGHT / 2, -0.42)).toBe('brass');
        expect(surface(s * 0.98, -HEIGHT / 2, -0.42)).toBe('wood');
        expect(surface(s * 0.3, -HEIGHT / 2 - 0.066, -0.19)).toBe('latch');
        expect(surface(s * (WIDTH / 2 - 0.08), 0)).toBe('wood');
        // On the far side, project the rim down to cloth height before testing outside it.
        const outside = WIDTH / 2 + (WIDTH / 2 - s * display.camera.position.x) / display.camera.position.z;
        expect(surface(s * (outside + 0.1), 0, -1)).toBe('felt');
      }
      expect(surface(0, -HEIGHT / 2 - 0.1375, -0.31)).toBe('latch');
      expect(surface(0, -HEIGHT / 2 - 0.0825, -0.31)).toBe('latch');
      expect(surface(0, -HEIGHT / 2 - 0.9, -1)).toBe('felt');
      for (let i = 0; i < 15; i++) {
        expect(surface(slotX(i), slotY(i) - 0.83)).toBe('felt');
        expect(surface(slotX(i) + 0.52, slotY(i))).toBe('wood');
      }
    }
  });

  it('slides the complete button towards its fixed plate without sinking through it', () => {
    const geo = tray();
    const p = geo.getAttribute('position'), info = geo.getAttribute('info');
    const strokes = new Set<number>();
    let plate = Infinity, button = Infinity;
    for (let i = 0; i < p.count; i++) {
      if (info.getX(i) !== Finish.Clasp) continue;
      const d = info.getY(i);
      if (d === 0) plate = Math.min(plate, p.getY(i));
      else {
        strokes.add(d);
        button = Math.min(button, p.getY(i));
      }
    }
    expect(strokes.size).toBe(1);
    const [travel] = strokes;
    expect(travel).toBeGreaterThan(0.05);
    expect(plate - (button + travel)).toBeGreaterThan(0.01);
    expect(plate - (button + travel)).toBeLessThan(0.02);
    geo.dispose();
  });
});
