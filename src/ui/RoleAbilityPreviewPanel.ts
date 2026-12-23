import { isDevToolsEnabled } from '@/dev/devMode';
import { VFXQuality } from '@/effects/ParticleManager';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import {
  AbilityOutcome,
  AbilityStageName,
  ROLE_ABILITY_CATALOG,
  RoleAbilityId,
  RoleAnimationEvent,
  getAbilitiesForRole,
  projectAnimationEventsForClient,
} from '@/werewolf/RoleAbilitySync';
import { AmbienceLightingMode } from '@/werewolf/RoleAbilityVFXEngine';
import { ALL_ROLE_IDS, ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';

const STAGES_ORDER: readonly AbilityStageName[] = [
  'preparation',
  'anticipation',
  'character_action',
  'projectile_or_magic',
  'target_impact',
  'gameplay_result',
  'recovery',
  'return_to_idle',
] as const;

const OUTCOMES: Array<{ id: AbilityOutcome; label: string }> = [
  { id: 'success', label: 'Success (Thành công)' },
  { id: 'protected', label: 'Protected (Được bảo vệ)' },
  { id: 'failed', label: 'Failed / Caught (Thất bại)' },
  { id: 'eliminated', label: 'Eliminated (Bị loại)' },
  { id: 'elder_survived', label: 'Elder Survived (Già Làng đỡ đòn)' },
  { id: 'tanner_win', label: 'Tanner Win (Thằng Ngố thắng)' },
];

/**
 * Developer-Only Role Ability Animation & VFX Preview Panel.
 * Allows selecting any of the 14 roles, abilities, targets, Daylight/Nighttime ambience,
 * outcomes (success/protected/failed/eliminated), quality tiers, reduced motion,
 * replaying sequences, and inspecting server secrecy projection.
 */
export function mountRoleAbilityPreviewPanel(
  root: HTMLElement,
  scene: CharacterPlayground
): { open: () => void; close: () => void; isAllowed: boolean } {
  if (!isDevToolsEnabled()) {
    return { open: () => {}, close: () => {}, isAllowed: false };
  }

  let selectedRole: RoleId = 'seer';
  let selectedAbility: RoleAbilityId = 'seer_inspect';
  let selectedAmbience: AmbienceLightingMode = 'night';
  let selectedOutcome: AbilityOutcome = 'success';
  let lastEvent: RoleAnimationEvent | null = null;

  const drawer = document.createElement('div');
  drawer.className = 'ww-dev-drawer hidden';
  drawer.id = 'ww-dev-role-preview';
  root.appendChild(drawer);

  const renderDrawer = () => {
    const abilities = getAbilitiesForRole(selectedRole);
    if (!abilities.some((a) => a.abilityId === selectedAbility)) {
      selectedAbility = abilities[0]?.abilityId ?? 'villager_vote';
    }
    const actors = scene.getRolePreviewActors();
    const otherActors = actors.filter((a) => a.playerId !== scene.player.playerId);

    drawer.innerHTML = `
      <div class="ww-dev-header">
        <div>
          <strong>🎬 DEV Role Ability Animation & VFX Preview</strong>
          <span class="badge">DEV-ONLY · 8-Stage · 14 Roles</span>
        </div>
        <button type="button" class="btn danger" id="ww-dev-close">Close ✕</button>
      </div>

      <div class="ww-dev-grid">
        <div class="ww-dev-box">
          <label class="section-title">1. Role (14 Roles)</label>
          <select id="ww-dev-role" class="select">
            ${ALL_ROLE_IDS.map(
              (id) =>
                `<option value="${id}" ${id === selectedRole ? 'selected' : ''}>${ROLE_DEFINITIONS[id].nameVi} (${ROLE_DEFINITIONS[id].nameEn})</option>`
            ).join('')}
          </select>

          <label class="section-title" style="margin-top:8px;">2. Ability</label>
          <select id="ww-dev-ability" class="select">
            ${abilities
              .map(
                (a) =>
                  `<option value="${a.abilityId}" ${a.abilityId === selectedAbility ? 'selected' : ''}>${a.labelVi}</option>`
              )
              .join('')}
          </select>
        </div>

        <div class="ww-dev-box">
          <label class="section-title">3. Target & Outcome</label>
          <select id="ww-dev-target" class="select">
            ${
              otherActors.length > 0
                ? otherActors
                    .map((a) => `<option value="${a.playerId}">${a.displayName} (${a.playerId})</option>`)
                    .join('')
                : '<option value="auto">Auto Campfire Target</option>'
            }
          </select>

          <label class="section-title" style="margin-top:8px;">4. Gameplay Outcome</label>
          <select id="ww-dev-outcome" class="select">
            ${OUTCOMES.map(
              (o) => `<option value="${o.id}" ${o.id === selectedOutcome ? 'selected' : ''}>${o.label}</option>`
            ).join('')}
          </select>
        </div>

        <div class="ww-dev-box">
          <label class="section-title">5. Lighting & Performance</label>
          <div class="btn-row">
            <button type="button" class="btn ${selectedAmbience === 'day' ? 'active' : ''}" data-amb="day">☀️ Daylight</button>
            <button type="button" class="btn ${selectedAmbience === 'night' ? 'active' : ''}" data-amb="night">🌙 Nighttime</button>
          </div>
          <div class="btn-row" style="margin-top:6px;">
            ${(['LOW', 'MEDIUM', 'HIGH'] as VFXQuality[])
              .map(
                (q) =>
                  `<button type="button" class="btn ${scene.roleVfx.quality === q ? 'active' : ''}" data-dev-q="${q}">${q}</button>`
              )
              .join('')}
          </div>
          <label class="ww-dev-check" style="margin-top:6px;">
            <input type="checkbox" id="ww-dev-reduced" ${scene.roleVfx.reducedMotion ? 'checked' : ''} />
            Reduced Motion (No Shake / Soft Arcs)
          </label>
        </div>
      </div>

      <div class="ww-dev-actions">
        <button type="button" class="btn select-btn" id="ww-dev-play">▶ Play 8-Stage Ability</button>
        <button type="button" class="btn" id="ww-dev-replay">↻ Replay Last</button>
        <button type="button" class="btn" id="ww-dev-stage">🔥 Campfire Stage</button>
        <button type="button" class="btn danger" id="ww-dev-clear">Clear VFX</button>
      </div>

      <div class="ww-stage-track" id="ww-stage-track">
        ${STAGES_ORDER.map(
          (st, idx) => `<span class="ww-stage-pill" data-stage="${st}">${idx + 1}. ${st.replace(/_/g, ' ')}</span>`
        ).join('')}
      </div>

      <div class="ww-dev-secrecy" id="ww-dev-secrecy">
        🔒 Secrecy Check: Trigger an ability to inspect authorized vs unauthorized client event projection.
      </div>
    `;

    const selRole = drawer.querySelector('#ww-dev-role') as HTMLSelectElement;
    const selAbility = drawer.querySelector('#ww-dev-ability') as HTMLSelectElement;
    const selTarget = drawer.querySelector('#ww-dev-target') as HTMLSelectElement;
    const selOutcome = drawer.querySelector('#ww-dev-outcome') as HTMLSelectElement;
    const secrecyBox = drawer.querySelector('#ww-dev-secrecy') as HTMLElement;

    const highlightStage = (stage: AbilityStageName) => {
      drawer.querySelectorAll('.ww-stage-pill').forEach((el) => {
        el.classList.toggle('active', el.getAttribute('data-stage') === stage);
      });
    };

    const runPreview = (abilityId: RoleAbilityId, targetVal: string, outcome: AbilityOutcome) => {
      const actorsList = scene.ensureRolePreviewStage(selectedAmbience);
      const meta = ROLE_ABILITY_CATALOG[abilityId];
      const targets: string[] = [];
      if (meta.requiresTargetCount >= 1) {
        const first =
          targetVal !== 'auto' && actorsList.some((a) => a.playerId === targetVal)
            ? targetVal
            : actorsList[1]?.playerId ?? scene.player.playerId;
        targets.push(first);
      }
      if (meta.requiresTargetCount === 2) {
        const second =
          actorsList.find((a) => a.playerId !== scene.player.playerId && a.playerId !== targets[0])?.playerId ??
          actorsList[2]?.playerId ??
          scene.player.playerId;
        targets.push(second);
      }

      lastEvent = scene.previewRoleAbility(abilityId, targets, outcome, selectedAmbience, (st) => {
        highlightStage(st);
      });

      const authView = projectAnimationEventsForClient(scene.player.playerId, [lastEvent]);
      const unauthView = projectAnimationEventsForClient('unauthorized_villager_99', [lastEvent]);
      secrecyBox.innerHTML = `
        🔒 <strong>Visibility:</strong> <code>${lastEvent.visibility}</code> ·
        <strong>Authorized Viewer:</strong> ${authView.length > 0 ? '✅ Sees animation' : '🚫 Hidden'} ·
        <strong>Unauthorized Client:</strong> ${unauthView.length === 0 ? '🛡️ Blocked (0 leaked events)' : '🌐 Public event (Visible to all)'}
      `;
    };

    drawer.querySelector('#ww-dev-close')?.addEventListener('click', close);
    selRole.addEventListener('change', () => {
      selectedRole = selRole.value as RoleId;
      renderDrawer();
    });
    selAbility.addEventListener('change', () => {
      selectedAbility = selAbility.value as RoleAbilityId;
    });
    selOutcome.addEventListener('change', () => {
      selectedOutcome = selOutcome.value as AbilityOutcome;
    });

    drawer.querySelectorAll('[data-amb]').forEach((b) => {
      b.addEventListener('click', () => {
        selectedAmbience = b.getAttribute('data-amb') as AmbienceLightingMode;
        scene.setAmbienceLighting(selectedAmbience);
        renderDrawer();
      });
    });

    drawer.querySelectorAll('[data-dev-q]').forEach((b) => {
      b.addEventListener('click', () => {
        const q = b.getAttribute('data-dev-q') as VFXQuality;
        scene.setVFXQuality(q);
        renderDrawer();
      });
    });

    drawer.querySelector('#ww-dev-reduced')?.addEventListener('change', (e) => {
      scene.setReducedMotion((e.target as HTMLInputElement).checked);
    });

    drawer.querySelector('#ww-dev-stage')?.addEventListener('click', () => {
      scene.ensureRolePreviewStage(selectedAmbience);
      renderDrawer();
    });

    drawer.querySelector('#ww-dev-clear')?.addEventListener('click', () => {
      scene.roleVfx.clearAll();
      scene.roleSkillVfx.clearAll();
      scene.vfx.clearAll();
    });

    drawer.querySelector('#ww-dev-play')?.addEventListener('click', () => {
      runPreview(selectedAbility, selTarget.value, selectedOutcome);
    });

    drawer.querySelector('#ww-dev-replay')?.addEventListener('click', () => {
      if (lastEvent) {
        runPreview(lastEvent.abilityId, lastEvent.targetIds[0] ?? 'auto', lastEvent.outcome);
      } else {
        runPreview(selectedAbility, selTarget.value, selectedOutcome);
      }
    });
  };

  const open = () => {
    scene.ensureRolePreviewStage(selectedAmbience);
    renderDrawer();
    drawer.classList.remove('hidden');
  };
  const close = () => {
    drawer.classList.add('hidden');
    scene.setAmbienceLighting('day');
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !drawer.classList.contains('hidden')) close();
  });

  return { open, close, isAllowed: true };
}
