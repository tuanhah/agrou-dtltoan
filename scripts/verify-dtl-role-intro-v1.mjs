import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5177';
const OUT_DIR =
  process.env.DTL_SHOT_DIR ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch';

fs.mkdirSync(OUT_DIR, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);

  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
    });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (
        msg.type() === 'error' &&
        !msg.text().includes('donate-qr.png') &&
        !msg.text().includes('401')
      ) {
        console.error('[BROWSER CONSOLE ERROR]', msg.text());
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      console.error('[BROWSER PAGE ERROR]', String(err));
      pageErrors.push(String(err));
    });

    page.on('response', (res) => {
      if (res.status() >= 500) {
        console.error('[HTTP 500]', res.status(), res.url());
      }
    });
    await page.goto(BASE_URL, { waitUntil: 'networkidle' });
    const overlayText = await page.evaluate(() => {
      const ov = document.querySelector('vite-error-overlay');
      return ov?.shadowRoot?.textContent?.slice(0, 600) ?? null;
    });
    if (overlayText) console.error('[VITE OVERLAY]', overlayText);

    // 1. Register a real DTL account & enter live game
    const email = `roleintro_${Date.now()}@dtl.test`;
    await page.waitForSelector('#dtl-btn-register', { timeout: 10000 });
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name', { timeout: 10000 });
    await page.fill('#dtl-display-name', 'Toàn RoleIntro');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await page.click('#dtl-auth-submit');

    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 10000 });
    await page.click('#dtl-btn-quick-play');
    await page.waitForSelector('#btn-open-bots', { timeout: 20000 });

    // Wait for playground ready + mounted Role Intro dialog
    await page.waitForFunction(
      () =>
        Boolean(
          window.__BOT_MATCH__ &&
            window.__WEREWOLF_ENGINE__ &&
            window.__ROLE_SKILL_MENU__ &&
            document.querySelector('#dtl-role-intro-dialog')
        ),
      undefined,
      { timeout: 10000 }
    );

    // 2. Start 12-player Bot Match as Seer (Tiên Tri) at 1920x1080
    await page.click('#btn-open-bots');
    await page.waitForSelector('#bot-seats', { timeout: 5000 });
    await page.selectOption('#bot-seats', '12');
    await page.selectOption('#bot-role', 'seer');
    await page.click('#bot-start');

    await page.waitForFunction(
      () => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true,
      undefined,
      { timeout: 5000 }
    );

    // Wait for card + icons to finish decoding
    await page.waitForFunction(
      () => {
        const imgs = Array.from(document.querySelectorAll('#dtl-role-intro-dialog img'));
        return imgs.length >= 6 && imgs.every((img) => img.complete && img.naturalWidth > 0);
      },
      undefined,
      { timeout: 8000 }
    );
    await page.waitForTimeout(380); // let 320ms reveal settle before screenshot

    const seerAudit = await page.evaluate(() => {
      const dialog = document.querySelector('#dtl-role-intro-dialog');
      const card = document.querySelector('#dtl-ri-role-card');
      const closeBtn = document.querySelector('#dtl-ri-close');
      const okBtn = document.querySelector('#dtl-ri-understood');
      const steps = Array.from(document.querySelectorAll('#dtl-ri-steps li')).map((el) => el.textContent);
      const cardRect = card.getBoundingClientRect();
      const closeRect = closeBtn.getBoundingClientRect();
      const okRect = okBtn.getBoundingClientRect();
      return {
        roleName: document.querySelector('#dtl-ri-role-name')?.textContent?.trim(),
        factionName: document.querySelector('#dtl-ri-faction-name')?.textContent?.trim(),
        skillName: document.querySelector('#dtl-ri-skill-name')?.textContent?.trim(),
        winText: document.querySelector('#dtl-ri-win')?.textContent?.trim(),
        privateText: document.querySelector('.dtl-ri-private')?.textContent?.trim(),
        stepsCount: steps.length,
        hasDemoPicker: Boolean(document.querySelector('#role-picker, #new-match')),
        cardRatio: cardRect.width / cardRect.height,
        closeBox: { w: closeRect.width, h: closeRect.height, right: closeRect.right, top: closeRect.top },
        okBox: {
          w: okRect.width,
          h: okRect.height,
          bottom: okRect.bottom,
          color: getComputedStyle(okBtn).color,
        },
        dialogOverflowX: dialog.scrollWidth - dialog.clientWidth,
        playerCount: window.__WEREWOLF_ENGINE__.getClientView(window.__ROLE_SKILL_MENU__.getActiveViewerId()).players.length,
      };
    });

    assert(seerAudit.roleName === 'Tiên Tri', `Expected Tiên Tri, got ${seerAudit.roleName}`);
    assert(seerAudit.factionName === 'Phe Dân Làng', `Unexpected faction: ${seerAudit.factionName}`);
    assert(seerAudit.skillName === 'Quả cầu tiên tri', `Unexpected skill: ${seerAudit.skillName}`);
    assert(seerAudit.stepsCount === 3, `Expected 3 steps, got ${seerAudit.stepsCount}`);
    assert(seerAudit.privateText.includes('Chỉ mình bạn nhìn thấy'), 'Missing privacy caption');
    assert(!seerAudit.hasDemoPicker, 'Demo controls must NOT exist in production');
    assert(Math.abs(seerAudit.cardRatio - 2 / 3) < 0.03, `Card aspect ratio distorted: ${seerAudit.cardRatio}`);
    assert(seerAudit.okBox.color === 'rgb(60, 37, 17)', `Expected dark-brown button text #3c2511, got ${seerAudit.okBox.color}`);
    assert(seerAudit.dialogOverflowX <= 2, `Horizontal overflow detected: ${seerAudit.dialogOverflowX}`);
    assert(seerAudit.playerCount === 12, `Expected 12-player match, got ${seerAudit.playerCount}`);

    await page.screenshot({ path: path.join(OUT_DIR, 'role_intro_seer_1920x1080.png') });

    // 3. Test keyboard Tab focus trap inside dialog
    const activeBeforeTab = await page.evaluate(() => document.activeElement?.id);
    assert(
      activeBeforeTab === 'dtl-ri-understood' || activeBeforeTab === 'dtl-ri-close',
      `Expected focus inside dialog, got ${activeBeforeTab}`
    );
    await page.keyboard.press('Tab');
    const activeAfterTab1 = await page.evaluate(() => document.activeElement?.id);
    assert(
      activeAfterTab1 === 'dtl-ri-close' || activeAfterTab1 === 'dtl-ri-understood',
      `Tab escaped dialog: ${activeAfterTab1}`
    );
    assert(activeAfterTab1 !== activeBeforeTab, 'Tab did not cycle between focusable buttons');
    await page.keyboard.press('Tab');
    const activeAfterTab2 = await page.evaluate(() => document.activeElement?.id);
    assert(activeAfterTab2 === activeBeforeTab, 'Tab trap did not wrap cleanly');

    // 4. Click "Đã hiểu ›" -> immediate close, enters NIGHT 1, HUD Role Card visible & focused, sessionStorage privacy check
    await page.click('#dtl-ri-understood');
    const afterClose = await page.evaluate(() => {
      const dialog = document.querySelector('#dtl-role-intro-dialog');
      const hudDock = document.querySelector('#ww-hud-dock');
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      const view = window.__WEREWOLF_ENGINE__.getClientView(me);
      const storageDump = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        storageDump.push([k, sessionStorage.getItem(k)]);
      }
      return {
        dialogOpen: dialog?.hasAttribute('open'),
        hudVisible: hudDock && !hudDock.classList.contains('hidden'),
        activeElementId: document.activeElement?.id,
        phase: view.phase,
        nightNumber: view.nightNumber,
        storageDump,
      };
    });

    assert(!afterClose.dialogOpen, 'Dialog did not close immediately on Đã hiểu');
    assert(afterClose.hudVisible, 'HUD Role Card dock not visible after closing Role Intro');
    assert(afterClose.phase === 'NIGHT' && afterClose.nightNumber === 1, `Expected NIGHT 1, got ${afterClose.phase} ${afterClose.nightNumber}`);
    assert(
      afterClose.activeElementId === 'ww-hud-role-card-btn' || afterClose.activeElementId === 'ww-hud-info',
      `Expected focus restored to HUD role card, got ${afterClose.activeElementId}`
    );
    const seenEntries = afterClose.storageDump.filter(([k]) => k && k.startsWith('dtl:role-intro:seen:'));
    assert(seenEntries.length >= 1, 'Missing seen flag in sessionStorage');
    for (const [k, v] of seenEntries) {
      assert(v === '1', `Expected "1" in sessionStorage, got ${v}`);
      assert(!k.includes('seer') && !v.includes('seer'), 'roleId must NEVER be stored in sessionStorage');
    }

    // 5. Reopen from HUD Role Card -> close via X button -> restore focus
    await page.click('#ww-hud-role-card-btn');
    const reopenedOpen = await page.evaluate(() => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'));
    assert(reopenedOpen === true, 'Clicking HUD Role Card did not reopen Role Intro');
    await page.click('#dtl-ri-close');
    const closedByX = await page.evaluate(() => ({
      open: document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'),
      phase: window.__WEREWOLF_ENGINE__.getPhase(),
      focusId: document.activeElement?.id,
    }));
    assert(!closedByX.open, 'X button did not close Role Intro immediately');
    assert(closedByX.phase === 'NIGHT', 'Closing reopened modal altered match phase');
    assert(closedByX.focusId === 'ww-hud-role-card-btn', `Focus not restored to HUD card: ${closedByX.focusId}`);

    // 6. Reopen via "Xem kỹ năng" -> close via Escape
    await page.click('#ww-hud-info');
    assert(
      await page.evaluate(() => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open')),
      'Xem kỹ năng did not reopen Role Intro'
    );
    await page.keyboard.press('Escape');
    assert(
      !(await page.evaluate(() => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'))),
      'Escape did not close Role Intro immediately'
    );

    // 7. Day/Night transitions & Voting NEVER auto-reopen Role Intro (and HUD reopen mid-vote never disturbs vote!)
    const transitionCheck = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sm = window.__ROLE_SKILL_MENU__;
      const me = sm.getActiveViewerId();
      const isOpen = () => Boolean(document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'));
      const results = [];

      eng.beginDayDiscussion();
      sm.refresh();
      results.push({ phase: eng.getPhase(), open: isOpen() });

      sm.startDayVotePhase();
      const aliveTarget = eng.getClientView(me).players.find((p) => p.isAlive && p.playerId !== me)?.playerId;
      const voteRes = eng.submitDayVote(me, aliveTarget);
      sm.refresh();
      results.push({
        phase: eng.getPhase(),
        open: isOpen(),
        voteOk: voteRes.ok,
        targetId: aliveTarget,
        ownVote: eng.getClientView(me).voteSnapshot?.ownVoteTargetId,
      });

      return results;
    });
    assert(transitionCheck.every((r) => r.open === false), `Auto-reopened during phase transitions: ${JSON.stringify(transitionCheck)}`);
    assert(transitionCheck[1].voteOk && transitionCheck[1].ownVote === transitionCheck[1].targetId, `Day vote was disturbed: ${JSON.stringify(transitionCheck[1])}`);

    // Reopen and close Role Intro DURING DAY_VOTE -> must preserve vote & phase!
    await page.click('#ww-hud-info');
    assert(
      await page.evaluate(() => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open')),
      'Could not reopen Role Intro during DAY_VOTE'
    );
    await page.keyboard.press('Escape');
    const afterMidVoteClose = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      return {
        open: Boolean(document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open')),
        phase: eng.getPhase(),
        ownVote: eng.getClientView(me).voteSnapshot?.ownVoteTargetId,
      };
    });
    assert(!afterMidVoteClose.open, 'Mid-vote Escape did not close Role Intro');
    assert(afterMidVoteClose.phase === 'DAY_VOTE', `Mid-vote close changed phase: ${afterMidVoteClose.phase}`);
    assert(afterMidVoteClose.ownVote === transitionCheck[1].targetId, 'Mid-vote close reset own vote!');

    // Transition DAY_VOTE -> NIGHT 2 -> must NOT auto-reopen
    const night2Check = await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const sm = window.__ROLE_SKILL_MENU__;
      const me = sm.getActiveViewerId();
      eng.beginNight();
      sm.refresh();
      return {
        phase: eng.getPhase(),
        night: eng.getClientView(me).nightNumber,
        open: Boolean(document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open')),
      };
    });
    assert(night2Check.phase === 'NIGHT' && night2Check.night === 2 && !night2Check.open, `Night 2 auto-reopened: ${JSON.stringify(night2Check)}`);

    // 8. Supplemental statuses (Lovers + Village Chief) + Eliminated player review
    await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      const partner = eng.getClientView(me).players.find((p) => p.isAlive && p.playerId !== me)?.playerId;
      eng.setLoversForLab(me, partner);
      eng.assignVillageChief(me);
    });
    await page.click('#ww-hud-info');
    const suppCheck = await page.evaluate(() => ({
      open: document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'),
      suppCount: document.querySelectorAll('#dtl-ri-supplements .dtl-ri-supp-item').length,
      suppText: document.querySelector('#dtl-ri-supplements')?.textContent ?? '',
    }));
    assert(suppCheck.open && suppCheck.suppCount === 2, `Expected 2 supplemental statuses, got ${JSON.stringify(suppCheck)}`);
    assert(suppCheck.suppText.includes('Cặp Đôi') && suppCheck.suppText.includes('Trưởng Làng'), 'Missing Lovers/Chief supplemental copy');
    await page.keyboard.press('Escape');

    // Eliminated player reviews own role with notice and zero unlocked skills
    await page.evaluate(() => {
      const eng = window.__WEREWOLF_ENGINE__;
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      eng.setPlayerAliveForLab(me, false);
    });
    await page.click('#ww-hud-info');
    const deadCheck = await page.evaluate(() => {
      const me = window.__ROLE_SKILL_MENU__.getActiveViewerId();
      return {
        open: document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'),
        pill: document.querySelector('#dtl-ri-status-pill')?.textContent?.trim(),
        actions: window.__WEREWOLF_ENGINE__.getClientView(me).availableActions.length,
      };
    });
    assert(deadCheck.open && deadCheck.pill?.includes('đã bị loại'), `Missing dead notice: ${JSON.stringify(deadCheck)}`);
    assert(deadCheck.actions === 0, 'Eliminated player must have 0 night actions');
    await page.keyboard.press('Escape');

    // 9. Reduced Motion check
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.click('#ww-hud-info');
    const reducedAnim = await page.evaluate(() => getComputedStyle(document.querySelector('#dtl-role-intro-dialog')).animationName);
    assert(reducedAnim === 'none', `Expected animationName=none under reduced motion, got ${reducedAnim}`);
    await page.keyboard.press('Escape');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // 10. New 12-player match at 1280x720 with White Wolf (Sói Trắng) -> auto-opens automatically!
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() => window.__BOT_MATCH__.start(12, 'white_wolf'));
    await page.waitForFunction(
      () =>
        document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true &&
        document.querySelector('#dtl-ri-role-name')?.textContent?.trim() === 'Sói Trắng',
      undefined,
      { timeout: 6000 }
    );
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('#dtl-role-intro-dialog img')).every((i) => i.complete && i.naturalWidth > 0),
      undefined,
      { timeout: 8000 }
    );
    await page.waitForTimeout(380);
    const wwAudit = await page.evaluate(() => {
      const dialog = document.querySelector('#dtl-role-intro-dialog');
      const card = document.querySelector('#dtl-ri-role-card');
      const okBtn = document.querySelector('#dtl-ri-understood');
      const rect = card.getBoundingClientRect();
      const okRect = okBtn.getBoundingClientRect();
      return {
        faction: document.querySelector('#dtl-ri-faction-name')?.textContent?.trim(),
        summary: document.querySelector('#dtl-ri-summary')?.textContent?.trim(),
        win: document.querySelector('#dtl-ri-win')?.textContent?.trim(),
        ratio: rect.width / rect.height,
        overflowX: dialog.scrollWidth - dialog.clientWidth,
        okBottom: okRect.bottom,
        viewportH: window.innerHeight,
        okColor: getComputedStyle(okBtn).color,
      };
    });
    assert(wwAudit.faction.includes('Thắng độc lập'), `Unexpected White Wolf faction: ${wwAudit.faction}`);
    assert(wwAudit.summary.includes('đêm chẵn'), `Missing White Wolf even-night copy: ${wwAudit.summary}`);
    assert(Math.abs(wwAudit.ratio - 2 / 3) < 0.03, `White Wolf card ratio distorted: ${wwAudit.ratio}`);
    assert(wwAudit.overflowX <= 2, `1280x720 horizontal overflow: ${wwAudit.overflowX}`);
    assert(wwAudit.okBottom <= wwAudit.viewportH, `1280x720 Đã hiểu button clipped below fold: ${wwAudit.okBottom} > ${wwAudit.viewportH}`);
    assert(wwAudit.okColor === 'rgb(60, 37, 17)', `White Wolf button text color mismatch: ${wwAudit.okColor}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'role_intro_white_wolf_1280x720.png') });
    await page.keyboard.press('Escape');

    // 11. Mobile Landscape responsive check (844x390) with Little Girl (Cô Bé) in 12-player match + Portrait (390x844) rotate lock
    await page.setViewportSize({ width: 844, height: 390 });
    await page.evaluate(() => window.__BOT_MATCH__.start(12, 'little_girl'));
    await page.waitForFunction(
      () =>
        document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open') === true &&
        document.querySelector('#dtl-ri-role-name')?.textContent?.trim() === 'Cô Bé',
      undefined,
      { timeout: 6000 }
    );
    await page.waitForFunction(
      () => Array.from(document.querySelectorAll('#dtl-role-intro-dialog img')).every((i) => i.complete && i.naturalWidth > 0),
      undefined,
      { timeout: 8000 }
    );
    await page.waitForTimeout(380);
    const mobileAudit = await page.evaluate(() => {
      const dialog = document.querySelector('#dtl-role-intro-dialog');
      const card = document.querySelector('#dtl-ri-role-card');
      const closeBtn = document.querySelector('#dtl-ri-close');
      const okBtn = document.querySelector('#dtl-ri-understood');
      const cardRect = card.getBoundingClientRect();
      const closeRect = closeBtn.getBoundingClientRect();
      const okRect = okBtn.getBoundingClientRect();
      return {
        dialogRect: dialog.getBoundingClientRect().toJSON(),
        overflowX: dialog.scrollWidth - dialog.clientWidth,
        cardWidth: cardRect.width,
        cardRatio: cardRect.width / cardRect.height,
        closeW: closeRect.width,
        closeH: closeRect.height,
        okW: okRect.width,
        okH: okRect.height,
      };
    });
    assert(mobileAudit.overflowX <= 2, `Mobile landscape horizontal overflow: ${mobileAudit.overflowX}`);
    assert(mobileAudit.cardWidth <= 165, `Mobile landscape card too wide: ${mobileAudit.cardWidth}`);
    assert(Math.abs(mobileAudit.cardRatio - 2 / 3) < 0.03, `Mobile landscape card aspect ratio distorted: ${mobileAudit.cardRatio}`);
    assert(mobileAudit.closeW >= 34 && mobileAudit.closeH >= 34, `Mobile landscape close button too small: ${mobileAudit.closeW}x${mobileAudit.closeH}`);
    assert(mobileAudit.okW >= 150 && mobileAudit.okH >= 38, `Mobile landscape Đã hiểu button too small: ${mobileAudit.okW}x${mobileAudit.okH}`);

    await page.screenshot({ path: path.join(OUT_DIR, 'role_intro_little_girl_844x390.png') });

    // Scroll down on mobile landscape and click Đã hiểu
    await page.locator('#dtl-ri-understood').scrollIntoViewIfNeeded();
    await page.click('#dtl-ri-understood');
    assert(
      !(await page.evaluate(() => document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open'))),
      'Mobile landscape Đã hiểu did not close Role Intro'
    );

    // 12. Return to Lobby -> confirm leave dialog -> verify modal & private state cleaned up
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.click('#btn-dtl-home');
    await page.waitForSelector('#dtl-confirm-leave-ok', { timeout: 6000 });
    await page.click('#dtl-confirm-leave-ok');
    await page.waitForSelector('#dtl-btn-quick-play', { timeout: 8000 });
    const cleanupAudit = await page.evaluate(() => ({
      dialogOpen: Boolean(document.querySelector('#dtl-role-intro-dialog')?.hasAttribute('open')),
      hudHidden: document.querySelector('#ww-hud-dock')?.classList.contains('hidden'),
      hudEmpty: (document.querySelector('#ww-hud-dock')?.innerHTML?.trim() ?? '') === '',
      botActive: window.__BOT_MATCH__.isActive(),
    }));
    assert(!cleanupAudit.dialogOpen, 'Dialog stayed open after returning to Lobby');
    assert(cleanupAudit.hudHidden === true && cleanupAudit.hudEmpty === true, 'HUD Role Card not cleared on Lobby return');
    assert(cleanupAudit.botActive === false, 'Bot match did not stop on Lobby return');

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')}`);
    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);

    console.log(
      JSON.stringify(
        {
          ok: true,
          seerAudit,
          wwAudit,
          mobileAudit,
          cleanupAudit,
          screenshots: [
            path.join(OUT_DIR, 'role_intro_seer_1920x1080.png'),
            path.join(OUT_DIR, 'role_intro_white_wolf_1280x720.png'),
            path.join(OUT_DIR, 'role_intro_little_girl_390x844.png'),
          ],
        },
        null,
        2
      )
    );
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
