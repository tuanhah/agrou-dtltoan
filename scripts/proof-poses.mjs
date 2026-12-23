import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', console.error);
await page.goto('http://localhost:4173/');
await page.waitForFunction(
  () => window.__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player,
  undefined,
  { timeout: 12000 },
);
await page.evaluate(() => {
  const s = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
  s.scene.pause();
  s.vfx.setVFXEnabled(false);
});
const actions = process.argv.slice(2);
const shots = actions.length
  ? actions
  : (await fs.readdir('docs/animation-review/proofs'))
      .filter((x) => x.endsWith('.png'))
      .map((x) => x.slice(0, -4).replace(/-(south|north|east|west)$/, ':$1'));
for (const action of shots) {
  const data = await page.evaluate((action) => {
    const s = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground'),
      p = s.player;
    const a = action.split(':')[0],
      dir = action.split(':')[1];
    const list = dir ? [dir] : ['south', 'east', 'north-east', 'south-east'];
    const canvas = document.createElement('canvas');
    const count = 8,
      w = 184,
      h = 238;
    canvas.width = w * count;
    canvas.height = h * list.length;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#c9bdad';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let j = 0; j < list.length; j++) {
      p.stateMachine.reset();
      p.animator.resetPose();
      p.setDirection(list[j]);
      const body = p.getRenderedBody();
      body.reset(list[j]);
      const play = (clip) => p.playDirectAnimation(clip);
      const advance = (n) => {
        for (let i = 0; i < n; i++) p.updateCharacter(1000 / 60);
      };
      if (a === 'standing_up' || a === 'night_sleep' || a === 'voting') play('seated_idle');
      if (a === 'waking_up') play('night_sleep');
      if (a === 'waking_up') advance(96);
      else advance(30);
      play(a);
      if (a === 'walking' || a === 'running') advance(28);
      const dur =
        { walking: 1 / 1.58, running: 1 / 2.22, idle: 3.2 }[a] ?? (p.stateMachine.durationMs ?? 2400) / 1000;
      let prev = 0;
      for (let i = 0; i < count; i++) {
        const f = Math.round(((i + 0.45) * dur * 60) / count);
        advance(f - prev);
        prev = f;
        ctx.save();
        ctx.translate(i * w + w / 2, j * h + 228);
        ctx.fillStyle = '#877765';
        ctx.fillRect(-86, 0, 172, 1);
        ctx.drawImage(body.surface.canvas, -128, -242, 256, 256);
        ctx.restore();
      }
    }
    return canvas.toDataURL().split(',')[1];
  }, action);
  await fs.mkdir('docs/animation-review/proofs', { recursive: true });
  await fs.writeFile(
    'docs/animation-review/proofs/' + action.replace(':', '-') + '.png',
    Buffer.from(data, 'base64'),
  );
}
await browser.close();
