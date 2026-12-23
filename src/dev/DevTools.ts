import {
  DEFAULT_SPRITE_PAIR_ONLY_MODE,
  getActiveCharacterDefinitions,
} from '@/characters/CharacterRegistry';
import { UNIVERSAL_MODE_ONLY } from '@/characters/UniversalAnimationLibrary';
import { VFXQuality } from '@/effects/ParticleManager';
import { VFXType } from '@/effects/VFXManager';
import { AnimationName, CharacterId } from '@/multiplayer/PlayerState';
import { CharacterPlayground, PlaygroundTelemetry } from '@/scenes/CharacterPlayground';
import { mountCharacterInspector } from '@/ui/CharacterInspector';
import { mountEmoteWheel } from '@/ui/EmoteWheel';
import { mountMaleV3PreviewPanel } from '@/ui/MaleV3PreviewPanel';
import { mountMapReviewPanel } from '@/ui/MapReviewPanel';
import { mountRoleAbilityPreviewPanel } from '@/ui/RoleAbilityPreviewPanel';
import type { WerewolfUI } from '@/ui/RoleCardSystem';
import { mountRoleLabPanel } from '@/ui/RoleLabPanel';
import { mountSignatureGallery } from '@/ui/SignatureGallery';
import { mountRoleDeckDemo } from './RoleDeckDemo';

const ANIMATION_OPTIONS: Array<{ group: string; items: Array<{ id: AnimationName; label: string }> }> = [
  {
    group: 'Werewolf · Body Animation',
    items: [
      { id: 'campfire_sitting', label: 'Sit around the campfire' },
      { id: 'discussing', label: 'Discuss with players' },
      { id: 'voting', label: 'Raise hand and hold vote' },
      { id: 'suspect_point', label: 'Point at a suspected player' },
      { id: 'listening', label: 'Look at the speaker' },
      { id: 'night_sleep', label: 'Sleep through the night' },
      { id: 'waking_up', label: 'Wake and stretch' },
      { id: 'werewolf_prowl', label: 'Werewolf prowl' },
      { id: 'werewolf_howl', label: 'Werewolf howl' },
      { id: 'werewolf_attack', label: 'Werewolf crouch and lunge' },
    ],
  },
  {
    group: 'Football Legends (Q / R / T)',
    items: [
      { id: 'siuuu_celebration', label: 'CR7: SIUUU Celebration' },
      { id: 'skyward_tribute', label: 'M10: Skyward Tribute' },
      { id: 'samba_showtime', label: 'Neymar: Samba Showtime' },
      { id: 'football_freestyle', label: 'Football Freestyle (R)' },
      { id: 'football_shot', label: 'Football Shot (T)' },
    ],
  },
  {
    group: 'Signature Emotes (Q)',
    items: [
      { id: 'energy_charge', label: 'Blaze: Energy Charge' },
      { id: 'streamer_hype', label: 'Streamer: Streamer Hype' },
      { id: 'brilliant_idea', label: 'Nerdy: Brilliant Idea' },
      { id: 'arcane_orb', label: 'Frost: Arcane Orb' },
      { id: 'flower_dance', label: 'Yuna: Flower Dance' },
      { id: 'idol_performance', label: 'Wony: Idol Performance' },
      { id: 'cyber_scan', label: 'Nova: Cyber Scan' },
    ],
  },
  {
    group: 'Locomotion',
    items: [
      { id: 'idle', label: 'Idle' },
      { id: 'breathing', label: 'Breathing' },
      { id: 'blinking', label: 'Blinking' },
      { id: 'walking', label: 'Walking' },
      { id: 'running', label: 'Running' },
      { id: 'jumping', label: 'Jumping' },
      { id: 'landing', label: 'Landing' },
      { id: 'turning', label: 'Turning' },
    ],
  },
  {
    group: 'Interaction',
    items: [
      { id: 'sitting_down', label: 'Sitting Down' },
      { id: 'seated_idle', label: 'Seated Idle' },
      { id: 'standing_up', label: 'Standing Up' },
      { id: 'talking', label: 'Talking' },
      { id: 'playing_cards', label: 'Playing Cards' },
      { id: 'picking_up', label: 'Picking Up' },
      { id: 'waving', label: 'Waving (1)' },
    ],
  },
  {
    group: 'Emotions',
    items: [
      { id: 'happy', label: 'Happy' },
      { id: 'laughing', label: 'Laughing (2)' },
      { id: 'dancing', label: 'Dancing (3)' },
      { id: 'clapping', label: 'Clapping (4)' },
      { id: 'celebrating', label: 'Celebrating (5)' },
      { id: 'angry', label: 'Angry (6)' },
      { id: 'crying', label: 'Crying (7)' },
      { id: 'shocked', label: 'Shocked (8)' },
      { id: 'sleeping', label: 'Sleeping (9)' },
      { id: 'thinking', label: 'Thinking (0)' },
    ],
  },
];

const VFX_OPTIONS: Array<{ id: VFXType; label: string }> = [
  { id: 'spawn_particles', label: '05. Character Spawn VFX' },
  { id: 'celebration_confetti', label: '09. Celebration Confetti' },
  { id: 'floating_hearts', label: '08. Floating Hearts' },
  { id: 'dancing_notes', label: '15. Dancing Notes' },
  { id: 'angry_steam', label: '10. Angry Steam' },
  { id: 'crying_tears', label: '11. Crying Tears' },
  { id: 'surprise_symbol', label: '12. Surprise Symbol (!)' },
  { id: 'thinking_bubble', label: '13. Thinking Bubble' },
  { id: 'sleeping_particles', label: '14. Sleeping Zzz' },
  { id: 'speaking_indicator', label: '07. Speaking Indicator' },
  { id: 'chat_bubble', label: '17. Chat Bubble' },
  { id: 'walking_dust', label: '01. Walking Dust' },
  { id: 'running_dust', label: '02. Running Dust Trail' },
  { id: 'jump_takeoff', label: '03. Jump Takeoff' },
  { id: 'landing_dust', label: '04. Landing Dust' },
  { id: 'selection_ring', label: '06. Selection Ring' },
  { id: 'interaction_highlight', label: '16. Interaction Highlight' },
];

/**
 * Labs, previews and metrics for development. Loaded only by a development build opened with
 * `?dev=1`; the built game does not contain this file.
 */
export function mountDevTools(host: HTMLElement, scene: CharacterPlayground, ui: WerewolfUI): void {
  const allChars = getActiveCharacterDefinitions();
  const initialCharId = scene.player.characterId;
  const initialCharName =
    allChars.find((c) => c.id === initialCharId)?.displayName ?? 'Default Male';
  const charCountLabel = DEFAULT_SPRITE_PAIR_ONLY_MODE
    ? '👤 Male / Female'
    : `Characters (${allChars.length})`;

  const root = document.createElement('div');
  root.id = 'dev-tools';
  host.append(root);
  root.innerHTML = `
    <div class="hud-topbar full-width">
      <div class="hud-brand">
        <span class="dot"></span>
        <strong>DTL</strong>
        <button id="btn-open-roster" class="btn-mini highlight">${charCountLabel}</button>
        <button id="btn-open-werewolf" class="btn-mini highlight" title="Werewolf 14 Role Cards & Match Reveal">🐺 Ma Sói (14)</button>
        <button id="btn-open-role-skills" class="btn-mini highlight" title="Interactive Role Skills, Target Selection & Authoritative SFX/VFX">⚔️ Kỹ Năng Vai</button>
        <button id="btn-open-role-lab" class="btn-mini highlight" title="Role Lab — Kiểm thử 14 vai trò, Đêm 1-4, Sống/Chết & Điều kiện thắng">🧪 Role Lab</button>
        <button id="btn-open-voting-v2" class="btn-mini highlight" title="Anonymous Voting HUD V2 (Wooden Board, Spotlights & Personal Edge Warning)">🗳️ Bỏ Phiếu V2</button>
        <button id="btn-open-maps" class="btn-mini highlight" title="Developer World & 7-Map Review Studio">Maps</button>
        <button id="btn-open-male-v3" class="btn-mini highlight" title="Developer Default Male V3 & Female V1 Approved Sprite Preview">🎞️ Male/Female</button>
        <button id="btn-open-role-vfx" class="btn-mini" title="Developer-only Role Ability Animation & VFX Preview">🎬 Role VFX</button>
        <button id="btn-open-wheel" class="btn-mini">🎭 Wheel (B)</button>
        <button id="btn-open-gallery" class="btn-mini">✨ Effects</button>
        <button id="btn-open-inspector" class="btn-mini">🛠 Lab</button>
        <button id="btn-sound-toggle" class="btn-mini" title="Toggle Cosmetic Sound Effects">🔊 SFX: ON</button>
      </div>
      <div class="hud-metrics">
        <span class="metric">Char: <strong id="hud-char">${initialCharName}</strong></span>
        <span class="metric">FPS: <strong id="hud-fps">--</strong></span>
        <span class="metric">State: <strong id="hud-state">IDLE</strong></span>
        <span class="metric">Anim: <strong id="hud-anim">idle</strong></span>
        <span class="metric">Particles: <strong id="hud-particles">0</strong></span>
        <button id="btn-toggle-panel" class="btn-mini" title="Toggle Controls Panel">Show Panel</button>
      </div>
    </div>

    <aside class="hud-panel hidden" id="hud-panel">
      <div class="panel-section">
        <div class="section-header">
          <span class="section-title">${DEFAULT_SPRITE_PAIR_ONLY_MODE ? 'Select Character (Male / Female)' : `Select Character (${allChars.length})`}</span>
          <button id="btn-open-roster-2" class="link-btn">Gallery ↗</button>
        </div>
        <div class="mini-roster" id="mini-roster">
          ${allChars
            .map(
              (c) => `
              <button class="mini-char-card ${c.id === initialCharId ? 'active' : ''}" data-char="${c.id}" title="${c.displayName} — ${c.tagline}">
                <img src="${c.portraitPath}?v=4" alt="${c.displayName}" />
                <span>${c.displayName.replace('Default ', '')}</span>
              </button>
            `
            )
            .join('')}
        </div>
      </div>

      <div class="panel-section">
        <div class="section-title">${UNIVERSAL_MODE_ONLY ? 'Universal Actions (WASD · Shift · Space · E · 1-7)' : 'Signature Actions (Q / R / T)'}</div>
        <button id="btn-signature" class="btn sig-btn ${UNIVERSAL_MODE_ONLY ? 'hidden' : ''}">✨ Q: Friendly Wave</button>
        <div class="btn-row ${UNIVERSAL_MODE_ONLY ? 'hidden' : ''}" id="football-actions-row" style="margin-top:4px;">
          <button id="btn-freestyle" class="btn">R: Full Stretch</button>
          <button id="btn-shot" class="btn">T: Happy Jump</button>
        </div>
        <div class="btn-row" style="margin-top:4px;">
          <button id="btn-sit" class="btn">Sit / Stand (E)</button>
          <button id="btn-speak" class="btn">Speak (T)</button>
        </div>
        <div class="btn-row" style="margin-top:4px;">
          <button id="btn-stress" class="btn accent">12-Bot Stress: OFF</button>
          <button id="btn-reset" class="btn danger">Reset</button>
        </div>
        <div id="sim-notice" class="sim-notice hidden">
          12 simulated local bots active across all 9 characters (not real connected multiplayer).
        </div>
      </div>

      <div class="panel-section">
        <div class="section-title">VFX Quality</div>
        <div class="btn-row" id="vfx-quality-row">
          <button class="btn q-btn" data-q="LOW">LOW</button>
          <button class="btn q-btn" data-q="MEDIUM">MED</button>
          <button class="btn q-btn active" data-q="HIGH">HIGH</button>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-title">Werewolf Campfire · VFX Off</div>
        <div class="select-row">
          <select id="sel-werewolf-phase" class="select" aria-label="Werewolf animation phase">
            <option value="off">Free movement playground</option>
            <option value="discussion">Discussion · follow speaker</option>
            <option value="vote">Vote · raise hand and point</option>
            <option value="night">Night · sleep until dawn</option>
            <option value="dawn">Dawn · wake and stretch</option>
            <option value="werewolf">Werewolf · nighttime prowl</option>
          </select>
        </div>
        <button id="btn-next-speaker" class="btn" style="margin-top:6px">Next speaker</button>
      </div>

      <div class="panel-section">
        <div class="section-title">Body Animation Selector</div>
        <div class="select-row">
          <select id="sel-anim" class="select">
            ${ANIMATION_OPTIONS.map(
              (g) =>
                `<optgroup label="${g.group}">${g.items
                  .map((i) => `<option value="${i.id}">${i.label}</option>`)
                  .join('')}</optgroup>`
            ).join('')}
          </select>
          <button id="btn-play-anim" class="btn">Play</button>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-title">VFX Selector (18)</div>
        <div class="select-row">
          <select id="sel-vfx" class="select">
            ${VFX_OPTIONS.map((v) => `<option value="${v.id}">${v.label}</option>`).join('')}
          </select>
          <button id="btn-play-vfx" class="btn">Trigger</button>
        </div>
      </div>

      <div class="panel-section">
        <div class="section-title">Multiplayer State Sync</div>
        <pre id="hud-json" class="json-box">{}</pre>
      </div>
    </aside>

    <!-- Character Selection Modal -->
    <div class="roster-modal hidden" id="roster-modal">
      <div class="roster-backdrop" id="roster-backdrop"></div>
      <div class="roster-dialog">
        <div class="roster-header">
          <div>
            <h2>${DEFAULT_SPRITE_PAIR_ONLY_MODE ? 'Character Selection (Male V3 & Female V1)' : `Character Selection (${allChars.length} Characters)`}</h2>
            <p>${DEFAULT_SPRITE_PAIR_ONLY_MODE ? 'Choose between Default Male (V3) and Default Female (V1). Appearance and actions synchronize across multiplayer clients.' : 'Includes Defaults, Originals & Football Legends. Switch live or preview signature emotes.'}</p>
          </div>
          <button id="btn-close-roster" class="btn danger">Close ✕</button>
        </div>
        <div class="roster-grid" id="roster-grid">
          ${allChars
            .map(
              (c) => `
              <div class="char-card ${c.id === initialCharId ? 'selected' : ''}" data-card="${c.id}">
                <div class="char-preview-box" style="--accent: #${c.primaryVfxColor.toString(16).padStart(6, '0')}">
                  <span class="cat-pill ${c.isFootballLegend ? 'football' : ''}">${c.category}</span>
                  <img class="char-portrait-anim" src="${c.portraitPath}?v=4" alt="${c.displayName}" />
                </div>
                <div class="char-info">
                  <strong>${c.displayName}</strong>
                  <span class="char-tagline">${c.tagline}</span>
                  <span class="char-sig-badge">✨ ${c.signatureEmoteLabel}</span>
                </div>
                <div class="char-actions">
                  <button class="btn preview-btn" data-preview="${c.id}">Preview Emote</button>
                  <button class="btn select-btn" data-select="${c.id}">Select</button>
                </div>
              </div>
            `
            )
            .join('')}
        </div>
      </div>
    </div>
  `;

  const elChar = root.querySelector('#hud-char') as HTMLElement;
  root.querySelector('#sel-werewolf-phase')?.addEventListener('change', (ev) => {
    scene.setWerewolfPreviewPhase((ev.target as HTMLSelectElement).value as Parameters<typeof scene.setWerewolfPreviewPhase>[0]);
  });
  root.querySelector('#btn-next-speaker')?.addEventListener('click', (ev) => {
    const director = scene.werewolfDirector;
    if (director) {
      const index = director.players.indexOf(director.speaker!);
      director.setSpeaker(director.players[(index + 1) % director.players.length].playerId);
    }
    (ev.target as HTMLButtonElement).blur();
  });
  const elFps = root.querySelector('#hud-fps') as HTMLElement;
  const elState = root.querySelector('#hud-state') as HTMLElement;
  const elAnim = root.querySelector('#hud-anim') as HTMLElement;
  const elParticles = root.querySelector('#hud-particles') as HTMLElement;
  const elJson = root.querySelector('#hud-json') as HTMLElement;
  const elSimNotice = root.querySelector('#sim-notice') as HTMLElement;

  const btnSignature = root.querySelector('#btn-signature') as HTMLButtonElement;
  const footballRow = root.querySelector('#football-actions-row') as HTMLElement;
  const btnFreestyle = root.querySelector('#btn-freestyle') as HTMLButtonElement;
  const btnShot = root.querySelector('#btn-shot') as HTMLButtonElement;
  const btnSit = root.querySelector('#btn-sit') as HTMLButtonElement;
  const btnSpeak = root.querySelector('#btn-speak') as HTMLButtonElement;
  const btnStress = root.querySelector('#btn-stress') as HTMLButtonElement;
  const btnReset = root.querySelector('#btn-reset') as HTMLButtonElement;
  const selAnim = root.querySelector('#sel-anim') as HTMLSelectElement;
  const btnPlayAnim = root.querySelector('#btn-play-anim') as HTMLButtonElement;
  const selVfx = root.querySelector('#sel-vfx') as HTMLSelectElement;
  const btnPlayVfx = root.querySelector('#btn-play-vfx') as HTMLButtonElement;
  const btnTogglePanel = root.querySelector('#btn-toggle-panel') as HTMLButtonElement;
  const hudPanel = root.querySelector('#hud-panel') as HTMLElement;
  const hudTopbar = root.querySelector('.hud-topbar') as HTMLElement;

  const rosterModal = root.querySelector('#roster-modal') as HTMLElement;
  const btnOpenRoster = root.querySelector('#btn-open-roster') as HTMLButtonElement;
  const btnOpenRoster2 = root.querySelector('#btn-open-roster-2') as HTMLButtonElement;
  const btnCloseRoster = root.querySelector('#btn-close-roster') as HTMLButtonElement;
  const rosterBackdrop = root.querySelector('#roster-backdrop') as HTMLElement;

  let stressOn = false;
  let panelOpen = false;

  const syncSelectedUI = (id: CharacterId) => {
    root.querySelectorAll('.mini-char-card').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-char') === id);
    });
    root.querySelectorAll('.char-card').forEach((el) => {
      el.classList.toggle('selected', el.getAttribute('data-card') === id);
    });
  };
  window.addEventListener('player-character-changed', (ev) => {
    const detail = (ev as CustomEvent<{ characterId: CharacterId }>).detail;
    if (detail?.characterId) syncSelectedUI(detail.characterId);
  });

  const openRoster = () => rosterModal.classList.remove('hidden');
  const closeRoster = () => rosterModal.classList.add('hidden');

  const inspector = mountCharacterInspector(root, scene, syncSelectedUI);
  const gallery = mountSignatureGallery(root, scene, syncSelectedUI);
  const wheel = mountEmoteWheel(root, scene);
  const roleLab = mountRoleLabPanel(root, scene, ui.engine, {
    skillMenu: ui.skillMenu,
    votingHud: ui.votingHud,
    onSyncAll: ui.syncAll,
  });
  ui.attachDevPanel(roleLab);
  const deck = mountRoleDeckDemo(root, scene, ui.engine, ui.skillMenu, ui.syncAll);
  const mapReviewPanel = mountMapReviewPanel(root, scene);
  const maleV3Panel = mountMaleV3PreviewPanel(root, scene);
  const rolePreviewPanel = mountRoleAbilityPreviewPanel(root, scene);
  const btnOpenWerewolf = root.querySelector('#btn-open-werewolf') as HTMLButtonElement;
  const btnOpenRoleSkills = root.querySelector('#btn-open-role-skills') as HTMLButtonElement;
  const btnOpenRoleLab = root.querySelector('#btn-open-role-lab') as HTMLButtonElement;
  const btnOpenVotingV2 = root.querySelector('#btn-open-voting-v2') as HTMLButtonElement;
  const btnOpenMaps = root.querySelector('#btn-open-maps') as HTMLButtonElement | null;
  const btnOpenMaleV3 = root.querySelector('#btn-open-male-v3') as HTMLButtonElement | null;
  const btnOpenRoleVfx = root.querySelector('#btn-open-role-vfx') as HTMLButtonElement | null;
  const btnOpenInspector = root.querySelector('#btn-open-inspector') as HTMLButtonElement;
  const btnOpenGallery = root.querySelector('#btn-open-gallery') as HTMLButtonElement;
  const btnOpenWheel = root.querySelector('#btn-open-wheel') as HTMLButtonElement;
  const btnSoundToggle = root.querySelector('#btn-sound-toggle') as HTMLButtonElement;
  btnOpenWerewolf.addEventListener('click', () => {
    deck.openDeck();
    btnOpenWerewolf.blur();
  });
  btnOpenRoleSkills.addEventListener('click', () => {
    if (!ui.skillMenu.isOpen()) {
      ui.skillMenu.startInteractiveDemoMatch('witch');
    } else {
      ui.skillMenu.refresh();
    }
    btnOpenRoleSkills.blur();
  });
  btnOpenRoleLab.addEventListener('click', () => {
    roleLab.toggle();
    btnOpenRoleLab.blur();
  });
  btnOpenVotingV2.addEventListener('click', () => {
    roleLab.close();
    ui.votingHud.startAnonymousVoteShowcase();
    btnOpenVotingV2.blur();
  });
  btnOpenMaps?.addEventListener('click', () => {
    mapReviewPanel.open();
    btnOpenMaps.blur();
  });
  btnOpenMaleV3?.addEventListener('click', () => {
    maleV3Panel.open();
    btnOpenMaleV3.blur();
  });
  btnOpenRoleVfx?.addEventListener('click', () => {
    rolePreviewPanel.open();
    btnOpenRoleVfx.blur();
  });

  btnOpenWheel.addEventListener('click', () => {
    wheel.toggle();
    btnOpenWheel.blur();
  });

  btnOpenInspector.addEventListener('click', () => {
    inspector.open();
    btnOpenInspector.blur();
  });
  btnOpenGallery.addEventListener('click', () => {
    gallery.open();
    btnOpenGallery.blur();
  });
  btnSoundToggle.addEventListener('click', () => {
    const muted = scene.toggleCosmeticSound();
    btnSoundToggle.textContent = muted ? '🔇 SFX: OFF' : '🔊 SFX: ON';
    btnSoundToggle.blur();
  });

  btnOpenRoster.addEventListener('click', () => {
    openRoster();
    btnOpenRoster.blur();
  });
  btnOpenRoster2.addEventListener('click', () => {
    openRoster();
    btnOpenRoster2.blur();
  });
  btnCloseRoster.addEventListener('click', closeRoster);
  rosterBackdrop.addEventListener('click', closeRoster);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeRoster();
  });

  // Mini roster quick selection
  root.querySelectorAll('.mini-char-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-char') as CharacterId;
      scene.selectCharacter(id);
      syncSelectedUI(id);
      (btn as HTMLElement).blur();
    });
  });

  // Full roster Select & Preview Emote buttons
  root.querySelectorAll('.select-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-select') as CharacterId;
      scene.selectCharacter(id);
      syncSelectedUI(id);
      closeRoster();
      (btn as HTMLElement).blur();
    });
  });

  root.querySelectorAll('.preview-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-preview') as CharacterId;
      scene.previewCharacterSignatureEmote(id);
      syncSelectedUI(id);
      closeRoster();
      (btn as HTMLElement).blur();
    });
  });

  // Signature emote triggers
  const triggerSig = () => scene.triggerPlayerSignatureEmote();
  btnSignature.addEventListener('click', () => {
    triggerSig();
    btnSignature.blur();
  });
  btnFreestyle.addEventListener('click', () => {
    scene.player.triggerFootballFreestyle(true);
    btnFreestyle.blur();
  });
  btnShot.addEventListener('click', () => {
    scene.player.triggerFootballShot(true);
    btnShot.blur();
  });
  // VFX Quality buttons
  root.querySelectorAll('.q-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = btn.getAttribute('data-q') as VFXQuality;
      scene.setVFXQuality(q);
      root.querySelectorAll('.q-btn').forEach((b) => b.classList.toggle('active', b === btn));
      (btn as HTMLElement).blur();
    });
  });

  btnTogglePanel.addEventListener('click', () => {
    panelOpen = !panelOpen;
    hudPanel.classList.toggle('hidden', !panelOpen);
    hudTopbar.classList.toggle('full-width', !panelOpen);
    btnTogglePanel.textContent = panelOpen ? 'Hide Panel' : 'Show Panel';
    btnTogglePanel.blur();
  });

  btnSit.addEventListener('click', () => {
    scene.togglePlayerSit();
    btnSit.blur();
  });

  btnSpeak.addEventListener('click', () => {
    scene.togglePlayerSpeaking();
    btnSpeak.blur();
  });

  btnStress.addEventListener('click', () => {
    stressOn = !stressOn;
    scene.setStressTestMode(stressOn);
    btnStress.textContent = `12-Bot Stress: ${stressOn ? 'ON' : 'OFF'}`;
    btnStress.classList.toggle('active', stressOn);
    elSimNotice.classList.toggle('hidden', !stressOn);
    btnStress.blur();
  });

  btnReset.addEventListener('click', () => {
    scene.resetPlayer();
    btnReset.blur();
  });

  btnPlayAnim.addEventListener('click', () => {
    scene.triggerPlayerAnimation(selAnim.value as AnimationName);
    btnPlayAnim.blur();
  });

  selAnim.addEventListener('change', () => {
    scene.triggerPlayerAnimation(selAnim.value as AnimationName);
    selAnim.blur();
  });

  btnPlayVfx.addEventListener('click', () => {
    scene.triggerPlayerVFX(selVfx.value as VFXType);
    btnPlayVfx.blur();
  });

  scene.setTelemetryListener((t: PlaygroundTelemetry) => {
    elChar.textContent = t.characterName;
    elFps.textContent = String(t.fps);
    elState.textContent = t.state;
    elAnim.textContent = t.animation;
    elParticles.textContent = `${t.activeParticles}/${t.poolSize}`;
    btnSpeak.classList.toggle('active', t.isSpeaking);

    const cd = t.emoteCooldownMs > 0 ? ` (${(t.emoteCooldownMs / 1000).toFixed(1)}s)` : '';
    btnSignature.textContent = `✨ Q: ${t.signatureEmoteLabel}${cd}`;
    btnSignature.disabled = t.emoteCooldownMs > 0;
    const activeDef = allChars.find((c) => c.id === t.characterId);
    if (activeDef) {
      btnFreestyle.textContent = `R: ${activeDef.secondaryActionLabel}`;
      btnShot.textContent = `T: ${activeDef.tertiaryActionLabel}`;
    }

    const {
      playerId,
      characterId,
      appearanceId,
      x,
      y,
      direction,
      animation,
      isSitting,
      isOnFloor,
      seatId,
      isSpeaking,
      emote,
      emoteStartTimestamp,
      actionStartTimestamp,
      targetPlayerId,
    } = t.playerSnapshot;
    elJson.textContent = JSON.stringify(
      {
        playerId,
        characterId,
        appearanceId,
        x,
        y,
        direction,
        animation,
        isSitting,
        isOnFloor,
        seatId,
        isSpeaking,
        emote,
        emoteStartTimestamp,
        actionStartTimestamp,
        targetPlayerId,
      },
      null,
      2
    );
  });
}
