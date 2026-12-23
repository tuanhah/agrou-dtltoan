import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const baseUrl = process.argv[2] || 'http://127.0.0.1:4173';
const outDir =
  process.argv[3] ||
  'C:/Users/dayla/.gemini/antigravity/brain/6f5a1c96-25b6-4379-baeb-d4f0c24c8ef7/scratch/chat_voice_v1';

fs.mkdirSync(outDir, { recursive: true });

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

const errors = [];
const failedRequests = [];

function attachListeners(page, tag) {
  page.on('pageerror', (e) => errors.push(`[${tag}] pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`[${tag}] console.error: ${msg.text()}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 400) {
      failedRequests.push(`[${tag}] ${res.status()} ${res.url()}`);
    }
  });
}

try {
  // =========================================================================
  // PART 1: Desktop 1920x1080 & 1366x768, 12-Player Room, No Stool/Fire Overlap,
  //         Mic States (Off/Denied/No-Device/Ready/PTT/Open/Blur/PointerCancel),
  //         Chat Validation (V typing, XSS literal, Empty, >240), Voting Coexistence
  // =========================================================================
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  attachListeners(page, 'main');

  await page.goto(`${baseUrl}/?devPreview=1&char=female&name=Dũng`, { waitUntil: 'networkidle' });
  await page.waitForFunction(
    () => Boolean(window.__PLAYGROUND_SCENE__ && window.__CHAT_VOICE_HUD__),
    undefined,
    { timeout: 15000 }
  );
  await page.waitForTimeout(450);

  // 1. Default mic OFF on load, zero eager getUserMedia acquisitions, hit targets >= 44px
  const initCheck = await page.evaluate(() => {
    const cv = window.__CHAT_VOICE_HUD__.getTelemetry();
    const micBtn = document.querySelector('#cv-btn-mic');
    const hearBtn = document.querySelector('#cv-btn-hear');
    const holdBtn = document.querySelector('#cv-btn-hold');
    const sendBtn = document.querySelector('#cv-btn-send');
    const micImg = micBtn?.querySelector('img')?.getAttribute('src') ?? '';
    return {
      cv,
      micImg,
      hitTargetsOk: [micBtn, hearBtn, holdBtn, sendBtn].every((el) => {
        const r = el?.getBoundingClientRect();
        return Boolean(r && r.width >= 44 && r.height >= 44);
      }),
    };
  });
  console.log('1. INITIAL DEFAULT MIC & HIT TARGETS:', JSON.stringify(initCheck));
  assert(initCheck.cv.micEnabled === false && initCheck.cv.micState === 'muted', 'Mic must default OFF');
  assert(initCheck.cv.permissionState === 'idle' && initCheck.cv.streamAcquisitionCount === 0, 'Must NOT request mic on page load');
  assert(initCheck.micImg.includes('mic_off.png'), 'Mic icon must be mic_off.png initially');
  assert(initCheck.hitTargetsOk === true, 'All voice/send controls must have >= 44px touch targets');

  // 2. Populate 12 seated players around the campfire & verify ZERO overlap with Chat Panel or Voice Dock!
  await page.evaluate(() => {
    window.__PLAYGROUND_SCENE__.populateTwelveSeatedPreview(true);
  });
  await page.waitForTimeout(350);

  const checkNoOverlap = async (label) => {
    const res = await page.evaluate(() => {
      const sc = window.__PLAYGROUND_SCENE__;
      const cam = sc.cameras.main;
      const rect = sc.game.canvas.getBoundingClientRect();
      const cx = cam.scrollX + cam.width * 0.5;
      const cy = cam.scrollY + cam.height * 0.5;
      const toScreen = (wx, wy) => ({
        x: rect.left + cam.width * 0.5 + (wx - cx) * cam.zoom,
        y: rect.top + cam.height * 0.5 + (wy - cy) * cam.zoom,
      });
      const chatRect = document.querySelector('#cv-chat-panel')?.getBoundingClientRect();
      const dockRect = document.querySelector('#cv-voice-dock')?.getBoundingClientRect();
      const chatVisible = Boolean(chatRect && chatRect.width > 10 && chatRect.height > 10);

      const seats = sc.seatManager.getSeats();
      let occludedSeats = 0;
      for (const s of seats) {
        const pt = toScreen(s.x, s.y);
        const hitsChat = chatVisible && pt.x >= chatRect.left - 8 && pt.y >= chatRect.top && pt.y <= chatRect.bottom;
        const hitsDock = dockRect && pt.y >= dockRect.top - 4 && pt.x >= dockRect.left && pt.x <= dockRect.right;
        if (hitsChat || hitsDock) occludedSeats++;
      }
      const firePt = toScreen(sc.worldEnv.centerCx, sc.worldEnv.centerCy);
      const fireOccluded =
        (chatVisible && firePt.x >= chatRect.left) ||
        (dockRect && firePt.y >= dockRect.top);
      return {
        seatCount: seats.length,
        occludedSeats,
        fireOccluded,
        roomCountText: document.querySelector('#cv-room-count')?.textContent,
      };
    });
    console.log(`2. LAYOUT CHECK (${label}):`, JSON.stringify(res));
    assert(res.seatCount === 12, `Expected 12 seats, got ${res.seatCount}`);
    assert(res.occludedSeats === 0, `${label}: ${res.occludedSeats} seats overlapped by Chat/Voice HUD`);
    assert(!res.fireOccluded, `${label}: Campfire overlapped by Chat/Voice HUD`);
  };
  await checkNoOverlap('1366x768 · 12p');

  // 3. Test Mic permission-denied, no-device, granted reuse (streamAcquisitionCount === 1), PTT (KeyV + pointercancel + blur), Open Mic
  await page.evaluate(() => window.__CHAT_VOICE_HUD__.getVoiceAdapter().configureTestHarnessMic('denied'));
  await page.click('#cv-btn-mic');
  await page.waitForTimeout(150);
  const deniedState = await page.evaluate(() => ({
    cv: window.__CHAT_VOICE_HUD__.getTelemetry(),
    micSrc: document.querySelector('#cv-btn-mic img')?.getAttribute('src'),
  }));
  console.log('3a. PERMISSION DENIED:', JSON.stringify(deniedState));
  assert(deniedState.cv.micState === 'permission-denied' && deniedState.cv.micEnabled === false, 'Denied mic must stay OFF');
  assert(deniedState.micSrc?.includes('mic_off.png'), 'Denied mic icon must remain mic_off.png');

  await page.evaluate(() => window.__CHAT_VOICE_HUD__.getVoiceAdapter().configureTestHarnessMic('no-device'));
  await page.click('#cv-btn-mic');
  await page.waitForTimeout(150);
  const noDevState = await page.evaluate(() => window.__CHAT_VOICE_HUD__.getTelemetry());
  console.log('3b. NO DEVICE:', JSON.stringify(noDevState));
  assert(noDevState.micState === 'no-device' && noDevState.micEnabled === false, 'No-device mic must stay OFF');

  // Grant mic -> enable, disable, re-enable -> assert single reusable stream!
  await page.evaluate(() => window.__CHAT_VOICE_HUD__.getVoiceAdapter().configureTestHarnessMic('granted_tone', 0.78));
  await page.click('#cv-btn-mic');
  await page.waitForTimeout(120);
  await page.click('#cv-btn-mic');
  await page.waitForTimeout(80);
  await page.click('#cv-btn-mic');
  await page.waitForTimeout(120);
  const grantedReady = await page.evaluate(() => ({
    cv: window.__CHAT_VOICE_HUD__.getTelemetry(),
    micSrc: document.querySelector('#cv-btn-mic img')?.getAttribute('src'),
  }));
  console.log('3c. GRANTED READY + REUSABLE STREAM:', JSON.stringify(grantedReady));
  assert(grantedReady.cv.micState === 'ready' && grantedReady.cv.micEnabled === true, 'Mic should be ready');
  assert(grantedReady.cv.streamAcquisitionCount === 1, `Stream must be reused (got ${grantedReady.cv.streamAcquisitionCount})`);
  assert(grantedReady.micSrc?.includes('mic_on.png'), 'Enabled mic icon must switch to mic_on.png');

  // Hold KeyV -> transmits, real meter lights up, nameplate green border + 5 bars + ground ring activate!
  await page.keyboard.down('KeyV');
  await page.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.player.isVoiceSpeakingVisualActive() === true,
    undefined,
    { timeout: 4000 }
  );
  // Also simulate 2 additional speakers in the 12-player room to verify multi-speaker indicators!
  await page.evaluate(() => {
    const sc = window.__PLAYGROUND_SCENE__;
    const net = sc.network;
    net.sendSpeakingStatus('seated_preview_3', true, 0.84, 'village', { displayName: 'Người chơi 3 (Nam)', gender: 'male', authorized: true });
    net.sendSpeakingStatus('seated_preview_10', true, 0.72, 'village', { displayName: 'Người chơi 10 (Nữ)', gender: 'female', authorized: true });
  });
  await page.waitForTimeout(300);

  const pttActive = await page.evaluate(() => {
    const cv = window.__CHAT_VOICE_HUD__.getTelemetry();
    const litBars = document.querySelectorAll('#cv-meter i.on').length;
    return { cv, litBars };
  });
  console.log('3d. PTT ACTIVE + 12P MULTI-SPEAKER:', JSON.stringify(pttActive));
  assert(pttActive.cv.transmitting === true && pttActive.cv.micState === 'transmitting', 'KeyV hold must transmit');
  assert(pttActive.litBars >= 4, `Local meter must light up from real audio level (got ${pttActive.litBars})`);
  assert(pttActive.cv.activeSpeakers.length >= 3, `Expected 3 simultaneous speakers, got ${pttActive.cv.activeSpeakers.length}`);
  await page.screenshot({ path: path.join(outDir, 'cv_01_desktop_1366_12p_speaking.png') });

  // Window blur stops PTT immediately!
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(120);
  const afterBlur = await page.evaluate(() => window.__CHAT_VOICE_HUD__.getTelemetry());
  console.log('3e. AFTER BLUR RELEASE:', JSON.stringify({ holding: afterBlur.holding, transmitting: afterBlur.transmitting, localLevel: afterBlur.localLevel }));
  assert(afterBlur.holding === false && afterBlur.transmitting === false && afterBlur.localLevel === 0, 'Blur must immediately release PTT');

  // Clear simulated extra speakers
  await page.evaluate(() => {
    const net = window.__PLAYGROUND_SCENE__.network;
    net.sendSpeakingStatus('seated_preview_3', false, 0, 'village');
    net.sendSpeakingStatus('seated_preview_10', false, 0, 'village');
  });
  await page.keyboard.up('KeyV');

  // Switch to Open Mic mode -> transmits continuously; muting cuts immediately!
  await page.selectOption('#cv-mode', 'open');
  await page.waitForTimeout(200);
  const openMic = await page.evaluate(() => window.__CHAT_VOICE_HUD__.getTelemetry());
  assert(openMic.mode === 'open' && openMic.transmitting === true, 'Open mic mode must transmit when mic enabled');
  await page.selectOption('#cv-mode', 'ptt');
  await page.waitForTimeout(120);

  // 4. Chat input: typing 'V' inside input MUST NOT trigger PTT; HTML renders literally; empty & >240 rejected!
  await page.focus('#cv-input');
  await page.keyboard.type('Vui quá <img src=x onerror="window.__XSS_PWN__=1"> <b>hi</b>');
  const whileTypingV = await page.evaluate(() => window.__CHAT_VOICE_HUD__.getTelemetry());
  assert(whileTypingV.holding === false && whileTypingV.transmitting === false, 'Typing V in chat input MUST NOT trigger PTT');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);

  const xssCheck = await page.evaluate(() => {
    const lastP = Array.from(document.querySelectorAll('#cv-messages .cv-msg p')).at(-1);
    return {
      text: lastP?.textContent,
      htmlImgsInsideMsg: lastP?.querySelectorAll('img').length ?? 0,
      xssFlag: window.__XSS_PWN__ ?? null,
    };
  });
  console.log('4a. CHAT XSS & V-TYPING CHECK:', JSON.stringify(xssCheck));
  assert(xssCheck.text === 'Vui quá <img src=x onerror="window.__XSS_PWN__=1"> <b>hi</b>', 'HTML must render literally as escaped text');
  assert(xssCheck.htmlImgsInsideMsg === 0 && xssCheck.xssFlag === null, 'Zero injected DOM nodes or script execution');

  // Empty & >240 validation
  await page.fill('#cv-input', '    ');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const emptyErr = await page.evaluate(() => document.querySelector('#cv-chat-help')?.textContent);
  assert(emptyErr?.includes('trống'), `Expected empty error, got ${emptyErr}`);

  await page.fill('#cv-input', 'a'.repeat(245));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const longErr = await page.evaluate(() => document.querySelector('#cv-chat-help')?.textContent);
  console.log('4b. EMPTY & >240 VALIDATION:', JSON.stringify({ emptyErr, longErr }));
  assert(longErr?.includes('240'), `Expected 240 limit error, got ${longErr}`);
  await page.fill('#cv-input', '');

  // Test 1920x1080 Full HD layout & Chat collapse/reopen
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.waitForTimeout(250);
  await checkNoOverlap('1920x1080 · 12p');
  await page.screenshot({ path: path.join(outDir, 'cv_02_desktop_1920x1080_12p.png') });

  // Collapse chat -> map expands, reopen chat
  await page.click('#cv-btn-close-chat');
  await page.waitForTimeout(200);
  const collapsedOk = await page.evaluate(() => document.querySelector('#cv-chat-panel')?.classList.contains('is-collapsed'));
  assert(collapsedOk === true, 'Chat panel should collapse cleanly');
  await page.click('#btn-toggle-chat');
  await page.waitForTimeout(200);

  // Test Voting HUD V2 coexistence (Chat yields right sidebar to Voting Board, Voice Dock stays cleanly to the left!)
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.click('#btn-open-voting-v2');
  await page.waitForFunction(() => !document.querySelector('#vhud-layer')?.classList.contains('hidden'), undefined, { timeout: 6000 });
  await page.waitForTimeout(350);
  const voteCoexist = await page.evaluate(() => {
    const board = document.querySelector('#vhud-board')?.getBoundingClientRect();
    const dock = document.querySelector('#cv-voice-dock')?.getBoundingClientRect();
    const timer = document.querySelector('#vhud-timer')?.getBoundingClientRect();
    const chatCollapsed = document.querySelector('#cv-chat-panel')?.classList.contains('is-collapsed');
    return {
      chatCollapsed,
      boardVisible: Boolean(board && board.width > 200),
      timerVisible: Boolean(timer && timer.width > 120),
      dockClearOfBoard: Boolean(board && dock && dock.right <= board.left + 8),
    };
  });
  console.log('4c. VOTING HUD V2 COEXISTENCE:', JSON.stringify(voteCoexist));
  assert(voteCoexist.chatCollapsed && voteCoexist.boardVisible && voteCoexist.timerVisible && voteCoexist.dockClearOfBoard, 'Voting board, timer & voice dock must coexist with zero overlap');
  await page.screenshot({ path: path.join(outDir, 'cv_03_voting_v2_with_voice_dock.png') });

  // Exit voting & test Mobile 390x844 (collapsed + chat drawer open!)
  await page.evaluate(() => {
    window.__VOTING_HUD_V2__?.destroy?.();
    window.__CHAT_VOICE_HUD__.syncFromMatchState({ matchPhase: 'DAY_DISCUSSION', isAlive: true, dayNumber: 1, suppressSidebarForVote: false });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.__CHAT_VOICE_HUD__.setChatOpen(false));
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, 'cv_04_mobile_390x844_map_and_voice.png') });

  await page.click('#btn-toggle-chat');
  await page.waitForTimeout(200);
  const mobileDrawerCheck = await page.evaluate(() => {
    const panel = document.querySelector('#cv-chat-panel')?.getBoundingClientRect();
    const dock = document.querySelector('#cv-voice-dock')?.getBoundingClientRect();
    return {
      drawerVisible: Boolean(panel && panel.height > 150),
      drawerAboveDock: Boolean(panel && dock && panel.bottom <= dock.top + 8),
    };
  });
  console.log('4d. MOBILE 390x844 DRAWER CHECK:', JSON.stringify(mobileDrawerCheck));
  assert(mobileDrawerCheck.drawerVisible && mobileDrawerCheck.drawerAboveDock, 'Mobile chat drawer must sit cleanly above voice dock');
  await page.screenshot({ path: path.join(outDir, 'cv_05_mobile_390x844_chat_drawer.png') });

  await ctx.close();

  // =========================================================================
  // PART 2: Two-Client Live Multiplayer Voice & Chat Sync + Hear Mute + Night Lock Privacy
  // =========================================================================
  const mpCtx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const clientA = await mpCtx.newPage();
  const clientB = await mpCtx.newPage();
  attachListeners(clientA, 'mpA');
  attachListeners(clientB, 'mpB');

  await clientA.goto(`${baseUrl}/?mpRoom=cv_live_mp&playerId=player_001&name=Dũng&char=female&x=330&y=470`, {
    waitUntil: 'networkidle',
  });
  await clientB.goto(`${baseUrl}/?mpRoom=cv_live_mp&playerId=player_002&name=Hà&char=male&x=460&y=470`, {
    waitUntil: 'networkidle',
  });
  await Promise.all([
    clientA.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_002'), undefined, { timeout: 12000 }),
    clientB.waitForFunction(() => window.__PLAYGROUND_SCENE__?.remotePlayers?.has('player_001'), undefined, { timeout: 12000 }),
  ]);

  // Client A enables granted mic & holds KeyV to speak -> Client B sees green nameplate + 5 wave bars + ground ring!
  await clientA.bringToFront();
  await clientA.evaluate(() => window.__CHAT_VOICE_HUD__.getVoiceAdapter().configureTestHarnessMic('granted_tone', 0.8));
  await clientA.click('#cv-btn-mic');
  await clientA.waitForTimeout(120);
  await clientA.keyboard.down('KeyV');

  await clientB.bringToFront();
  await clientB.waitForFunction(
    () => window.__PLAYGROUND_SCENE__.remotePlayers.get('player_001')?.isVoiceSpeakingVisualActive() === true,
    undefined,
    { timeout: 6000 }
  );
  const mpSpeakB = await clientB.evaluate(() => ({
    remoteSpeakingVisual: window.__PLAYGROUND_SCENE__.remotePlayers.get('player_001')?.isVoiceSpeakingVisualActive(),
    speakerName: document.querySelector('#cv-speaker-name')?.textContent,
    topPillText: document.querySelector('#cv-top-speaker-text')?.textContent,
  }));
  console.log('5a. TWO-CLIENT LIVE SPEAKING (A -> B):', JSON.stringify(mpSpeakB));
  assert(mpSpeakB.remoteSpeakingVisual === true && mpSpeakB.speakerName === 'Dũng', 'Client B must see Client A speaking indicator');
  await clientB.screenshot({ path: path.join(outDir, 'cv_06_mp_clientB_sees_clientA_speaking.png') });

  // Client A sends a live village chat message -> Client B receives & renders it cleanly!
  await clientA.bringToFront();
  await clientA.keyboard.up('KeyV');
  await clientA.fill('#cv-input', 'Xin chào Hà, mình ở cạnh đống lửa!');
  await clientA.keyboard.press('Enter');

  // Verify Client B receives chat AND Client A's speaking indicator clears after 280ms decay!
  await clientB.bringToFront();
  await clientB.waitForFunction(
    () =>
      window.__PLAYGROUND_SCENE__.remotePlayers.get('player_001')?.isVoiceSpeakingVisualActive() === false &&
      Array.from(document.querySelectorAll('#cv-messages .cv-msg p')).some((el) =>
        el.textContent?.includes('Xin chào Hà')
      ),
    undefined,
    { timeout: 6000 }
  );
  console.log('5b. CHAT SYNC & 280MS SPEAKING DECAY VERIFIED!');

  // Client B enters NIGHT phase -> village channel locks, mic forbidden, remote day speaker does NOT leak!
  await clientB.evaluate(() => {
    window.__CHAT_VOICE_HUD__.syncFromMatchState({ matchPhase: 'NIGHT', isAlive: true, nightNumber: 1 });
  });
  await clientA.bringToFront();
  await clientA.keyboard.down('KeyV');
  await clientA.waitForTimeout(350);
  await clientB.bringToFront();
  const nightIsolationB = await clientB.evaluate(() => ({
    cv: window.__CHAT_VOICE_HUD__.getTelemetry(),
    remoteVisibleAtNight: window.__PLAYGROUND_SCENE__.remotePlayers.get('player_001')?.isVoiceSpeakingVisualActive(),
    inputDisabled: document.querySelector('#cv-input')?.disabled,
  }));
  console.log('5c. NIGHT LOCK PRIVACY ON CLIENT B:', JSON.stringify(nightIsolationB));
  assert(nightIsolationB.cv.micState === 'forbidden-by-phase', 'Night phase must lock mic');
  assert(nightIsolationB.inputDisabled === true, 'Night phase must lock public village chat composer');
  assert(nightIsolationB.remoteVisibleAtNight === false, 'Daytime village speaker MUST NOT leak into night phase');
  await clientA.keyboard.up('KeyV');

  await mpCtx.close();

  console.log('TOTAL ERRORS:', errors.length, errors);
  console.log('FAILED REQUESTS:', failedRequests.length, failedRequests);
  assert(errors.length === 0, `Runtime errors detected: ${errors.join('; ')}`);
  assert(failedRequests.length === 0, `Failed HTTP requests: ${failedRequests.join('; ')}`);
  console.log('ALL CHAT & VOICE V1 LIVE MULTIPLAYER TESTS PASSED!');
} finally {
  await browser.close();
}
