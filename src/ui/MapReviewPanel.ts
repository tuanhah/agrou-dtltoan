import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import {
  ENVIRONMENT_ASSET_CATALOG,
  EnvironmentAssetCategory,
  getEnvironmentAssetsByCategory,
} from '@/world/EnvironmentAssetCatalog';
import { TimeOfDayPhase, WORLD_MAP_DESCRIPTORS, WorldMapId } from '@/world/EnvironmentLayers';
import { JUDGMENT_MANIFEST, resolveJudgmentGender } from '@/werewolf/JudgmentRuntime';
import { SpiritSpectatorGuard } from '@/world/SpiritSpectatorGuard';
import { mapLayers, MapLayer } from '@/world/WorldEnvironmentManager';

const MAP_LIST: WorldMapId[] = [
  'classic',
  'lobby',
  'village_day',
  'village_night',
  'village_dawn',
  'judgment_plaza',
  'spirit_forest',
  'victory_villager',
  'victory_werewolf',
  'victory_neutral',
];

const GALLERY_CATEGORIES: Array<{ id: EnvironmentAssetCategory; label: string }> = [
  { id: 'nature', label: 'Nature (20)' },
  { id: 'buildings', label: 'Buildings (15)' },
  { id: 'campfire', label: 'Campfire (10)' },
  { id: 'role_equipment', label: 'Role Equip (15)' },
  { id: 'effects', label: 'Effects (10)' },
];

/**
 * Developer-only Map Review, Lighting/Weather Controller, 70-Asset Gallery,
 * Cinematic Transition Tester, and Original-vs-Upgraded Comparison Panel.
 */
export function mountMapReviewPanel(
  root: HTMLElement,
  scene: CharacterPlayground,
): { open: () => void; close: () => void; isAllowed: boolean } {
  if (!import.meta.env.DEV) {
    return { open: () => {}, close: () => {}, isAllowed: false };
  }

  let activeTab: 'maps' | 'gallery' | 'compare' = 'maps';
  let activeGalleryCat: EnvironmentAssetCategory = 'nature';
  let debugCollisions = false;
  let debugSeats = false;
  let perfTimer: number | null = null;

  const modal = document.createElement('div');
  modal.className = 'ww-map-drawer hidden';
  modal.id = 'ww-map-review-drawer';
  root.appendChild(modal);

  const render = () => {
    const curMap = scene.getCurrentWorldMap();
    const curDesc = WORLD_MAP_DESCRIPTORS[curMap];
    const w = scene.worldEnv.weather;
    const dn = scene.worldEnv.dayNight;

    modal.innerHTML = `
      <div class="ww-dev-header">
        <div>
          <strong>Map inspector</strong>
          <span class="badge" id="mr-perf-badge">FPS: -- · Objects: ${scene.worldEnv.getActiveObjectCount()} · Map layers: ${mapLayers.length}</span>
        </div>
        <div class="btn-row">
          <a href="/docs/map-review/" target="_blank" class="btn-mini highlight" style="text-decoration:none;">Map Review Page ↗</a>
          <button type="button" class="btn-mini ${activeTab === 'maps' ? 'highlight' : ''}" data-mr-tab="maps">Maps & Atmosphere</button>
          <button type="button" class="btn-mini ${activeTab === 'gallery' ? 'highlight' : ''}" data-mr-tab="gallery">Asset Gallery (${ENVIRONMENT_ASSET_CATALOG.length})</button>
          <button type="button" class="btn-mini ${activeTab === 'compare' ? 'highlight' : ''}" data-mr-tab="compare">Compare</button>
          <button type="button" class="btn danger" id="mr-close">Close ✕</button>
        </div>
      </div>

      ${
        activeTab === 'maps'
          ? `
        <div class="mr-map-strip">
          ${MAP_LIST.map((id) => {
            const d = WORLD_MAP_DESCRIPTORS[id];
            return `<button type="button" class="btn mr-map-btn ${id === curMap ? 'active' : ''}" data-mr-map="${id}">
              <small>${d.code}</small>
              <span>${d.name}</span>
            </button>`;
          }).join('')}
        </div>
        <div class="mr-subtitle">${curDesc.code}: <strong>${curDesc.name}</strong> — ${curDesc.subtitle}</div>

        <div class="mr-layer-list">
          ${mapLayers.map((id) => `<label><input type="checkbox" data-map-layer="${id}" ${scene.worldEnv.isLayerVisible(id) ? 'checked' : ''}> ${id}</label>`).join('')}
          <label><input type="checkbox" id="mr-motion" ${scene.worldEnv.animationsEnabled ? 'checked' : ''}> Animate</label>
          <label><input type="checkbox" id="mr-lights" ${scene.worldEnv.lightingEnabled ? 'checked' : ''}> Time lighting</label>
        </div>
        <div class="ww-dev-grid">
          <div class="ww-dev-box">
            <span class="section-title">Smooth Day / Night Transition</span>
            <div class="btn-row">
              ${(['day', 'sunset', 'night', 'dawn'] as TimeOfDayPhase[])
                .map(
                  (ph) =>
                    `<button type="button" class="btn ${dn.getPhase() === ph ? 'active' : ''}" data-mr-phase="${ph}">${ph.toUpperCase()}</button>`,
                )
                .join('')}
            </div>
            <label class="mr-slider">Ambient: <input type="range" id="mr-amb" min="0" max="100" value="${Math.round(dn.ambientScale * 100)}" /></label>
            <label class="mr-slider">Campfire: <input type="range" id="mr-fire" min="0" max="180" value="${Math.round(dn.campfireScale * 100)}" /></label>
            <label class="mr-slider">Fog: <input type="range" id="mr-fog" min="0" max="180" value="${Math.round(dn.fogScale * 100)}" /></label>
          </div>

          <div class="ww-dev-box">
            <span class="section-title">Weather & Atmosphere Toggles</span>
            <div class="mr-checks">
              <label><input type="checkbox" data-mr-w="fog" ${w.fog ? 'checked' : ''} /> Forest Fog</label>
              <label><input type="checkbox" data-mr-w="clouds" ${w.clouds ? 'checked' : ''} /> Sky Clouds</label>
              <label><input type="checkbox" data-mr-w="rain" ${w.rain ? 'checked' : ''} /> Rain</label>
              <label><input type="checkbox" data-mr-w="windLeaves" ${w.windLeaves ? 'checked' : ''} /> Wind & Leaves</label>
              <label><input type="checkbox" data-mr-w="fireflies" ${w.fireflies ? 'checked' : ''} /> Fireflies</label>
              <label><input type="checkbox" data-mr-w="sunRays" ${w.sunRays ? 'checked' : ''} /> Sunlight Rays</label>
            </div>
            <div class="btn-row" style="margin-top:6px;">
              <button type="button" class="btn ${debugCollisions ? 'active' : ''}" id="mr-dbg-col">Collisions</button>
              <button type="button" class="btn ${debugSeats ? 'active' : ''}" id="mr-dbg-seat">12 Seats</button>
              <button type="button" class="btn" id="mr-cam-reset">Reset Cam</button>
            </div>
          </div>

          <div class="ww-dev-box">
            <span class="section-title">Cinematics & Spectator Check</span>
            <div class="btn-row" style="flex-direction:column;gap:5px;">
              <button type="button" class="btn select-btn" id="mr-cin-dawn">🌅 Preview Dawn Spirit Reveal</button>
              <button type="button" class="btn" id="mr-cin-judge">⚖️ Preview Judgment Platform Sequence</button>
              <button type="button" class="btn" id="mr-cin-spec">👻 Test Spirit Forest Isolation</button>
              <button type="button" class="btn accent" id="mr-spawn-12">Seat all 12 players</button>
              <button type="button" class="btn" id="mr-clear-12">Return to free movement</button>
            </div>
          </div>
        </div>
        <div id="mr-status" class="ww-dev-secrecy">Green markers show stool tops, feet and exits. Red outlines show footprints and the walkable boundary.</div>
      `
          : activeTab === 'gallery'
            ? `
        <div class="ww-state-toolbar">
          ${GALLERY_CATEGORIES.map(
            (c) =>
              `<button type="button" class="btn-mini ${activeGalleryCat === c.id ? 'highlight' : ''}" data-mr-cat="${c.id}">${c.label}</button>`,
          ).join('')}
        </div>
        <div class="mr-gallery-grid">
          ${getEnvironmentAssetsByCategory(activeGalleryCat)
            .map(
              (a) => `
              <div class="mr-asset-card" title="${a.path}">
                <div class="mr-asset-thumb">
                  <img src="${a.path}" alt="${a.name}" loading="lazy" />
                </div>
                <strong>${a.name}</strong>
                <small>${a.width}×${a.height} · ${a.id}.png</small>
              </div>
            `,
            )
            .join('')}
        </div>
      `
            : `
        <div class="mr-compare-grid">
          <div class="mr-compare-card">
            <h3>Before: Original Classic Room</h3>
            <ul>
              <li>Single flat procedural indoor brown plank room</li>
              <li>Basic Graphics primitives for table & chairs</li>
              <li>No Day / Sunset / Night / Dawn lighting cycle</li>
              <li>No exterior forest, river, cottages, bridges, or weather</li>
              <li>No Judgment Plaza, Spirit Forest, or Victory arenas</li>
            </ul>
            <button type="button" class="btn" data-mr-map="classic">Load Original Room Live</button>
          </div>
          <div class="mr-compare-card upgraded">
            <h3>After: Upgraded 7-Map Medieval Forest World</h3>
            <ul>
              <li>7 distinct cohesive environments (Lobby Tavern, Day/Night/Dawn Village, Judgment Plaza, Spirit Forest, 3 Victory Themes)</li>
              <li>70 organized transparent PNG assets (including AI-illustrated 2D cartoon cottages, tavern, trees, campfire, bridges, wells, spirit realm)</li>
              <li>Depth sorting at ground anchors and separate bridge rail occlusion</li>
              <li>Smooth Day → Sunset → Night → Dawn lighting, glowing windows, weather & procedural ambient soundscape</li>
              <li>Symbolic Dawn spirit reveal, Judgment Plaza walk+camera focus, & Spirit Forest spectator isolation</li>
            </ul>
            <div class="btn-row">
              <button type="button" class="btn select-btn" data-mr-map="village_day">Load Day Village</button>
              <button type="button" class="btn" data-mr-map="village_night">Load Night Village</button>
              <button type="button" class="btn" data-mr-map="lobby">Load Tavern Lobby</button>
            </div>
          </div>
        </div>
      `
      }
    `;

    modal.querySelector('#mr-close')?.addEventListener('click', close);
    modal.querySelectorAll('[data-mr-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.getAttribute('data-mr-tab') as typeof activeTab;
        render();
      });
    });

    modal.querySelectorAll('[data-mr-map]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-mr-map') as WorldMapId;
        scene.setWorldMap(id);
        render();
      });
    });

    modal.querySelectorAll<HTMLInputElement>('[data-map-layer]').forEach((input) => {
      input.onchange = () =>
        scene.worldEnv.setLayerVisible(input.dataset.mapLayer as MapLayer, input.checked);
    });
    modal
      .querySelector('#mr-motion')
      ?.addEventListener('change', (e) =>
        scene.worldEnv.setAnimationsEnabled((e.target as HTMLInputElement).checked),
      );
    modal
      .querySelector('#mr-lights')
      ?.addEventListener('change', (e) =>
        scene.worldEnv.setLightingEnabled((e.target as HTMLInputElement).checked),
      );
    modal.querySelectorAll('[data-mr-phase]').forEach((b) => {
      b.addEventListener('click', () => {
        const ph = b.getAttribute('data-mr-phase') as TimeOfDayPhase;
        scene.worldEnv.transitionTimeOfDay(ph, 1200);
        render();
      });
    });

    modal.querySelectorAll('[data-mr-cat]').forEach((b) => {
      b.addEventListener('click', () => {
        activeGalleryCat = b.getAttribute('data-mr-cat') as EnvironmentAssetCategory;
        render();
      });
    });

    modal.querySelector('#mr-amb')?.addEventListener('input', (e) => {
      scene.worldEnv.dayNight.ambientScale = Number((e.target as HTMLInputElement).value) / 100;
    });
    modal.querySelector('#mr-fire')?.addEventListener('input', (e) => {
      scene.worldEnv.dayNight.campfireScale = Number((e.target as HTMLInputElement).value) / 100;
    });
    modal.querySelector('#mr-fog')?.addEventListener('input', (e) => {
      scene.worldEnv.dayNight.fogScale = Number((e.target as HTMLInputElement).value) / 100;
    });

    modal.querySelectorAll('[data-mr-w]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const key = el.getAttribute('data-mr-w') as keyof typeof w;
        scene.worldEnv.setWeather({ [key]: (e.target as HTMLInputElement).checked });
      });
    });

    modal.querySelector('#mr-dbg-col')?.addEventListener('click', () => {
      debugCollisions = !debugCollisions;
      scene.worldEnv.setDebugVisualization({ collisions: debugCollisions });
      render();
    });

    modal.querySelector('#mr-dbg-seat')?.addEventListener('click', () => {
      debugSeats = !debugSeats;
      scene.worldEnv.setDebugVisualization({ seats: debugSeats });
      render();
    });

    modal.querySelector('#mr-cam-reset')?.addEventListener('click', () => {
      scene.resetWorldCamera();
    });

    const statusEl = modal.querySelector('#mr-status') as HTMLElement | null;

    modal.querySelector('#mr-cin-dawn')?.addEventListener('click', () => {
      scene.setWorldMap('village_dawn');
      scene.worldEnv.playDawnEliminationReveal(
        scene.player,
        '🌅 Bình minh lên — Một dân làng đã ngã xuống đêm qua...',
      );
      close();
      if (statusEl)
        statusEl.textContent =
          '🌅 Playing Map 04 Dawn symbolic non-graphic elimination reveal (attacker & hidden role stay secret).';
    });

    modal.querySelector('#mr-cin-judge')?.addEventListener('click', () => {
      scene.setWorldMap('judgment_plaza');
      const actors = scene.getRolePreviewActors();
      const target = actors[1] ?? scene.player;
      const now = Date.now();
      const gender = resolveJudgmentGender(target.characterId, target.getAppearanceId(), 'female');
      scene.judgmentScene.handleServerEvent(
        {
          eventId: `dev_map_review_judgment_${now}`,
          sequenceNo: now,
          matchId: 'dev_preview',
          roundNumber: 1,
          sourcePhase: 'DAY_VOTE',
          nextPhase: 'NIGHT',
          outcome: 'eliminated',
          eliminated: [
            {
              playerId: target.playerId,
              displayName: target.displayName,
              gender,
              finalVoteCount: 4,
              revealedRoleId: null,
              outcomeTextVi: `${target.displayName} đã bị loại khỏi làng`,
              order: 0,
            },
          ],
          summaryTextVi: `${target.displayName} đã bị loại khỏi làng.`,
          issuedAtMs: now,
          expiresAtMs: now + JUDGMENT_MANIFEST.durationMs + 2000,
          durationMs: JUDGMENT_MANIFEST.durationMs,
        },
        { viewerId: scene.player.playerId, isDevPreview: true },
        now
      );
      close();
      if (statusEl)
        statusEl.textContent =
          '⚖️ Playing DTL Judgment Instant V3 (instant cut to stage, uniformed guards, symbolic lift, spirit dissolve & live memorial grave).';
    });

    modal.querySelector('#mr-cin-spec')?.addEventListener('click', () => {
      scene.setWorldMap('spirit_forest');
      const guard = new SpiritSpectatorGuard();
      const ghost = { playerId: 'ghost_1', isAlive: false };
      const living = { playerId: 'alive_1', isAlive: true };
      guard.postMessage(ghost, 'Ghost Player', 'Secret clue from Spirit Forest!', 'spirit_forest');
      const leaked = guard.getVisibleMessagesFor(living).length;
      if (statusEl) {
        statusEl.textContent = `👻 Spirit Forest active — Spectator isolation verified: ${leaked} messages leaked to living players.`;
      }
    });

    modal.querySelector('#mr-clear-12')?.addEventListener('click', () => {
      scene.populateTwelveSeatedPreview(false);
      close();
    });
    modal.querySelector('#mr-spawn-12')?.addEventListener('click', () => {
      scene.populateTwelveSeatedPreview(true);
      close();
      if (statusEl)
        statusEl.textContent = '👥 All 12 unique characters seated cleanly on the 12 wooden stools!';
    });
  };

  const open = () => {
    render();
    modal.classList.remove('hidden');
    if (perfTimer === null) {
      perfTimer = window.setInterval(() => {
        const badge = modal.querySelector('#mr-perf-badge');
        if (badge) {
          badge.textContent = `FPS: ${Math.round(scene.game.loop.actualFps)} · Objects: ${scene.worldEnv.getActiveObjectCount()} · Particles: ${scene.worldEnv.getParticleCount()} · Map layers: ${mapLayers.length}`;
        }
      }, 350);
    }
  };

  const close = () => {
    modal.classList.add('hidden');
    if (perfTimer !== null) {
      window.clearInterval(perfTimer);
      perfTimer = null;
    }
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.classList.contains('hidden')) close();
  });

  return { open, close, isAllowed: true };
}
