import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

test('rendered core frames at 60 Hz have contact, clearance, connected silhouettes and direction coverage', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(
    () => (window as any).__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player,
  );
  const proof = await page.evaluate(() => {
    const s = (window as any).__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.scene.pause();
    const actor = s.player,
      body = actor.getRenderedBody();
    const dirs = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'];
    const issues: string[] = [];
    let frames = 0;
    const counts: Record<string, number> = {};
    const dt = 1000 / 60;
    for (const dir of dirs)
      for (const [clip, n] of Object.entries({
        idle: 384,
        walking: 120,
        sitting_down: 65,
        standing_up: 74,
        raise_one_hand: 98,
      })) {
        actor.stateMachine.reset();
        actor.setDirection(dir);
        actor.animator.resetPose();
        body.reset(dir);
        if (clip === 'standing_up') actor.playDirectAnimation('seated_idle');
        for (let k = 0; k < 30; k++) actor.updateCharacter(dt);
        actor.playDirectAnimation(clip);
        let lifted = false,
          blink = false;
        for (let k = 0; k < n; k++) {
          actor.updateCharacter(dt);
          const d = body.drawing;
          const fail = (msg: string) => {
            if (issues.length < 12) issues.push([dir, clip, k, msg].join('/'));
          };
          if (d.direction !== dir) fail('view');
          for (const leg of [d.leftLeg, d.rightLeg]) {
            if (clip !== 'walking' && Math.abs(leg.end.y + 10) > 0.01) fail('ground');
            if (!leg.contact) lifted = true;
          }
          if (d.eyeOpen < 0.1) blink = true;
          if (clip === 'raise_one_hand' && k > 35 && k < 61) {
            if (d.rightArm.end.y > d.rightArm.root.y - 25) fail('height');
            if (d.rightArm.end.x - d.neck.x < 37) fail('cheek');
          }
          const ctx = body.surface.context;
          const pixels = ctx.getImageData(0, 0, 256, 256).data;
          const opaque = (x: number, y: number) => pixels[4 * ((y | 0) * 256 + (x | 0)) + 3] > 40;
          for (const l of [d.leftLeg, d.rightLeg, d.leftArm, d.rightArm]) {
            for (const [a, b] of [
              [l.root, l.joint],
              [l.joint, l.end],
            ]) {
              for (let i = 0; i <= 8; i++)
                if (!opaque(128 + d.mirror * (a.x + ((b.x - a.x) * i) / 8), 242 + a.y + ((b.y - a.y) * i) / 8))
                  fail('disconnected');
            }
          }
          for (let i = 0; i < 256; i++)
            if (opaque(i, 0) || opaque(i, 255) || opaque(0, i) || opaque(255, i)) {
              fail('trimmed');
              break;
            }
          frames++;
          counts[clip] = (counts[clip] || 0) + 1;
        }
        if (clip === 'idle' && !blink) issues.push('no blink');
        if (clip === 'walking' && !lifted) issues.push('no passing pose');
        if (clip === 'standing_up' && body.drawing.seat > 0.01) issues.push('not standing');
        if (clip === 'sitting_down' && body.drawing.seat < 0.99) issues.push('not seated');
      }
    return { frames, counts, dirs, issues, vfx: s.vfx.vfxEnabled };
  });
  expect(proof.issues).toEqual([]);
  expect(proof.vfx).toBe(false);
  await fs.writeFile('docs/animation-review/core-qa.json', JSON.stringify(proof, null, 2));
});
