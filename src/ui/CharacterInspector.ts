import { ANIMATION_CATALOG, getCatalogByCategory } from '@/characters/AnimationCatalog';
import { getActiveCharacterDefinitions } from '@/characters/CharacterRegistry';
import { EmoteDispatcher } from '@/characters/EmoteDispatcher';
import { UNIVERSAL_EMOTE_LIST, UniversalSlotKey } from '@/characters/UniversalAnimationLibrary';
import { AnimationCategory, AnimationName, CharacterId, Direction8 } from '@/multiplayer/PlayerState';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';

const DIRECTIONS: Direction8[] = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
];

const CATEGORIES: Array<AnimationCategory | 'All'> = [
  'All',
  'Locomotion',
  'Sitting & Resting',
  'Acrobatic',
  'Gestures',
  'Emotions',
  'Board Game',
  'Social',
  'Signature',
];

/**
 * Upgraded Character Animation Lab & Inspector:
 * - All 12 character previews with ground-line alignment markers
 * - Animation category filters across all 80+ poses
 * - Play / Pause / Slow-Motion (0.25x, 0.5x, 1x, 1.5x) / Frame Step (+33ms)
 * - Transition Tester (chains Animation A -> Animation B -> IDLE smoothly)
 * - Live Debug Overlays (ground anchor, collision circle, pivots, bounds) & Layer Visibility
 */
export function mountCharacterInspector(
  container: HTMLElement,
  scene: CharacterPlayground,
  onCharacterSelected: (id: CharacterId) => void
): { open: () => void; close: () => void } {
  const allChars = getActiveCharacterDefinitions();

  const modal = document.createElement('div');
  modal.className = 'inspector-drawer hidden';
  modal.id = 'inspector-drawer';
  modal.innerHTML = `
    <div class="inspector-header">
      <div>
        <strong>🛠 Character Animation Lab (12 Characters)</strong>
        <span class="badge">Slow-Mo · Transitions · Pivots · Alignment</span>
      </div>
      <button id="insp-close" class="btn danger">Close ✕</button>
    </div>

    <div class="inspector-body">
      <div class="insp-section">
        <div class="section-title">Side-by-Side Full-Body Preview (All 12 Characters — Ground Line y=241)</div>
        <div class="insp-strip">
          ${allChars
            .map(
              (c) => `
              <button class="insp-thumb" data-insp-char="${c.id}" title="Inspect ${c.displayName}">
                <div class="insp-thumb-stage">
                  <img src="${c.viewsBasePath}/south.png?v=4" alt="${c.displayName}" />
                  <div class="insp-ground-line"></div>
                </div>
                <span>${c.displayName.replace('Default ', '')}</span>
                <small>${c.category === 'Football Legends' ? '⚽ #' + c.jerseyNumber : c.hasFourViews ? '4-View' : 'Front+Flip'}</small>
              </button>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="insp-grid">
        <div class="insp-section">
          <div class="section-title">Animation Lab & Slow-Motion Playback</div>
          <div class="select-row" style="margin-bottom:5px;">
            <select id="insp-cat" class="select">
              ${CATEGORIES.map((cat) => `<option value="${cat}">Category: ${cat}</option>`).join('')}
            </select>
          </div>
          <div class="select-row">
            <select id="insp-anim" class="select">
              ${ANIMATION_CATALOG.map((a) => `<option value="${a.id}">${a.icon} ${a.label}</option>`).join('')}
            </select>
            <button id="insp-play-anim" class="btn select-btn">Play</button>
          </div>
          <div class="btn-row" style="margin-top:6px;">
            <button id="insp-pause" class="btn">⏸ Pause</button>
            <button id="insp-step" class="btn">⏭ +33ms</button>
            <button class="btn spd-btn" data-spd="0.25">0.25x</button>
            <button class="btn spd-btn" data-spd="0.5">0.5x</button>
            <button class="btn spd-btn active" data-spd="1">1x</button>
          </div>
          <div class="btn-row" style="margin-top:6px;flex-wrap:wrap;">
            ${UNIVERSAL_EMOTE_LIST.map(
              (u) => `<button class="btn" data-insp-slot="${u.slot}" title="${u.label} (${u.slot})">${u.slot} ${u.icon}</button>`
            ).join('')}
          </div>
        </div>

        <div class="insp-section">
          <div class="section-title">Direction (8-Way) & Transition Tester</div>
          <div class="insp-dir-grid">
            ${DIRECTIONS.map(
              (d) => `<button class="btn insp-dir-btn" data-dir="${d}">${d.replace('-', ' ').toUpperCase()}</button>`
            ).join('')}
          </div>
          <div class="btn-row" style="margin-top:6px;">
            <button id="insp-test-trans" class="btn sig-btn">Test: Roll → Happy Jump → Idle</button>
            <button id="insp-test-sit" class="btn">Test: Cross-Leg → Stand Up</button>
          </div>
        </div>

        <div class="insp-section">
          <div class="section-title">Live Debug Overlays</div>
          <div class="insp-checks">
            <label><input type="checkbox" id="dbg-anchor" /> Ground Anchor (0,0)</label>
            <label><input type="checkbox" id="dbg-collision" /> Collision Radius</label>
            <label><input type="checkbox" id="dbg-joints" /> Live Skeleton / Foot Contacts</label>
            <label><input type="checkbox" id="dbg-bounds" /> Bounding Box</label>
          </div>
        </div>

        <div class="insp-section">
          <div class="section-title">Layer Visibility & VFX Test</div>
          <div class="insp-checks">
            <label><input type="checkbox" id="vis-shadow" checked /> Ground Shadow</label>
            <label><input type="checkbox" id="vis-ring" /> Selection Ring</label>
            <label><input type="checkbox" id="vis-sprite" checked /> Character Sprite</label>
            <label><input type="checkbox" id="vis-ui" checked /> Overhead UI</label>
          </div>
          <div class="btn-row" style="margin-top:6px;">
            <button id="insp-vfx-toggle" class="btn">VFX: OFF (Body Only)</button>
            <button id="insp-replay" class="btn">↻ Replay</button>
            <button id="insp-stress-12" class="btn accent">12-Char Test</button>
            <button id="insp-vfx-clear" class="btn danger">Clear</button>
          </div>
        </div>
      </div>

      <div class="insp-section" id="insp-sheets-section">
        <div class="section-title">Articulated Body & Animation Event Markers</div>
        <div id="insp-event-log" class="sheet-missing">Last Event Marker: <strong>(play an animation to inspect markers like head_contact, clap_contact, trophy_lift)</strong></div>
        <div id="insp-sheets-container" class="sheets-preview-list"></div>
      </div>
    </div>
  `;

  container.appendChild(modal);

  const sheetsContainer = modal.querySelector('#insp-sheets-container') as HTMLElement;
  const eventLog = modal.querySelector('#insp-event-log') as HTMLElement;
  scene.player.animator.onAnimationEvent((ev) => {
    eventLog.innerHTML = `Last Event Marker: <strong>[${ev.timeSec.toFixed(2)}s] ${ev.event}</strong> (${ev.animation})`;
  });
  const renderSpriteSheetPreview = (charId: CharacterId) => {
    const body = scene.player.getRenderedBody();
    sheetsContainer.innerHTML = `<div class="sheet-missing"><strong>${charId}</strong> &middot; Drawn puppet with independent limbs and a rigid head.<br>Enable Live Skeleton to inspect the connected shoulders, elbows, spine, hips and knees. Feet are constrained during stance. All characters use this body solver.</div>`;
  };

  const open = () => {
    renderSpriteSheetPreview(scene.player.characterId);
    modal.classList.remove('hidden');
  };
  const close = () => modal.classList.add('hidden');

  modal.querySelector('#insp-close')?.addEventListener('click', close);

  modal.querySelectorAll('[data-insp-char]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-insp-char') as CharacterId;
      scene.selectCharacter(id);
      renderSpriteSheetPreview(id);
      onCharacterSelected(id);
      (btn as HTMLElement).blur();
    });
  });

  modal.querySelectorAll('[data-dir]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.getAttribute('data-dir') as Direction8;
      scene.player.setDirection(dir);
      (btn as HTMLElement).blur();
    });
  });

  const selCat = modal.querySelector('#insp-cat') as HTMLSelectElement;
  const selAnim = modal.querySelector('#insp-anim') as HTMLSelectElement;
  const btnPause = modal.querySelector('#insp-pause') as HTMLButtonElement;

  selCat.addEventListener('change', () => {
    const entries = getCatalogByCategory(selCat.value as AnimationCategory | 'All');
    selAnim.innerHTML = entries.map((a) => `<option value="${a.id}">${a.icon} ${a.label}</option>`).join('');
  });

  modal.querySelector('#insp-play-anim')?.addEventListener('click', () => {
    scene.player.animationPaused = false;
    btnPause.textContent = '⏸ Pause';
    scene.triggerPlayerAnimation(selAnim.value as AnimationName);
  });

  modal.querySelectorAll('[data-insp-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slot = btn.getAttribute('data-insp-slot') as UniversalSlotKey;
      scene.player.animationPaused = false;
      btnPause.textContent = '⏸ Pause';
      EmoteDispatcher.dispatchSlot(scene.player, slot, { ignoreCooldown: true });
      (btn as HTMLElement).blur();
    });
  });

  btnPause.addEventListener('click', () => {
    scene.player.animationPaused = !scene.player.animationPaused;
    btnPause.textContent = scene.player.animationPaused ? '▶ Resume' : '⏸ Pause';
    btnPause.blur();
  });

  modal.querySelector('#insp-step')?.addEventListener('click', () => {
    scene.player.animationPaused = true;
    btnPause.textContent = '▶ Resume';
    scene.player.stepAnimationFrame(33.3);
  });

  modal.querySelectorAll('.spd-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const spd = Number(btn.getAttribute('data-spd') ?? '1');
      scene.player.setPlaybackSpeed(spd);
      modal.querySelectorAll('.spd-btn').forEach((b) => b.classList.toggle('active', b === btn));
      (btn as HTMLElement).blur();
    });
  });

  // Transition testers
  modal.querySelector('#insp-test-trans')?.addEventListener('click', () => {
    scene.triggerPlayerAnimation('forward_roll');
    scene.time.delayedCall(1280, () => scene.triggerPlayerAnimation('happy_jump'));
  });
  modal.querySelector('#insp-test-sit')?.addEventListener('click', () => {
    scene.triggerPlayerAnimation('sit_cross_legged');
    scene.time.delayedCall(1600, () => scene.triggerPlayerAnimation('standing_up'));
  });

  const syncDebug = () => {
    scene.player.setDebugOptions({
      showAnchor: (modal.querySelector('#dbg-anchor') as HTMLInputElement).checked,
      showCollision: (modal.querySelector('#dbg-collision') as HTMLInputElement).checked,
      showJoints: (modal.querySelector('#dbg-joints') as HTMLInputElement).checked,
      showBounds: (modal.querySelector('#dbg-bounds') as HTMLInputElement).checked,
    });
  };
  ['#dbg-anchor', '#dbg-collision', '#dbg-joints', '#dbg-bounds'].forEach((id) => {
    modal.querySelector(id)?.addEventListener('change', syncDebug);
  });

  const syncVis = () => {
    scene.player.setLayerVisibility({
      shadow: (modal.querySelector('#vis-shadow') as HTMLInputElement).checked,
      selectionRing: (modal.querySelector('#vis-ring') as HTMLInputElement).checked,
      sprite: (modal.querySelector('#vis-sprite') as HTMLInputElement).checked,
      overheadUI: (modal.querySelector('#vis-ui') as HTMLInputElement).checked,
    });
  };
  ['#vis-shadow', '#vis-ring', '#vis-sprite', '#vis-ui'].forEach((id) => {
    modal.querySelector(id)?.addEventListener('change', syncVis);
  });

  const btnVfxToggle = modal.querySelector('#insp-vfx-toggle') as HTMLButtonElement;
  btnVfxToggle?.addEventListener('click', () => {
    const next = !scene.vfx.vfxEnabled;
    scene.vfx.setVFXEnabled(next);
    btnVfxToggle.textContent = next ? 'VFX: ON' : 'VFX: OFF (Body Only)';
    btnVfxToggle.classList.toggle('active', next);
    btnVfxToggle.blur();
  });
  modal.querySelector('#insp-replay')?.addEventListener('click', () => {
    scene.triggerPlayerAnimation(selAnim.value as AnimationName);
  });
  let labStressOn = false;
  const btnStress12 = modal.querySelector('#insp-stress-12') as HTMLButtonElement;
  btnStress12?.addEventListener('click', () => {
    labStressOn = !labStressOn;
    scene.setStressTestMode(labStressOn);
    btnStress12.classList.toggle('active', labStressOn);
    btnStress12.textContent = labStressOn ? 'Stop 12-Char' : '12-Char Test';
    btnStress12.blur();
  });
  modal.querySelector('#insp-vfx-clear')?.addEventListener('click', () => {
    scene.vfx.clearCharacterEffects(scene.player);
  });

  return { open, close };
}
