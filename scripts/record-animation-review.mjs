import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
const browser = await chromium.launch({
  executablePath:
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const page = await browser.newPage({ viewport: { width: 1000, height: 760 } });
await page.goto('http://localhost:4173');
await page.waitForFunction(() => window.__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player);
await page.evaluate(() => {
  const game = window.__CHARACTER_GAME__,
    s = game.scene.getScene('CharacterPlayground');
  document.getElementById('ui-overlay').style.visibility = 'hidden';
  s.setPanelOpen(false);
  s.resetPlayer();
  s.vfx.setVFXEnabled(false);
  s.player.setLayerVisibility({ overheadUI: false });
  s.cameras.main.setZoom(2.6).centerOn(s.player.x, s.player.y - 90);
  const chunks = [];
  const recorder = new MediaRecorder(game.canvas.captureStream(30), {
    mimeType: 'video/webm;codecs=vp9',
    videoBitsPerSecond: 2_000_000,
  });
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  window.__REVIEW_RECORDING__ = { recorder, chunks };
  recorder.start();
});
await page.waitForTimeout(1000);
await page.keyboard.down('KeyD');
await page.waitForTimeout(1000);
await page.keyboard.up('KeyD');
await page.keyboard.down('ShiftLeft');
await page.keyboard.down('KeyA');
await page.waitForFunction(
  () => window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground').player.x < 657,
);
await page.keyboard.up('KeyA');
await page.keyboard.up('ShiftLeft');
await page.waitForTimeout(700);
await page.evaluate(() => {
  const s = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
  s.togglePlayerSit();
});
await page.waitForTimeout(2450);
for (const [animation, duration] of [
  ['talking', 1800],
  ['voting', 1500],
  ['suspect_point', 1500],
  ['night_sleep', 2200],
  ['waking_up', 2600],
  ['standing_up', 1300],
  ['raise_one_hand', 1800],
  ['werewolf_prowl', 1800],
  ['werewolf_howl', 2900],
]) {
  await page.evaluate((animation) => {
    const s = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    s.player.setDirection('south');
    s.player.playDirectAnimation(animation);
  }, animation);
  await page.waitForTimeout(duration);
}
const bytes = await page.evaluate(async () => {
  const { recorder, chunks } = window.__REVIEW_RECORDING__;
  await new Promise((resolve) => {
    recorder.onstop = resolve;
    recorder.stop();
  });
  return [...new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())];
});
await fs.mkdir('docs/animation-review', { recursive: true });
await fs.writeFile('docs/animation-review/body-motion.webm', Buffer.from(bytes));
console.log(`Saved actual game recording: ${bytes.length} bytes`);
await browser.close();
