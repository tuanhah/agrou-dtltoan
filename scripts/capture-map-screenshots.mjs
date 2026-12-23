import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2] || 'before';
const baseUrl = process.argv[3] || 'http://localhost:4173';
const outDir = path.resolve('docs/map-review');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('[PAGEERROR]', e.message));

if (mode === 'before') {
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const toggle = document.querySelector('#btn-toggle-panel');
    const panel = document.querySelector('#control-panel');
    if (panel && !panel.classList.contains('collapsed') && toggle) toggle.click();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, 'before-map.png') });
  console.log('Captured docs/map-review/before-map.png');
} else if (mode === 'v2' || mode === 'layered') {
  await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__PLAYGROUND_SCENE__?.player);
  await page.evaluate(() => {
    document.querySelector('#ui-overlay').style.display = 'none';
    window.__PLAYGROUND_SCENE__.cameras.main.setZoom(1).centerOn(640,360);
  });

  const captureMap = async (mapId, filename, populate12 = false) => {
    await page.evaluate(
      ({ id, pop }) => {
        const sc = window.__PLAYGROUND_SCENE__;
        if (!sc) return;
        sc.setWorldMap(id, true);
        if (pop && sc.populateTwelveSeatedPreview) {
          sc.populateTwelveSeatedPreview(true);
        } else if (!pop && sc.populateTwelveSeatedPreview) {
          sc.populateTwelveSeatedPreview(false);
        }
      },
      { id: mapId, pop: populate12 }
    );
    await page.waitForTimeout(1250);
    await page.screenshot({ path: path.join(outDir, filename) });
    console.log(`Captured docs/map-review/${filename}`);
  };

  await captureMap('village_day', 'implemented-day.png', false);
  await captureMap('village_day', 'implemented-day-12p.png', true);
  await captureMap('village_night', 'implemented-night.png', true);
  await captureMap('village_dawn', 'implemented-dawn.png', true);
  await captureMap('judgment_plaza', 'implemented-judgment.png', true);
  await captureMap('lobby', 'implemented-lobby.png', true);

  // Also capture the dedicated /docs/map-review/ page
  await page.goto(`${baseUrl}/docs/map-review/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(outDir, 'review-page-top.png'), fullPage: false });
  await page.screenshot({ path: path.join(outDir, 'review-page-full.png'), fullPage: true });
  console.log('Captured review page screenshots');
}

await browser.close();
