import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const BASE_URL = process.env.DTL_URL || 'http://127.0.0.1:5209';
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
      const r = await fetch(url);
      if (r.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function run() {
  await waitForServer(BASE_URL);
  const browser = await chromium.launch({
    headless: true,
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const errors = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1366, height: 800 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('donate-qr.png') && !m.text().includes('401')) {
        errors.push(`console.error: ${m.text()}`);
      }
    });

    await page.goto(`${BASE_URL}/?devPreview=1`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#dtl-btn-register', { timeout: 15000 });

    // 1. Register a real DTL account -> lands on Lobby with 1.500 xu
    const email = `score_e2e_${Date.now()}@dtl.test`;
    await page.click('#dtl-btn-register');
    await page.waitForSelector('#dtl-display-name');
    await page.fill('#dtl-display-name', 'Chiến Thần');
    await page.fill('#dtl-email', email);
    await page.fill('#dtl-password', 'DtlPass123!');
    await page.fill('#dtl-confirm-password', 'DtlPass123!');
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/register')),
      page.click('#dtl-auth-submit'),
    ]);
    await page.waitForSelector('#dtl-hud-balance', { timeout: 10000 });
    await page.waitForTimeout(300);
    // Dismiss lobby announcement modal if present
    const noticeClose = page.locator('#dtl-notice-board:not(.hidden) [data-close], #dtl-notice-board:not(.hidden) button');
    if (await noticeClose.count()) {
      await noticeClose.first().click();
      await page.waitForTimeout(150);
    }
    const startBalance = (await page.textContent('#dtl-hud-balance')).trim();
    assert(startBalance === '1.500', `Expected initial balance 1.500, got "${startBalance}"`);

    // 2. Enter Quick Play -> wait for Phaser scene & BotMatch controller
    await page.click('#dtl-btn-quick-play');
    await page.waitForFunction(
      () => Boolean(window.__PLAYGROUND_SCENE__ && window.__BOT_MATCH__ && window.__WEREWOLF_ENGINE__),
      null,
      { timeout: 35000 }
    );
    await page.waitForTimeout(400);

    // 3. Start a real 6-player bot match as Guard, drive a clean Villager win where human is MVP (+10 xu)!
    const matchInfo = await page.evaluate(() => {
      const botMatch = window.__BOT_MATCH__;
      const engine = window.__WEREWOLF_ENGINE__;
      const humanId = window.__PLAYGROUND_SCENE__.player.playerId;

      botMatch.start(6, 'guard');

      // Dismiss role intro modal cleanly and enter Night 1
      engine.confirmRoleReveal(humanId);
      window.__ROLE_INTRO__?.closeImmediate();
      if (engine.getPhase() === 'ROLE_REVEAL') engine.beginNight();

      // Switch to free night order briefly so we can deterministically execute a real Guard block
      engine.setStrictNightTurnOrder(false);
      const v1 = engine.getClientView(humanId);
      const players = v1.players;
      // Find the werewolf(s) and an ally villager using server view by checking each viewer
      const wolfIds = [];
      const allyIds = [];
      for (const p of players) {
        const pv = engine.getClientView(p.playerId);
        if (pv.selfRole === 'werewolf' || pv.selfRole === 'white_wolf') wolfIds.push(p.playerId);
        else if (p.playerId !== humanId) allyIds.push(p.playerId);
      }

      // Guard protects allyIds[0]; every wolf attacks allyIds[0] -> real server Guard block (+25 pts)!
      const guardRes = engine.submitNightAction(humanId, 'guard_protect', [allyIds[0]]);
      for (const wid of wolfIds) {
        engine.submitNightAction(wid, 'werewolf_kill', [allyIds[0]]);
      }
      engine.resolveNight();

      // Eliminate all wolves via day votes (with human voting every wolf -> correctDayVotes +15 each!)
      for (const wid of wolfIds) {
        if (engine.getPhase() === 'GAME_OVER') break;
        if (engine.isChiefElectionDue()) {
          engine.beginChiefElection(30, Date.now());
          for (const p of engine.getClientView(humanId).players) {
            if (p.isAlive) engine.submitDayVote(p.playerId, humanId, undefined, Date.now());
          }
          engine.resolveDayVote(Date.now());
        }
        engine.beginDayVote(Date.now());
        const nowView = engine.getClientView(humanId);
        for (const p of nowView.players) {
          if (p.isAlive && p.playerId !== wid) {
            engine.submitDayVote(p.playerId, wid, undefined, Date.now());
          }
        }
        engine.resolveDayVote(Date.now());
        // If phase became NIGHT and more wolves remain, fast-resolve night peacefully
        if (engine.getPhase() === 'NIGHT') {
          engine.resolveNight();
        }
      }

      // Trigger result modal cleanly (just like BotMatchDirector gameOver hook does!)
      botMatch.showResult();

      const finalView = engine.getClientView(humanId);
      return {
        phase: finalView.phase,
        matchInstanceId: finalView.matchInstanceId,
        guardOk: guardRes.ok,
        scoreboard: finalView.scoreboard,
      };
    });

    assert(matchInfo.phase === 'GAME_OVER', `Expected GAME_OVER, got ${matchInfo.phase}`);
    assert(matchInfo.scoreboard !== null, 'Scoreboard missing on GAME_OVER');
    const selfEntry = matchInfo.scoreboard.entries.find(
      (e) => e.playerId === matchInfo.scoreboard.mvpPlayerId
    );
    assert(selfEntry && selfEntry.isMvp && selfEntry.rewardCoins === 10, `Expected human MVP +10 xu: ${JSON.stringify(matchInfo.scoreboard)}`);

    // Wait for real /api/matches/practice-reward sync pill to confirm +10 xu!
    await page.waitForSelector('#bot-modal .result-dialog', { timeout: 10000 });
    await page.waitForFunction(
      () => {
        const sync = document.querySelector('#bot-modal [data-reward-sync]');
        return sync && sync.classList.contains('is-credited') && sync.textContent.includes('+10 xu');
      },
      null,
      { timeout: 10000 }
    );

    const rewardBannerText = await page.textContent('#match-reward-banner');
    assert(rewardBannerText.includes('+10 xu'), `Reward banner missing +10 xu: ${rewardBannerText}`);
    const mvpCardText = await page.textContent('#match-mvp-card');
    assert(mvpCardText.includes('Chiến Thần') && mvpCardText.includes('+10 xu'), `MVP card mismatch: ${mvpCardText}`);
    const rowCount = await page.locator('#match-scoreboard-list .match-score-row').count();
    assert(rowCount === 6, `Expected 6 rows in scoreboard, got ${rowCount}`);

    await page.screenshot({ path: path.join(OUT_DIR, 'scoring_1_result_mvp.png') });

    // 4. Verify replay / duplicate claim returns duplicate=true and 0 extra coins!
    const replayRes = await page.evaluate(async (mid) => {
      const r = await fetch('/api/matches/practice-reward', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: mid, outcome: 'mvp', score: 999, coins: 99999 }),
      });
      return r.json();
    }, matchInfo.matchInstanceId);
    assert(replayRes.ok === true && replayRes.duplicate === true && replayRes.rewardedCoins === 0, `Replay check failed: ${JSON.stringify(replayRes)}`);
    assert(replayRes.user.coins === 1510, `Balance drifted on replay: ${replayRes.user.coins}`);

    // 5. Claim a second distinct match with outcome='win' (+5 xu) -> balance becomes 1515!
    const winRes = await page.evaluate(async () => {
      const r = await fetch('/api/matches/practice-reward', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ matchId: `practice_win_${Date.now()}`, outcome: 'win', score: 78 }),
      });
      return r.json();
    });
    assert(winRes.ok === true && winRes.rewardedCoins === 5 && winRes.user.coins === 1515, `Win reward check failed: ${JSON.stringify(winRes)}`);
    await page.evaluate((u) => window.__DTL_TITLE__.syncExternalUserUpdate(u), winRes.user);

    // 6. Close Result Dialog & Return to Lobby -> verify live HUD balance = 1.515!
    await page.click('#bot-modal [data-bot-close]');
    await page.waitForTimeout(200);
    await page.click('#gh-leave');
    // Confirm leave dialog
    await page.waitForSelector('#dtl-confirm-leave-yes', { timeout: 5000 }).catch(() => {});
    const confirmLeaveBtn = page.locator('#dtl-confirm-leave-yes, .dtl-wood-dialog .dtl-wood-btn.gold');
    if (await confirmLeaveBtn.count()) {
      await confirmLeaveBtn.first().click();
    }
    await page.waitForSelector('#dtl-hud-balance', { timeout: 10000 });
    const lobbyBalance = (await page.textContent('#dtl-hud-balance')).trim();
    assert(lobbyBalance === '1.515', `Expected Lobby balance 1.515, got "${lobbyBalance}"`);

    // 7. Open Profile Modal -> verify stats (2 trận, 2 thắng, 1 MVP)!
    await page.click('#dtl-btn-profile-bottom');
    await page.waitForSelector('#dtl-profile-stats', { timeout: 8000 });
    const statsText = (await page.textContent('#dtl-profile-stats')).replace(/\s+/g, ' ').trim();
    assert(statsText.includes('2') && statsText.includes('1'), `Unexpected profile stats: ${statsText}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'scoring_2_profile_stats.png') });
    await page.click('[data-dtl-close]');
    await page.waitForTimeout(200);

    // 8. Open Wallet Modal -> verify balance 1.515 xu + match_reward transaction rows!
    await page.click('#dtl-lobby-topup-open');
    await page.waitForSelector('#dtl-wallet-balance', { timeout: 8000 });
    const walletBal = (await page.textContent('#dtl-wallet-balance')).trim();
    const txText = (await page.textContent('.dtl-tx-list')).replace(/\s+/g, ' ').trim();
    assert(walletBal.includes('1.515'), `Expected wallet balance 1.515 xu, got "${walletBal}"`);
    assert(txText.includes('Thưởng MVP trận đấu') && txText.includes('+10 xu'), `Missing MVP tx: ${txText}`);
    assert(txText.includes('Thưởng thắng trận') && txText.includes('+5 xu'), `Missing Win tx: ${txText}`);
    await page.screenshot({ path: path.join(OUT_DIR, 'scoring_3_wallet_history.png') });

    assert(errors.length === 0, `Runtime errors detected:\n${errors.join('\n')}`);
    console.log('ALL SCORING, MVP & COIN REWARD CHECKS PASSED!');
    console.log({ startBalance, lobbyBalance, statsText, txText });
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
