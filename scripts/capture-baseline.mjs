import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
await fs.mkdir('docs/animation-review/before', { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
await page.goto('http://localhost:4173');
await page.waitForFunction(() => window.__CHARACTER_GAME__?.scene.getScene('CharacterPlayground')?.player);
await page.evaluate(() => {
  const scene = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
  if (typeof scene.player.getRenderedBody === 'function') throw new Error('Baseline captures belong to the original renderer. Run this script only against the original checkout; the saved before images must stay unchanged.');
});
await page.evaluate(() => {
  const scene = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
  scene.scene.pause();
  scene.cameras.main.setZoom(2.6).centerOn(scene.player.x, scene.player.y - 85);
});
const actions = ['idle', 'walking', 'running', 'seated_idle', 'talking', 'raise_one_hand', 'point_at_player', 'sleeping', 'angry'];
for (const action of actions) {
  await page.evaluate(action => {
    const scene = window.__CHARACTER_GAME__.scene.getScene('CharacterPlayground');
    scene.vfx.setVFXEnabled(false);
    scene.player.stateMachine.reset();
    scene.player.animator.resetPose();
    scene.player.playDirectAnimation(action);
    for (let i = 0; i < 45; i++) scene.player.updateCharacter(1000 / 60, action === 'running' ? 1 : 0.6);
  }, action);
  await page.waitForTimeout(80);
  await page.screenshot({ path: `docs/animation-review/before/${action}.png` });
}
await browser.close();
