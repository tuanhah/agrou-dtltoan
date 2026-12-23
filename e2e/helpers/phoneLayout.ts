import type { Page } from '@playwright/test';

/** On a phone held sideways the controls float over the map: none may cover a bench, another control, or the edge. */
export function phoneProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const scene = (window as any).__PLAYGROUND_SCENE__;
    const canvas = scene.game.canvas.getBoundingClientRect();
    const view = scene.cameras.main.worldView;
    const seats = scene.seatManager.getSeats().map((s: any) => ({
      name: s.seatId as string,
      x: canvas.left + ((s.x - view.x) / view.width) * canvas.width,
      y: canvas.top + ((s.y - 14 - view.y) / view.height) * canvas.height,
    }));
    for (const s of seats) if (s.x < 0 || s.y < 0 || s.x > innerWidth || s.y > innerHeight) out.push(`${s.name} is out of view`);
    const names = ['.gh-brand', '.gh-phase', '.gh-self', '.gh-voice', '.gh-header-right', '.gh-actions', '.tc-stick', '.tc > .tc-buttons'];
    // Real boxes only: a column's empty stretch covers nothing
    const parts = names.flatMap((name) => {
      const el = document.querySelector<HTMLElement>(`.gh ${name}`);
      const own = el ? (name === '.gh-actions' ? [...el.children] : [el]) : [];
      return own.map((e) => ({ name: name === '.gh-actions' ? `${name} ${e.className}` : name, r: e.getBoundingClientRect() })).filter((p) => p.r.width > 0 && p.r.height > 0);
    });
    parts.forEach((a, i) => {
      if (a.r.left < -1 || a.r.top < -1 || a.r.right > innerWidth + 1 || a.r.bottom > innerHeight + 1) out.push(`${a.name} leaves the window`);
      for (const s of seats) if (s.x > a.r.left && s.x < a.r.right && s.y > a.r.top && s.y < a.r.bottom) out.push(`${a.name} covers ${s.name}`);
      for (const b of parts.slice(i + 1)) {
        if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.push(`${a.name} overlaps ${b.name}`);
      }
    });
    return out;
  });
}
