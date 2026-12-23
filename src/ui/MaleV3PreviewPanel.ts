import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { JUDGMENT_MANIFEST } from '@/werewolf/JudgmentRuntime';
import {
  POINT_DIRECTIONS,
  POINT_DIRECTION_LABELS_VI,
  PointDirection8,
  PointPosture,
} from '@/characters/PointTargetRuntime';
import {
  getAllFramesForAppearance,
  SPRITE_APPEARANCE_PACKS,
  V3_ANCHOR_X,
  V3_ANCHOR_Y,
  V3_FRAME_HEIGHT,
  V3_FRAME_WIDTH,
  V3Direction4,
  V3HorizontalDirection,
  V3UiActionName,
} from '@/characters/SpriteV3Runtime';
import { CharacterId, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import { isDevToolsEnabled } from '@/dev/devMode';

const POINT_DIR_BUTTONS: Array<{ id: PointDirection8; short: string }> = [
  { id: 'east', short: '→ E' },
  { id: 'southeast', short: '↘ SE' },
  { id: 'south', short: '↓ S' },
  { id: 'southwest', short: '↙ SW' },
  { id: 'west', short: '← W' },
  { id: 'northwest', short: '↖ NW' },
  { id: 'north', short: '↑ N' },
  { id: 'northeast', short: '↗ NE' },
];

const LOCOMOTION_BUTTONS: Array<{ id: V3UiActionName; label: string }> = [
  { id: 'idle', label: 'Đứng (Idle)' },
  { id: 'walk', label: 'Đi (Walk)' },
  { id: 'run', label: 'Chạy (Run)' },
  { id: 'chair', label: 'Ngồi ghế (Chair)' },
  { id: 'floor', label: 'Ngồi sàn (Floor)' },
  { id: 'stand', label: 'Đứng dậy (Stand)' },
  { id: 'jump', label: 'Nhảy (Jump)' },
];

const EMOTE_BUTTONS: Array<{ id: V3UiActionName; label: string }> = [
  { id: 'heart', label: '♥ Bắn tim (Heart)' },
  { id: 'like', label: '👍 Like' },
  { id: 'dislike', label: '👎 Dislike' },
  { id: 'think', label: '💭 Suy nghĩ (Think)' },
  { id: 'point', label: '👉 Chỉ (Point)' },
  { id: 'vote', label: '✋ Giơ tay (Vote)' },
  { id: 'surprised', label: '😮 Bất ngờ (Surprised)' },
];

const FOUR_DIR_ACTIONS = new Set<V3UiActionName>(['idle', 'walk', 'run']);
const TARGET_ACTIONS = new Set<V3UiActionName>(['heart', 'point']);

/**
 * Development-only preview panel for inspecting all 14 approved Default Male V3
 * and Default Female V1 sprite animations directly on live in-game characters
 * with appearance switching, side-by-side parity toggle, direction, speed,
 * pause, restart, repeat, and left/right target controls.
 */
export function mountMaleV3PreviewPanel(
  root: HTMLElement,
  scene: CharacterPlayground
): { open: () => void; close: () => void; isAllowed: boolean } {
  if (!isDevToolsEnabled()) {
    return { open: () => {}, close: () => {}, isAllowed: false };
  }

  let isOpen = false;
  let appearanceId: SpriteAppearanceId =
    scene.player.characterId === 'female' ? 'default-female' : 'default-male';
  let compareBoth = false;
  let action: V3UiActionName = 'run';
  let direction: V3Direction4 = 'east';
  let speed = 1;
  let paused = false;
  let repeat = true;
  let targetSide: V3HorizontalDirection = 'east';
  let pointModeActive = false;
  let pointPosture: PointPosture = 'seated';
  let pointDirection8: PointDirection8 = 'north';
  let pollId: number | null = null;

  const panel = document.createElement('div');
  panel.className = 'ww-map-drawer hidden';
  panel.id = 'male-v3-dev-panel';
  panel.style.left = 'auto';
  panel.style.right = '16px';
  panel.style.top = '64px';
  panel.style.bottom = 'auto';
  panel.style.transform = 'none';
  panel.style.width = '485px';
  panel.style.maxWidth = 'calc(100vw - 32px)';
  panel.style.maxHeight = 'calc(100vh - 84px)';
  panel.style.overflowY = 'auto';
  root.appendChild(panel);

  const syncToLiveCharacter = (restart = false) => {
    if (!isOpen) return;
    const desiredCharId: CharacterId = appearanceId === 'default-female' ? 'female' : 'male';
    if (scene.player.characterId !== desiredCharId) {
      scene.selectCharacter(desiredCharId);
    }

    const previewOpts = {
      active: true,
      action,
      direction,
      speed,
      paused,
      repeat,
      targetSide,
      restart,
      pointTargetOverride: pointModeActive
        ? { posture: pointPosture, direction: pointDirection8 }
        : null,
    };

    const v3 = scene.player.getV3Body();
    v3.setPreviewOverride(previewOpts);

    const partner = scene.setV3ParityPartner(compareBoth, !pointModeActive && TARGET_ACTIONS.has(action));
    if (partner) {
      partner.getV3Body().setPreviewOverride(previewOpts);
    }

    scene.setV3PreviewTargetDummy(!pointModeActive && TARGET_ACTIONS.has(action) ? targetSide : null);
    if (partner && TARGET_ACTIONS.has(action)) {
      partner.lookAtPlayer(null);
    }
  };

  const render = () => {
    const pack = SPRITE_APPEARANCE_PACKS[appearanceId];
    const totalFrames = getAllFramesForAppearance(appearanceId).length;
    const is4Dir = FOUR_DIR_ACTIONS.has(action);
    const needsTarget = TARGET_ACTIONS.has(action);

    panel.innerHTML = `
      <div class="ww-dev-header">
        <div>
          <strong>🎞️ DEV Sprite Preview — ${pack.label}</strong>
          <span class="badge" id="v3-frame-badge">Frame --</span>
        </div>
        <button type="button" class="btn danger" id="v3-close">Close &amp; Resume Game ✕</button>
      </div>

      <div class="btn-row" style="margin-bottom:8px;gap:6px;align-items:center;flex-wrap:wrap;">
        <button type="button" class="btn ${appearanceId === 'default-male' ? 'active' : ''}" data-v3-appearance="default-male">🧑 Default Male V3</button>
        <button type="button" class="btn ${appearanceId === 'default-female' ? 'active' : ''}" data-v3-appearance="default-female">👩 Default Female V1</button>
        <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;margin-left:auto;">
          <input type="checkbox" id="v3-compare-both" ${compareBoth ? 'checked' : ''} /> Side-by-Side Male + Female
        </label>
      </div>

      <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">
        Appearance: <code>${appearanceId}</code> · ${totalFrames} PNG frames (${V3_FRAME_WIDTH}×${V3_FRAME_HEIGHT}, anchor ${V3_ANCHOR_X},${V3_ANCHOR_Y}) ·
        ${is4Dir ? '4-direction native sprites (N/S/E/W)' : '3/4 East/West sprites only (no rotated bitmaps)'}
      </div>

      <div style="margin-bottom:8px;">
        <div class="section-title" style="margin-bottom:4px;">Locomotion &amp; Postures (7)</div>
        <div class="btn-row" style="flex-wrap:wrap;gap:5px;">
          ${LOCOMOTION_BUTTONS.map(
            (b) =>
              `<button type="button" class="btn ${action === b.id ? 'active' : ''}" data-v3-act="${b.id}">${b.label}</button>`
          ).join('')}
        </div>
      </div>

      <div style="margin-bottom:10px;">
        <div class="section-title" style="margin-bottom:4px;">Emotes &amp; Interactions (7)</div>
        <div class="btn-row" style="flex-wrap:wrap;gap:5px;">
          ${EMOTE_BUTTONS.map(
            (b) =>
              `<button type="button" class="btn ${!pointModeActive && action === b.id ? 'active' : ''}" data-v3-act="${b.id}">${b.label}</button>`
          ).join('')}
        </div>
      </div>

      <div style="margin-bottom:10px;padding:8px;border:1px solid rgba(245,211,117,0.32);border-radius:8px;background:rgba(30,41,59,0.55);">
        <div class="section-title" style="margin-bottom:5px;display:flex;justify-content:space-between;align-items:center;">
          <span>🎯 Point Target V1 — 8 Directions (${pointPosture === 'seated' ? 'Seated' : 'Standing'})</span>
          <span style="font-size:11px;color:#fde68a;">${pointModeActive ? POINT_DIRECTION_LABELS_VI[pointDirection8] : 'Off'}</span>
        </div>
        <div class="btn-row" style="gap:5px;margin-bottom:6px;align-items:center;flex-wrap:wrap;">
          <button type="button" class="btn ${pointModeActive && pointPosture === 'seated' ? 'active' : ''}" data-pt-posture="seated">🪑 Seated</button>
          <button type="button" class="btn ${pointModeActive && pointPosture === 'standing' ? 'active' : ''}" data-pt-posture="standing">🧍 Standing</button>
        </div>
        <div class="btn-row" style="flex-wrap:wrap;gap:4px;">
          ${POINT_DIR_BUTTONS.map(
            (d) =>
              `<button type="button" class="btn ${pointModeActive && pointDirection8 === d.id ? 'active' : ''}" data-pt-dir="${d.id}" style="padding:4px 7px;font-size:11px;">${d.short}</button>`
          ).join('')}
        </div>
      </div>

      <div style="margin-bottom:10px;padding:8px;border:1px solid rgba(154,204,223,0.34);border-radius:8px;background:rgba(20,34,42,0.58);">
        <div class="section-title" style="margin-bottom:5px;">⚖️ DEV Judgment Scene V1 Preview (8.8s)</div>
        <div class="btn-row" style="gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn" id="v3-preview-judgment-male">🧑 Phán quyết (Nam)</button>
          <button type="button" class="btn" id="v3-preview-judgment-female">👩 Phán quyết (Nữ)</button>
        </div>
      </div>

      <div class="btn-row" style="flex-wrap:wrap;gap:8px;align-items:center;">
        <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
          Direction:
          <select id="v3-dir" class="select" ${needsTarget ? 'disabled' : ''}>
            <option value="east" ${direction === 'east' ? 'selected' : ''}>→ East</option>
            <option value="west" ${direction === 'west' ? 'selected' : ''}>← West</option>
            <option value="south" ${direction === 'south' ? 'selected' : ''}>↓ South</option>
            <option value="north" ${direction === 'north' ? 'selected' : ''}>↑ North</option>
          </select>
        </label>

        ${
          needsTarget
            ? `<label style="font-size:12px;display:flex;align-items:center;gap:5px;">
                Target:
                <select id="v3-target" class="select">
                  <option value="east" ${targetSide === 'east' ? 'selected' : ''}>Player 2 · Right (East)</option>
                  <option value="west" ${targetSide === 'west' ? 'selected' : ''}>Player 2 · Left (West)</option>
                </select>
              </label>`
            : ''
        }

        <label style="font-size:12px;display:flex;align-items:center;gap:5px;">
          Speed:
          <select id="v3-speed" class="select">
            <option value="0.25" ${speed === 0.25 ? 'selected' : ''}>0.25×</option>
            <option value="0.5" ${speed === 0.5 ? 'selected' : ''}>0.5×</option>
            <option value="1" ${speed === 1 ? 'selected' : ''}>1×</option>
            <option value="1.5" ${speed === 1.5 ? 'selected' : ''}>1.5×</option>
          </select>
        </label>

        <button type="button" class="btn" id="v3-pause">${paused ? '▶ Resume' : '⏸ Pause'}</button>
        <button type="button" class="btn" id="v3-restart">↻ Restart</button>
        <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
          <input type="checkbox" id="v3-repeat" ${repeat ? 'checked' : ''} /> Repeat
        </label>
      </div>
    `;

    panel.querySelector('#v3-close')?.addEventListener('click', close);
    panel.querySelectorAll<HTMLButtonElement>('[data-v3-appearance]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appearanceId = btn.dataset.v3Appearance as SpriteAppearanceId;
        syncToLiveCharacter(true);
        render();
      });
    });
    panel.querySelector('#v3-compare-both')?.addEventListener('change', (e) => {
      compareBoth = (e.target as HTMLInputElement).checked;
      syncToLiveCharacter(true);
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-v3-act]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pointModeActive = false;
        action = btn.dataset.v3Act as V3UiActionName;
        syncToLiveCharacter(true);
        render();
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-pt-posture]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pointModeActive = true;
        pointPosture = btn.dataset.ptPosture as PointPosture;
        syncToLiveCharacter(true);
        render();
      });
    });
    panel.querySelectorAll<HTMLButtonElement>('[data-pt-dir]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = btn.dataset.ptDir as PointDirection8;
        if (POINT_DIRECTIONS.includes(dir)) {
          pointModeActive = true;
          pointDirection8 = dir;
          syncToLiveCharacter(true);
          render();
        }
      });
    });

    const launchJudgmentPreview = (gender: 'male' | 'female') => {
      const now = Date.now();
      const sampleName = gender === 'female' ? 'Chi' : 'Hà';
      scene.judgmentScene.handleServerEvent(
        {
          eventId: `dev_judgment_${gender}_${now}`,
          sequenceNo: now,
          matchId: 'dev_preview',
          roundNumber: 1,
          sourcePhase: 'DAY_VOTE',
          nextPhase: 'NIGHT',
          outcome: 'eliminated',
          eliminated: [
            {
              playerId: `dev_${gender}`,
              displayName: sampleName,
              gender,
              finalVoteCount: 4,
              revealedRoleId: null,
              outcomeTextVi: `${sampleName} đã bị loại khỏi làng`,
              order: 0,
            },
          ],
          summaryTextVi: `${sampleName} đã bị loại khỏi làng.`,
          issuedAtMs: now,
          expiresAtMs: now + JUDGMENT_MANIFEST.durationMs + 2000,
          durationMs: JUDGMENT_MANIFEST.durationMs,
        },
        { viewerId: scene.player.playerId, isDevPreview: true },
        now
      );
    };
    panel.querySelector('#v3-preview-judgment-male')?.addEventListener('click', () => {
      close();
      launchJudgmentPreview('male');
    });
    panel.querySelector('#v3-preview-judgment-female')?.addEventListener('click', () => {
      close();
      launchJudgmentPreview('female');
    });

    panel.querySelector('#v3-dir')?.addEventListener('change', (e) => {
      direction = (e.target as HTMLSelectElement).value as V3Direction4;
      syncToLiveCharacter(true);
    });
    panel.querySelector('#v3-target')?.addEventListener('change', (e) => {
      targetSide = (e.target as HTMLSelectElement).value as V3HorizontalDirection;
      syncToLiveCharacter(true);
    });
    panel.querySelector('#v3-speed')?.addEventListener('change', (e) => {
      speed = Number((e.target as HTMLSelectElement).value);
      syncToLiveCharacter(false);
    });
    panel.querySelector('#v3-pause')?.addEventListener('click', () => {
      paused = !paused;
      syncToLiveCharacter(false);
      render();
    });
    panel.querySelector('#v3-restart')?.addEventListener('click', () => {
      syncToLiveCharacter(true);
    });
    panel.querySelector('#v3-repeat')?.addEventListener('change', (e) => {
      repeat = (e.target as HTMLInputElement).checked;
      syncToLiveCharacter(false);
    });
  };

  const open = () => {
    isOpen = true;
    appearanceId = scene.player.characterId === 'female' ? 'default-female' : 'default-male';
    panel.classList.remove('hidden');
    syncToLiveCharacter(true);
    render();
    if (pollId === null) {
      pollId = window.setInterval(() => {
        const badge = panel.querySelector('#v3-frame-badge');
        if (!badge || !scene.player.isUsingSpriteV3()) return;
        const t = scene.player.getV3Body().getTelemetry();
        badge.textContent = `${t.appearanceId} · ${t.frameIndex + 1}/${t.frameCount} · ${t.frameId} · ${t.direction} · lift ${Math.round(t.visualLiftPx)}px`;
      }, 100);
    }
  };

  const close = () => {
    isOpen = false;
    pointModeActive = false;
    panel.classList.add('hidden');
    scene.player.getV3Body().setPreviewOverride({ active: false, pointTargetOverride: null });
    scene.setV3PreviewTargetDummy(null);
    scene.setV3ParityPartner(false);
    if (pollId !== null) {
      window.clearInterval(pollId);
      pollId = null;
    }
  };

  return { open, close, isAllowed: true };
}
