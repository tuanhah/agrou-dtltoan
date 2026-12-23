import { EmoteDispatcher } from '@/characters/EmoteDispatcher';
import { UNIVERSAL_EMOTE_LIST, UniversalSlotKey } from '@/characters/UniversalAnimationLibrary';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import type { GameShell } from './GameShell';
import { IS_TOUCH } from './touchScreen';

/** The scene says the player's own character was tapped; `x`, `y` in page pixels. */
export const SELF_TAP_EVENT = 'dtl-self-tap';

/** Share of the stick's way after which the character runs. */
const RUN_AT = 0.85;
const DEAD_ZONE = 0.18;
const RING_RADIUS = 88;
const RING_MARGIN = RING_RADIUS + 26;

/** What the keyboard does on a computer: stick, jump, sit and a ring of emotes around the character. */
export function mountTouchControls(shell: GameShell, scene: CharacterPlayground): void {
  if (!IS_TOUCH) return;
  shell.root.classList.add('touch');

  const pad = document.createElement('div');
  pad.className = 'tc';
  pad.innerHTML = `
    <div class="tc-stick" role="application" aria-label="Cần di chuyển"><i></i></div>
    <div class="tc-buttons">
      <button type="button" class="tc-btn" data-tc="emote" aria-label="Cảm xúc"><b>😄</b></button>
      <button type="button" class="tc-btn tc-walk" data-tc="jump">Nhảy</button>
      <button type="button" class="tc-btn tc-walk" data-tc="sit">Ngồi</button>
    </div>`;
  shell.mapUi.append(pad);
  const ring = document.createElement('div');
  ring.className = 'tc-ring';
  ring.hidden = true;
  const step = (Math.PI * 2) / UNIVERSAL_EMOTE_LIST.length;
  ring.innerHTML = UNIVERSAL_EMOTE_LIST.map((e, i) => {
    const angle = i * step - Math.PI / 2;
    const place = `--dx:${Math.round(Math.cos(angle) * RING_RADIUS)}px;--dy:${Math.round(Math.sin(angle) * RING_RADIUS)}px`;
    return `<button type="button" data-slot="${e.slot}" style="${place}" aria-label="${e.label}">${e.icon}</button>`;
  }).join('');
  shell.root.append(ring);

  // On a phone the buttons stand above the ones for the match; elsewhere on the map
  const buttons = pad.querySelector<HTMLElement>('.tc-buttons')!;
  const phone = window.matchMedia('(max-height: 520px) and (min-width: 561px)');
  const placeButtons = () => {
    const home = phone.matches && !scene.isSeatLocked() ? shell.actions : pad;
    if (buttons.parentElement !== home) home.prepend(buttons);
  };
  phone.addEventListener('change', placeButtons);
  placeButtons();

  const stick = pad.querySelector<HTMLElement>('.tc-stick')!;
  const knob = stick.querySelector('i')!;
  const sitBtn = buttons.querySelector<HTMLElement>('[data-tc="sit"]')!;

  // --- Stick ---
  let finger: number | null = null;
  const release = () => {
    finger = null;
    knob.style.transform = '';
    stick.classList.remove('on', 'run');
    scene.setTouchStick(null);
  };
  const push = (e: PointerEvent) => {
    const box = stick.getBoundingClientRect();
    const reach = box.width * 0.36;
    let x = (e.clientX - box.left - box.width / 2) / reach;
    let y = (e.clientY - box.top - box.height / 2) / reach;
    const far = Math.hypot(x, y);
    if (far > 1) { x /= far; y /= far; }
    knob.style.transform = `translate(${x * reach}px, ${y * reach}px)`;
    const run = far >= RUN_AT;
    stick.classList.toggle('run', run);
    scene.setTouchStick(far < DEAD_ZONE ? null : { x, y, run });
  };
  stick.addEventListener('pointerdown', (e) => {
    if (finger !== null) return;
    e.preventDefault();
    // A list left open keeps the focus on phones, as if the player was typing
    (document.activeElement as HTMLElement | null)?.blur?.();
    finger = e.pointerId;
    try { stick.setPointerCapture(e.pointerId); } catch { /* the finger is gone already */ }
    stick.classList.add('on');
    shell.root.classList.add('touch-used');
    push(e);
  });
  stick.addEventListener('pointermove', (e) => { if (e.pointerId === finger) push(e); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    stick.addEventListener(type, (e) => { if (e.pointerId === finger) release(); });
  }
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });

  // --- Ring of emotes ---
  const closeRing = () => { ring.hidden = true; };
  const openRing = (x: number, y: number) => {
    // Around the character, but never past the edge of the screen
    ring.style.setProperty('--x', `${Math.max(RING_MARGIN, Math.min(innerWidth - RING_MARGIN, x))}px`);
    ring.style.setProperty('--y', `${Math.max(RING_MARGIN, Math.min(innerHeight - RING_MARGIN, y))}px`);
    ring.hidden = false;
  };
  const openAtPlayer = () => {
    const at = scene.playerPagePosition();
    openRing(at.x, at.y);
  };
  window.addEventListener(SELF_TAP_EVENT, openAtPlayer);
  ring.addEventListener('click', (e) => {
    const slot = (e.target as Element).closest<HTMLElement>('[data-slot]')?.dataset.slot;
    closeRing();
    if (slot) EmoteDispatcher.dispatchSlot(scene.player, slot as UniversalSlotKey, { ignoreCooldown: true });
  });
  window.addEventListener('resize', closeRing);

  buttons.addEventListener('click', (e) => {
    const action = (e.target as Element).closest<HTMLElement>('[data-tc]')?.dataset.tc;
    if (action === 'emote') openAtPlayer();
    else if (action === 'jump') scene.touchJump();
    else if (action === 'sit') scene.touchSit();
  });

  // --- What is possible now ---
  let shown = '';
  window.setInterval(() => {
    const locked = scene.isSeatLocked();
    const down = scene.player.stateMachine.isSeated || scene.player.stateMachine.isOnFloor;
    const hidden = scene.judgmentScene.isActive() || (locked && scene.isPlayerGhost());
    const now = `${locked}${down}${hidden}`;
    if (now === shown) return;
    shown = now;
    pad.classList.toggle('locked', locked);
    placeButtons();
    pad.hidden = hidden;
    sitBtn.textContent = down ? 'Đứng' : 'Ngồi';
    if (locked && finger !== null) release();
    if (hidden) closeRing();
  }, 150);
}
