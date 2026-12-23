import { test, expect, Page } from '@playwright/test';

const SHOTS = 'docs/skill-hud-v2/review';
const ROLES = [
  'villager', 'seer', 'guard', 'witch', 'hunter', 'cupid', 'little_girl',
  'elder', 'werewolf', 'white_wolf', 'lovers', 'tanner', 'pied_piper', 'village_chief',
] as const;
const VIEWPORTS = [
  { name: 'desktop-1920', width: 1920, height: 1080 },
  { name: 'laptop-1366', width: 1366, height: 768 },
  { name: 'phone-390', width: 390, height: 844 },
];

async function boot(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__ROLE_SKILL_MENU__ && (window as any).__PLAYGROUND_SCENE__);
  return errors;
}

const start = (page: Page, role: string) =>
  page.evaluate((r) => (window as any).__ROLE_SKILL_MENU__.startInteractiveDemoMatch(r), role);

/** Screen rect of a seated actor (feet → head) in page coordinates. */
const actorScreen = (page: Page, id: string) =>
  page.evaluate((pid) => {
    const s = (window as any).__PLAYGROUND_SCENE__;
    const a = s.findMatchActorById(pid);
    const cam = s.cameras.main;
    const r = s.game.canvas.getBoundingClientRect();
    const x = r.left + (a.x - cam.worldView.x) * cam.zoom;
    const y = r.top + (a.y - cam.worldView.y) * cam.zoom;
    return { x, y, top: y - 90 * cam.zoom };
  }, id);

for (const vp of VIEWPORTS) {
  test(`all 14 roles render the Skill HUD V2 · ${vp.name}`, async ({ page }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    const errors = await boot(page);
    const panel = page.locator('#rfx-skill-menu');
    const results: Record<string, unknown> = {};
    for (const role of ROLES) {
      await start(page, role);
      await expect(panel).toBeVisible();
      await page.waitForFunction(() => {
        const img = document.querySelector('#rfx-skill-menu .shv2-role-icon img') as HTMLImageElement | null;
        return Boolean(img && img.complete && img.naturalWidth > 0);
      });
      const info = await page.evaluate(() => {
        const el = document.getElementById('rfx-skill-menu')!;
        const r = el.getBoundingClientRect();
        const primary = el.querySelector('[data-shv2-primary]') as HTMLElement | null;
        return {
          name: el.querySelector('.shv2-role-name strong')?.textContent,
          status: el.dataset.status,
          tiles: [...el.querySelectorAll('[data-shv2-skill]')].map((t) => (t as HTMLElement).dataset.shv2Skill),
          icon: (el.querySelector('.shv2-role-icon img') as HTMLImageElement).complete &&
            (el.querySelector('.shv2-role-icon img') as HTMLImageElement).naturalWidth > 0,
          primaryH: primary ? primary.getBoundingClientRect().height : null,
          inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
          rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
          oldPanel: document.querySelectorAll('.rfx-skill-menu').length,
        };
      });
      expect(info.name, role).toBeTruthy();
      expect(info.icon, role).toBe(true);
      expect(info.inView, role).toBe(true);
      expect(info.oldPanel).toBe(0);
      if (info.primaryH !== null) expect(info.primaryH, role).toBeGreaterThanOrEqual(44);
      // Living players stay seated: the local avatar is on its stool.
      const seated = await page.evaluate(() => {
        const s = (window as any).__PLAYGROUND_SCENE__;
        const seat = s.seatManager.getSeat(s.player.seatId);
        return Math.hypot(s.player.x - seat.x, s.player.y - seat.y) < 1;
      });
      expect(seated, role).toBe(true);
      if (vp.width < 700) {
        // Bottom sheet never covers the campfire or any seated player.
        const ids: string[] = await page.evaluate(() =>
          (window as any).__WEREWOLF_ENGINE__.getClientView((window as any).__PLAYGROUND_SCENE__.player.playerId).players.map((p: any) => p.playerId),
        );
        for (const id of ids) {
          const a = await actorScreen(page, id);
          expect(a.y, `${role}/${id} covered`).toBeLessThan(info.rect.top);
        }
      }
      results[role] = { status: info.status, tiles: info.tiles };
      if (['witch', 'little_girl', 'villager', 'white_wolf', 'cupid'].includes(role)) {
        await page.screenshot({ path: `${SHOTS}/${vp.name}-${role}.png` });
      }
    }
    expect(results).toMatchObject({
      villager: { tiles: [] },
      seer: { status: 'ready', tiles: ['seer_inspect'] },
      guard: { status: 'ready', tiles: ['guard_cast'] },
      witch: { status: 'ready', tiles: ['witch_heal', 'witch_poison'] },
      hunter: { status: 'locked', tiles: ['hunter_release'] },
      cupid: { status: 'ready', tiles: ['cupid_link'] },
      little_girl: { status: 'ready', tiles: ['little_girl_peek'] },
      elder: { tiles: [] },
      werewolf: { status: 'ready', tiles: ['wolf_attack'] },
      white_wolf: { tiles: ['wolf_attack', 'white_wolf_kill'] },
      tanner: { tiles: [] },
      pied_piper: { status: 'ready', tiles: ['pied_piper_charm'] },
    });
    expect(errors).toEqual([]);
  });
}

test('witch: choose potion, pick target (pointing kept), confirm, stock 0/1', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors = await boot(page);
  await start(page, 'witch');
  const panel = page.locator('#rfx-skill-menu');
  await panel.locator('[data-shv2-skill="witch_poison"]').click();
  await expect(panel.locator('[data-shv2-primary]')).toHaveText('Xác nhận dùng độc');
  await expect(panel.locator('[data-shv2-primary]')).toBeDisabled();
  await panel.locator('[data-shv2-target-select]').selectOption('sim_wolf');
  await expect(panel.locator('.shv2-chip')).toContainText('Minh');
  await expect(panel.locator('.shv2-line-head')).toContainText('Mục tiêu 1/1');
  // Local pointing gesture toward the chosen target is preserved.
  expect(await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.pointTarget.getSelectedTargetId())).toBe('sim_wolf');
  // Change target, then clear, then pick again.
  await panel.locator('[data-shv2-target-select]').selectOption('sim_seer');
  await expect(panel.locator('.shv2-chip')).toContainText('An');
  await panel.locator('[data-shv2-clear]').click();
  await expect(panel.locator('.shv2-chip')).toHaveCount(0);
  await panel.locator('[data-shv2-target-select]').selectOption('sim_wolf');
  await page.screenshot({ path: `${SHOTS}/interaction-witch-target.png` });
  await panel.locator('[data-shv2-primary]').click();
  await expect(panel.locator('[data-shv2-skill="witch_poison"]')).toContainText('0/1');
  await expect(panel.locator('[data-shv2-skill="witch_poison"]')).toBeDisabled();
  await expect(panel.locator('.shv2-notice.ok')).toBeVisible();
  expect(await page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView((window as any).__PLAYGROUND_SCENE__.player.playerId).witchPoisonAvailable)).toBe(false);
  expect(errors).toEqual([]);
});

test('cupid: two distinct targets, map click selects without submitting', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page);
  await start(page, 'cupid');
  const panel = page.locator('#rfx-skill-menu');
  const a = await actorScreen(page, 'sim_guard');
  await page.mouse.click(a.x, a.y - 30);
  await expect(panel.locator('.shv2-line-head')).toContainText('Mục tiêu 1/2');
  await expect(panel.locator('[data-shv2-primary]')).toBeDisabled();
  // The map click did not submit anything.
  expect(await page.evaluate(() => (window as any).__WEREWOLF_ENGINE__.getClientView((window as any).__PLAYGROUND_SCENE__.player.playerId).cupidLinkedPairIds)).toBeNull();
  await panel.locator('[data-shv2-target-select]').selectOption('sim_hunter');
  await expect(panel.locator('.shv2-line-head')).toContainText('Mục tiêu 2/2');
  // Remove one chip individually, re-add, confirm.
  await panel.locator('[data-shv2-unpick="sim_hunter"]').click();
  await expect(panel.locator('.shv2-line-head')).toContainText('Mục tiêu 1/2');
  await panel.locator('[data-shv2-target-select]').selectOption('sim_hunter');
  await panel.locator('[data-shv2-primary]').click();
  await expect(panel.locator('[data-shv2-status]')).toHaveText('Hoàn tất');
});

test('little girl: hold to peek, release stops immediately, phase change locks', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page);
  await start(page, 'little_girl');
  const panel = page.locator('#rfx-skill-menu');
  const btn = panel.locator('[data-shv2-primary="hold"]');
  await expect(btn).toHaveText('Giữ để nhìn trộm');
  await btn.hover();
  await page.mouse.down();
  await expect(page.locator('#lg-peek-overlay')).not.toHaveClass(/hidden/);
  await expect(panel.locator('[data-shv2-status]')).toHaveText('Đang nhìn');
  await page.screenshot({ path: `${SHOTS}/interaction-little-girl-hold.png` });
  await page.mouse.up();
  await expect(page.locator('#lg-peek-overlay')).toHaveClass(/hidden/);
  await expect(panel.locator('.shv2-count')).toContainText(/\+1|1/);
  // Dawn: skill locked, journal separate, public toast separate.
  await page.evaluate(() => (window as any).__ROLE_SKILL_MENU__.resolveNightPhase());
  await expect(panel.locator('[data-shv2-primary]')).toHaveCount(0);
  await expect(panel.locator('.shv2-status')).toContainText('bình minh');
  await expect(page.locator('#shv2-public-toast')).toBeVisible();
  await expect(panel).not.toContainText('Đêm 1 kết thúc');
  await panel.locator('[data-shv2-journal]').click();
  await expect(panel.locator('.shv2-journal-content')).toContainText('Nhìn trộm');
  await expect(panel.locator('.shv2-journal-content')).not.toContainText('An toàn');
  await page.screenshot({ path: `${SHOTS}/interaction-dawn-locked.png` });
});

test('keyboard hold, collapse, and HUD clicks never reach the map', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await boot(page);
  await start(page, 'little_girl');
  const panel = page.locator('#rfx-skill-menu');
  await panel.locator('[data-shv2-primary="hold"]').focus();
  await page.keyboard.down('Space');
  await expect(page.locator('#lg-peek-overlay')).not.toHaveClass(/hidden/);
  await page.keyboard.up('Space');
  await expect(page.locator('#lg-peek-overlay')).toHaveClass(/hidden/);

  await start(page, 'seer');
  const before = await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.pointTarget.getSelectedTargetId());
  await panel.locator('.shv2-role').click();
  expect(await page.evaluate(() => (window as any).__PLAYGROUND_SCENE__.pointTarget.getSelectedTargetId())).toBe(before);
  await panel.locator('[data-shv2-collapse]').click();
  await expect(panel.locator('.shv2-body')).toBeHidden();
  await expect(panel.locator('.shv2-role-name strong')).toHaveText('Tiên Tri');
  await panel.locator('[data-shv2-collapse]').click();
  await expect(panel.locator('.shv2-body')).toBeVisible();
});
