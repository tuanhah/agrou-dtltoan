import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, Page, test } from '@playwright/test';
import { build } from 'vite';
// @ts-ignore plain JavaScript server module
import { DtlAuthStore } from '../server/dtlAuthCore.mjs';
// @ts-ignore plain JavaScript server module
import { createDtlStandaloneServer } from '../server/dtlServer.mjs';

/** The built pages on the real server, with accounts of their own in memory. */
const PASSWORD = 'matkhau-e2e';
let base = '';
let store: any;
let server: any;
let dir = '';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dtl-admin-e2e-'));
  await build({ logLevel: 'error', build: { outDir: path.join(dir, 'dist'), emptyOutDir: true } });
  store = new DtlAuthStore({ persistPath: null, adminIds: 'DTL-100001' });
  for (const [name, email] of [['Chủ Game', 'chu'], ['Linh Đan', 'linh'], ['<img src=x onerror=alert(1)>', 'xss']]) {
    store.register({ displayName: name.slice(0, 24), email: `${email}@example.com`, password: PASSWORD });
  }
  server = createDtlStandaloneServer({ distDir: path.join(dir, 'dist'), store, env: { DTL_VOICE_ENABLED: '0' } }).server;
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});
test.afterAll(async () => {
  server?.closeAllConnections();
  server?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const signIn = async (page: Page, email: string) => {
  await page.goto(`${base}/admin`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mật khẩu').fill(PASSWORD);
  await page.getByRole('button', { name: 'Đăng nhập' }).click();
};

test('an administrator posts a notice, credits money and locks a player; the player sees it', async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  const problems: string[] = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/40[139]/.test(m.text()) && problems.push(m.text()));

  await signIn(page, 'linh@example.com');
  await expect(page.getByRole('alert')).toContainText('không có quyền quản trị');
  await signIn(page, 'chu@example.com');
  await expect(page.getByRole('heading', { name: 'Tổng quan' })).toBeVisible();
  await expect(page.locator('.tile').first()).toContainText('3');
  await page.screenshot({ path: 'test-results/admin-overview.png' });

  await page.getByRole('link', { name: 'Thông báo' }).click();
  await page.getByRole('button', { name: 'Thông báo mới' }).click();
  await page.getByLabel('Tiêu đề').fill('Cập nhật voice chat');
  await page.getByLabel('Nội dung').fill('Giữ phím V để nói.\n<b>Dòng hai</b>');
  await page.getByLabel('Loại').selectOption('event');
  await page.screenshot({ path: 'test-results/admin-notice-form.png' });
  await page.getByRole('button', { name: 'Đăng', exact: true }).click();
  await expect(page.locator('.notice')).toContainText('Đang hiện');

  // The player's side
  const game = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
  await game.request.post(`${base}/api/auth/login`, { data: { email: 'linh@example.com', password: PASSWORD } });
  await game.goto(`${base}/lobby`);
  const board = game.locator('#dtl-notice-board');
  await expect(board).toContainText('Cập nhật voice chat');
  await expect(board).toContainText('<b>Dòng hai</b>');
  await game.screenshot({ path: 'test-results/notice-board.png' });
  await game.keyboard.press('Escape');
  await expect(board).toHaveCount(0);
  await game.screenshot({ path: 'test-results/notice-lobby.png' });
  await game.reload();
  await expect(game.locator('#dtl-lobby-notices')).toBeVisible();
  await game.waitForTimeout(800);
  await expect(board).toHaveCount(0);
  await expect(game.locator('.dtl-notice-count')).toBeHidden();
  await game.locator('#dtl-lobby-notices').click();
  await expect(board).toContainText('Cập nhật voice chat');
  await game.setViewportSize({ width: 844, height: 390 });
  await game.screenshot({ path: 'test-results/notice-phone.png' });

  await page.getByRole('link', { name: 'Người chơi' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('searchbox').fill('linh');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/admin-players.png' });
  await page.getByRole('button', { name: 'Linh Đan' }).click();
  await page.getByRole('button', { name: 'Ghi nhận nạp tiền' }).click();
  await page.getByLabel('Gói').selectOption('550:50000');
  await page.getByLabel('Mã giao dịch ngân hàng').fill('FT2212001');
  await page.getByRole('button', { name: 'Cộng xu' }).click();
  const card = page.locator('dialog.wide');
  await expect(card).toContainText('2.050 xu');
  await page.screenshot({ path: 'test-results/admin-player.png' });

  await card.getByRole('button', { name: 'Khoá tài khoản' }).click();
  await page.getByLabel('Lý do').fill('Phá trận');
  await page.getByRole('button', { name: 'Khoá', exact: true }).click();
  await expect(card).toContainText('Lý do: Phá trận');
  expect((await game.request.get(`${base}/api/auth/me`)).status()).toBe(401);
  await card.getByRole('button', { name: 'Mở khoá' }).click();
  await expect(card.getByRole('button', { name: 'Khoá tài khoản' })).toBeVisible();
  await card.getByRole('button', { name: 'Đóng' }).click();

  // Somebody in a room gets a line about maintenance, without the board covering the game
  await game.request.post(`${base}/api/auth/login`, { data: { email: 'linh@example.com', password: PASSWORD } });
  await game.addInitScript(() => {
    const real = window.setInterval;
    window.setInterval = ((fn: TimerHandler, ms?: number) => real(fn, ms === 60_000 ? 1000 : ms)) as typeof window.setInterval;
  });
  await game.setViewportSize({ width: 1366, height: 768 });
  await game.goto(`${base}/lobby`);
  await game.click('#dtl-btn-create-room');
  await game.getByRole('dialog').getByRole('button', { name: /tạo phòng/i }).click({ timeout: 8000 });
  await expect(game.locator('.gh')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('link', { name: 'Thông báo' }).click();
  await page.getByRole('button', { name: 'Thông báo mới' }).click();
  await page.getByLabel('Tiêu đề').fill('Tắt máy chủ lúc 23:00');
  await page.getByLabel('Nội dung').fill('Khoảng 10 phút.');
  await page.getByLabel('Loại').selectOption('maintenance');
  await page.getByRole('button', { name: 'Đăng', exact: true }).click();
  await expect(game.getByText('Bảo trì: Tắt máy chủ lúc 23:00')).toBeVisible();
  await expect(board).toHaveCount(0);
  await game.screenshot({ path: 'test-results/notice-room.png' });
  await page.getByRole('link', { name: 'Phòng chơi' }).click();
  await page.locator('tbody').getByRole('button', { name: 'Đóng' }).click();
  await page.getByRole('button', { name: 'Đóng phòng' }).click();
  await expect(page.getByText('Không có phòng nào.')).toBeVisible();
  await expect(game.locator('.dtl-lobby')).toBeVisible();

  await page.getByRole('link', { name: 'Nạp tiền' }).click();
  await expect(page.locator('tbody')).toContainText('FT2212001');
  await page.getByRole('link', { name: 'Nhật ký' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(7);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'test-results/admin-phone.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await expect(page.getByRole('heading', { name: 'Quản trị DTL' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('admin recovers a player, issues coin and item vouchers and restores a deleted account', async ({page, browser}) => {
  const errors: string[] = [];
  const game = await browser.newPage({viewport:{width:390,height:844}});
  for (const tab of [page,game]) tab.on('pageerror', e => errors.push(e.message));
  const {user} = store.register({displayName:'Mộc Lan', email:'lan@example.com', password:PASSWORD});
  await signIn(page,'chu@example.com');
  const button = (name: string) => page.getByRole('button',{name,exact:true});
  await page.getByRole('link',{name:'Người chơi'}).click();
  await button('Mộc Lan').click();
  await button('Cộng/trừ xu').click();
  await page.locator('[name=amount]').fill('25');
  await page.getByLabel('Lý do').fill('Quà tân thủ');
  await button('Áp dụng').click();
  await expect(page.locator('dialog.wide')).toContainText('1.525 xu');
  await button('Tạo mã khôi phục').click();
  await button('Tạo mã').click();
  const code = await page.locator('dialog .secret').innerText();
  await button('Đã ghi lại').click();
  await button('Đóng').click();

  await game.goto(base+'/login');
  await game.click('#dtl-forgot');
  await game.screenshot({path:'.cache/upgrade/recovery.png'});
  await game.fill('#dtl-email','lan@example.com');
  await game.fill('#dtl-recovery-code',code);
  await game.fill('#dtl-password','new-pass-123');
  await game.fill('#dtl-confirm-password','new-pass-123');
  await game.click('#dtl-auth-submit');
  await expect(game.locator('#dtl-auth-error')).toContainText('Đã đổi mật khẩu');
  await game.fill('#dtl-password','new-pass-123');
  await game.click('#dtl-auth-submit');
  await expect(game.locator('#dtl-hud-balance')).toHaveText('1.525');
  await game.keyboard.press('Escape');
  await game.waitForTimeout(700);
  await game.keyboard.press('Escape');
  const later = game.getByRole('button',{name:'Để sau'});
  if (await later.isVisible()) await later.click();
  expect(await game.locator('.dtl-lobby-hud').evaluate(el => el.clientHeight < 65 && el.scrollWidth <= el.clientWidth + 2)).toBe(true);
  await game.screenshot({path:'.cache/upgrade/lobby.png'});
  await game.setViewportSize({width:1366,height:768});
  await game.screenshot({path:'.cache/upgrade/lobby-desktop.png'});
  await game.setViewportSize({width:390,height:844});

  await page.getByRole('link',{name:'Voucher'}).click();
  for (const key of ['XU2026','QUA2026']) {
    await button('Tạo voucher').click();
    await page.locator('input[name=code]').fill(key);
    if (key === 'XU2026') await page.locator('input[name=coins]').fill('125');
    else await page.locator('select[name=reward]').selectOption('moon');
    await button('Phát hành').click();
    await expect(page.locator('tbody')).toContainText(key);
  }
  await page.screenshot({path:'.cache/upgrade/vouchers.png'});
  await game.click('#dtl-btn-voucher');
  for (const [width,height] of [[390,844],[768,1024],[1280,720],[1366,768],[1920,1080],[2560,1440]]) {
    await game.setViewportSize({width,height});
    const good = await game.locator('.dtl-voucher').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1;
    });
    expect(good, String(width)).toBe(true);
    if(width === 390 || width === 1366) await game.screenshot({path:'.cache/upgrade/redeem-'+width+'.png'});
  }
  const claim = async (key: string, expected:string) => {
    await game.fill('#dtl-voucher-code',key);
    await game.click('.dtl-voucher button[type=submit]');
    await expect(game.locator('.dtl-voucher [role=status]')).toContainText(expected);
  };
  await claim('xu2026','Đã nhận 125 xu');
  await expect(game.locator('#dtl-hud-balance')).toHaveText('1.650');
  await claim('XU2026','Bạn đã nhận');
  await game.goto(base+'/voucher');
  await claim('QUA2026','Huy hiệu Sói Bạc');
  await game.keyboard.press('Escape');
  await game.click('#dtl-btn-inventory');
  await expect(game.locator('#dtl-wood-modal-backdrop')).toContainText('Huy hiệu Sói Bạc');

  await page.getByRole('link',{name:'Người chơi'}).click();
  await button('Mộc Lan').click();
  await expect(page.locator('dialog.wide')).toContainText('Huy hiệu Sói Bạc');
  await page.screenshot({path:'.cache/upgrade/players.png'});
  await button('Xóa tài khoản').click();
  await page.locator('[name=confirmId]').fill(user.publicId);
  await page.getByLabel('Lý do').fill('Kiểm thử');
  await button('Xác nhận xóa').click();
  await expect(button('Khôi phục tài khoản')).toBeVisible();
  expect((await game.request.get(base+'/api/auth/me')).status()).toBe(401);
  await button('Đóng').click();
  await page.locator('[name=filter]').selectOption('deleted');
  await button('Mộc Lan').click();
  await button('Khôi phục tài khoản').click();
  await button('Khôi phục').click();
  await expect(button('Xóa tài khoản')).toBeVisible();
  await expect(page.locator('dialog.wide')).toContainText('1.650 xu');
  expect(errors).toEqual([]);
  await game.close();
});

test('admin theme fits narrow screens and desktop without hiding controls', async ({page}) => {
  const shot = async (name: string) => {
    await page.evaluate(() => Promise.all(Array.from(document.images, img => img.decode())));
    await page.screenshot({path: '.cache/admin-check/' + name + '.png', animations:'disabled'});
  };
  const viewports = [[1366,768],[390,844],[768,1024],[1280,720],[1920,1080],[2560,1440]];
  const layout = async () => {
    const clipped = await page.evaluate(async () => {
      await document.fonts.ready;
      const problems = Array.from(document.querySelectorAll<HTMLElement>('.frame, .bar, .login, nav, .tile, dialog, .field, .actions, .me, .scroll'))
        .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 2 && (innerWidth <= 700 || el.className !== 'scroll'))
        .map(el => el.className + ' ' + el.scrollWidth + '/' + el.clientWidth);
      if (document.documentElement.scrollWidth > innerWidth) problems.push('page');
      return problems;
    });
    expect(clipped, String(page.viewportSize()?.width)).toEqual([]);
  };
  await page.goto(base + '/admin');
  await page.locator('.login').waitFor();
  for (const [width,height] of viewports) {
    await page.setViewportSize({width,height});
    await layout();
    if (width === 1366 || width === 390) await shot('login-' + width);
  }
  await signIn(page,'chu@example.com');
  await expect(page.locator('.tile')).toHaveCount(6);
  for (const [width,height] of viewports) {
    await page.setViewportSize({width,height});
    await layout();
    if (width === 1366 || width === 390 || width === 768) await shot('overview-' + width);
  }
  for (const width of [1366,390]) {
    await page.setViewportSize({width, height:width===390 ? 844 : 768});
    await page.getByRole('link',{name:'Người chơi'}).click();
    await page.getByRole('button',{name:'Linh Đan'}).waitFor();
    await layout();
    await page.getByRole('searchbox').fill('linh');
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await shot('players-' + width);
    await page.getByRole('button',{name:'Linh Đan'}).click();
    await page.locator('dialog.wide').waitFor();
    await layout();
    await shot('player-' + width);
    await page.keyboard.press('Escape');
    await page.getByRole('link',{name:'Voucher'}).click();
    await expect(page.getByRole('button',{name:'Tạo voucher'})).toBeEnabled();
    await layout();
    await shot('vouchers-' + width);
    await page.getByRole('button',{name:'Tạo voucher'}).click();
    await layout();
    await shot('create-' + width);
    await page.keyboard.press('Escape');
    for (const name of ['Thông báo', 'Nạp tiền', 'Phòng chơi', 'Báo cáo', 'Nhật ký']) {
      await page.getByRole('link', {name, exact: true}).click();
      await expect(page.locator('main h1')).toHaveText(name);
      await page.locator('main .notice, main .empty, main tbody tr').first().waitFor();
      await layout();
    }
  }
});
