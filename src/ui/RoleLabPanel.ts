import { exposeForDev } from '@/dev/devMode';
import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { ALL_ROLE_IDS, ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import {
  CANONICAL_NIGHT_ORDER,
  NIGHT_STEP_LABELS_VI,
  NightStepId,
  VictoryResult,
  WerewolfServerEngine,
} from '@/werewolf/WerewolfServerEngine';
import type { RoleSkillMenuController } from './RoleSkillMenu';
import type { VotingHudV2Controller } from './VotingHudV2';

export type VictoryScenarioId = Exclude<VictoryResult['winner'], 'none'>;

export interface RoleLabController {
  open: (initialRole?: RoleId) => void;
  close: () => void;
  toggle: () => void;
  isOpen: () => boolean;
  refresh: () => void;
  loadRoleScenario: (roleId: RoleId, nightNumber?: number) => void;
  jumpToNight: (nightNumber: number) => void;
  setStrictOrder: (enabled: boolean) => void;
  setNightStep: (step: NightStepId | null) => void;
  togglePlayerAlive: (playerId: string) => void;
  runVictoryScenario: (winner: VictoryScenarioId) => VictoryResult | null;
}

const SHORT_STEP_LABELS: Record<NightStepId, string> = {
  cupid: 'Cupid',
  guard: 'Bảo Vệ',
  werewolves: 'Ma Sói (+Cô Bé)',
  white_wolf: 'Sói Trắng',
  seer: 'Tiên Tri',
  witch: 'Phù Thủy',
  pied_piper: 'Thổi Sáo',
};

/**
 * Interactive Role Lab mode allowing comprehensive testing of all 14 AGROU Werewolf roles,
 * Night 1/2/3/4 transitions, strict night turn order, alive/dead & status toggles,
 * multi-client perspective switching, and all 6 victory conditions.
 */
export function mountRoleLabPanel(
  root: HTMLElement,
  scene: CharacterPlayground,
  engine: WerewolfServerEngine,
  deps: {
    skillMenu: RoleSkillMenuController;
    votingHud: VotingHudV2Controller;
    onSyncAll: (opts?: { playUnlockCue?: boolean }) => void;
  }
): RoleLabController {
  let openState = false;
  let activeLabRole: RoleId = 'little_girl';
  let statusMessage = 'Chọn một vai trò (14 vai) để kiểm thử đầy đủ kỹ năng, đêm 1-4 và điều kiện thắng.';
  let lastCastMeta: Array<{ playerId: string; displayName: string; roleId: RoleId }> = [];

  const panel = document.createElement('aside');
  panel.id = 'role-lab-panel';
  panel.className = 'rlab-panel hidden';
  panel.setAttribute('aria-label', 'DTL Role Lab — Kiểm thử 14 Vai Trò');
  root.appendChild(panel);

  const buildScenarioCast = (roleId: RoleId) => {
    const localId = scene.player.playerId;
    const localGender = scene.player.characterId === 'female' ? ('female' as const) : ('male' as const);
    const assignChief = roleId === 'village_chief';
    const assignLovers = roleId === 'lovers';
    const effectiveBaseRole: RoleId =
      roleId === 'village_chief' || roleId === 'lovers' ? 'villager' : roleId;

    const pick = (preferred: RoleId, alt: RoleId = 'villager'): RoleId =>
      effectiveBaseRole === preferred ? alt : preferred;

    const cast: Array<{
      playerId: string;
      displayName: string;
      roleId: RoleId;
      gender: 'male' | 'female';
      isVillageChief?: boolean;
    }> = [
      {
        playerId: localId,
        displayName: 'Bạn (You)',
        roleId: effectiveBaseRole,
        gender: localGender,
        isVillageChief: assignChief,
      },
      { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf', gender: 'male' },
      { playerId: 'lab_ww', displayName: 'Phong', roleId: pick('white_wolf', 'werewolf'), gender: 'male' },
      { playerId: 'lab_guard', displayName: 'Lan', roleId: pick('guard', 'villager'), gender: 'female' },
      { playerId: 'lab_seer', displayName: 'An', roleId: pick('seer', 'villager'), gender: 'female' },
      { playerId: 'lab_witch', displayName: 'Hùng', roleId: pick('witch', 'villager'), gender: 'male' },
      { playerId: 'lab_hunter', displayName: 'Vy', roleId: pick('hunter', 'villager'), gender: 'female' },
      { playerId: 'lab_cupid', displayName: 'Nam', roleId: pick('cupid', 'villager'), gender: 'male' },
      { playerId: 'lab_lg', displayName: 'Linh', roleId: pick('little_girl', 'elder'), gender: 'female' },
      { playerId: 'lab_elder', displayName: 'Ông Ba', roleId: pick('elder', 'tanner'), gender: 'male' },
      { playerId: 'lab_piper', displayName: 'Khoa', roleId: pick('pied_piper', 'villager'), gender: 'male' },
      { playerId: 'lab_tanner', displayName: 'Tèo', roleId: pick('tanner', 'villager'), gender: 'male' },
    ];

    // If local player IS werewolf, make sure there is still a white_wolf AND another werewolf
    if (effectiveBaseRole === 'werewolf') {
      cast[1].roleId = 'villager';
    }

    return { cast, assignLovers };
  };

  const loadRoleScenario = (roleId: RoleId, nightNumber = 1) => {
    activeLabRole = roleId;
    deps.skillMenu.cancelTargeting();
    deps.skillMenu.getLittleGirlPeekOverlay().hideImmediate();
    scene.judgmentScene.cancel();
    scene.roleSkillVfx.clearAll();

    const { cast, assignLovers } = buildScenarioCast(roleId);
    lastCastMeta = cast.map((c) => ({
      playerId: c.playerId,
      displayName: c.displayName,
      roleId: c.roleId,
    }));

    engine.startMatch(cast);
    for (const p of cast) {
      engine.confirmRoleReveal(p.playerId);
    }
    if (assignLovers) {
      // Mixed-faction lovers (Villager + Werewolf) so mixed-faction solo win & heartbreak are both testable
      engine.setLoversForLab(scene.player.playerId, 'lab_wolf1');
    }

    const focusStep: NightStepId | null | undefined = engine.rules.strictNightTurnOrder
      ? roleId === 'little_girl' || roleId === 'werewolf'
        ? 'werewolves'
        : roleId === 'white_wolf'
          ? nightNumber % 2 === 0
            ? 'white_wolf'
            : 'werewolves'
          : roleId === 'cupid' && nightNumber === 1
            ? 'cupid'
            : roleId === 'guard'
              ? 'guard'
              : roleId === 'seer'
                ? 'seer'
                : roleId === 'witch'
                  ? 'witch'
                  : roleId === 'pied_piper'
                    ? 'pied_piper'
                    : undefined
      : null;

    engine.setNightNumberForLab(nightNumber, focusStep);
    deps.skillMenu.setActiveViewer(scene.player.playerId, false);
    statusMessage = `Đã nạp kịch bản ${ROLE_DEFINITIONS[roleId].nameVi} ở Đêm ${nightNumber}.`;
    deps.onSyncAll({ playUnlockCue: true });
    render();
  };

  const jumpToNight = (nightNumber: number) => {
    if (engine.getPhase() === 'LOBBY') {
      loadRoleScenario(activeLabRole, nightNumber);
      return;
    }
    deps.skillMenu.cancelTargeting();
    deps.skillMenu.getLittleGirlPeekOverlay().hideImmediate();
    scene.judgmentScene.cancel();
    scene.roleSkillVfx.clearAll();
    engine.setNightNumberForLab(nightNumber);
    statusMessage = `Đã chuyển sang Đêm ${nightNumber} (${nightNumber % 2 === 0 ? 'Đêm chẵn — Sói Trắng mở Cắn Sói' : 'Đêm lẻ'}).`;
    deps.onSyncAll();
    render();
  };

  const setStrictOrder = (enabled: boolean) => {
    engine.setStrictNightTurnOrder(enabled);
    statusMessage = enabled
      ? `Đã bật Thứ tự đêm nghiêm ngặt (bước hiện tại: ${engine.getCurrentNightStep() ? NIGHT_STEP_LABELS_VI[engine.getCurrentNightStep()!] : 'Không'}).`
      : 'Đã chuyển về chế độ đêm linh hoạt (mọi vai có thể thao tác tự do).';
    deps.onSyncAll();
    render();
  };

  const setNightStep = (step: NightStepId | null) => {
    if (engine.getPhase() !== 'NIGHT') {
      engine.setNightNumberForLab(Math.max(1, engine.getClientView(scene.player.playerId).nightNumber || 1));
    }
    engine.setNightStep(step);
    statusMessage = step
      ? `Đã đặt lượt đêm: ${NIGHT_STEP_LABELS_VI[step]}.`
      : 'Đã mở toàn bộ lượt đêm (Tự do).';
    deps.onSyncAll();
    render();
  };

  const togglePlayerAlive = (playerId: string) => {
    const view = engine.getClientView(deps.skillMenu.getActiveViewerId());
    const target = view.players.find((p) => p.playerId === playerId);
    if (!target) return;
    engine.setPlayerAliveForLab(playerId, !target.isAlive, {
      evaluateVictory: false,
      triggerHeartbreak: target.isAlive,
    });
    statusMessage = `Đã đổi trạng thái ${target.displayName} → ${target.isAlive ? 'ĐÃ LOẠI' : 'CÒN SỐNG'}.`;
    deps.onSyncAll();
    render();
  };

  const runVictoryScenario = (winner: VictoryScenarioId): VictoryResult | null => {
    deps.skillMenu.cancelTargeting();
    deps.skillMenu.getLittleGirlPeekOverlay().hideImmediate();
    scene.judgmentScene.cancel();
    scene.roleSkillVfx.clearAll();

    const localId = scene.player.playerId;
    const localGender = scene.player.characterId === 'female' ? ('female' as const) : ('male' as const);

    switch (winner) {
      case 'villager': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'seer' as const, gender: localGender },
          { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'villager' as const, gender: 'female' as const },
          { playerId: 'lab_v2', displayName: 'Hùng', roleId: 'guard' as const, gender: 'male' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.setPlayerAliveForLab('lab_wolf1', false, { evaluateVictory: true });
        break;
      }

      case 'werewolf': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'werewolf' as const, gender: localGender },
          { playerId: 'lab_wolf2', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'villager' as const, gender: 'female' as const },
          { playerId: 'lab_v2', displayName: 'Hùng', roleId: 'seer' as const, gender: 'male' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.setPlayerAliveForLab('lab_v2', false, { evaluateVictory: true });
        break;
      }

      case 'white_wolf': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'white_wolf' as const, gender: localGender },
          { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'villager' as const, gender: 'female' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.setNightNumberForLab(2, null);
        // White Wolf bites villager with pack AND betrays regular wolf on Night 2 -> sole survivor!
        engine.submitNightAction(localId, 'werewolf_kill', ['lab_v1']);
        engine.submitNightAction(localId, 'white_wolf_kill', ['lab_wolf1']);
        engine.resolveNight();
        break;
      }

      case 'tanner': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'tanner' as const, gender: localGender },
          { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'villager' as const, gender: 'female' as const },
          { playerId: 'lab_v2', displayName: 'Hùng', roleId: 'guard' as const, gender: 'male' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.beginDayDiscussion();
        engine.beginDayVote();
        engine.submitDayVote('lab_v1', localId);
        engine.submitDayVote('lab_v2', localId);
        engine.resolveDayVote();
        break;
      }

      case 'pied_piper': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'pied_piper' as const, gender: localGender },
          { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'villager' as const, gender: 'female' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.setNightNumberForLab(1, null);
        engine.submitNightAction(localId, 'pied_piper_charm', ['lab_wolf1', 'lab_v1']);
        engine.resolveNight();
        break;
      }

      case 'lovers': {
        const cast = [
          { playerId: localId, displayName: 'Bạn (You)', roleId: 'villager' as const, gender: localGender },
          { playerId: 'lab_wolf1', displayName: 'Minh', roleId: 'werewolf' as const, gender: 'male' as const },
          { playerId: 'lab_v1', displayName: 'Lan', roleId: 'seer' as const, gender: 'female' as const },
          { playerId: 'lab_v2', displayName: 'Hùng', roleId: 'guard' as const, gender: 'male' as const },
        ];
        lastCastMeta = cast;
        engine.startMatch(cast);
        cast.forEach((p) => engine.confirmRoleReveal(p.playerId));
        engine.setLoversForLab(localId, 'lab_wolf1');
        engine.setPlayerAliveForLab('lab_v1', false, { evaluateVictory: false });
        engine.setPlayerAliveForLab('lab_v2', false, { evaluateVictory: true });
        break;
      }
    }

    deps.skillMenu.setActiveViewer(localId, false);
    const v = engine.getClientView(localId).victory;
    statusMessage = v
      ? `🏆 Kết quả kiểm thử thắng (${v.winner}): ${v.reasonVi}`
      : '⚠️ Chưa đạt điều kiện chiến thắng.';
    deps.onSyncAll();
    render();
    return v;
  };

  const render = () => {
    if (!openState) {
      panel.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');

    const activeViewerId = deps.skillMenu.getActiveViewerId();
    const view = engine.getClientView(activeViewerId);
    const votingHudActive = deps.votingHud.isActive();
    const dayNightSyncOk = !(view.phase === 'NIGHT' && votingHudActive);

    const roleLookup = new Map(lastCastMeta.map((c) => [c.playerId, c.roleId]));

    panel.innerHTML = `
      <div class="rlab-head">
        <div>
          <strong>🧪 DTL Role Lab (14 Vai Trò)</strong>
          <small>Kiểm thử logic máy chủ · Đêm 1–4 · Sống/Chết · Điều kiện thắng</small>
        </div>
        <button type="button" id="rlab-close" class="rfx-icon-btn" title="Đóng Role Lab">✕</button>
      </div>

      <div class="rlab-audit-strip ${dayNightSyncOk ? 'ok' : 'err'}" id="rlab-audit-strip">
        <span>Pha: <strong>${view.phase}</strong></span>
        <span>Đêm: <strong>${view.nightNumber}</strong></span>
        <span>Voting HUD: <strong>${votingHudActive ? 'MỞ' : 'ẨN'}</strong></span>
        <span>Sói thức: <strong>${view.isWerewolfAwakeNow ? 'CÓ' : 'KHÔNG'}</strong></span>
        <span>Đồng bộ: <strong>${dayNightSyncOk ? '✓ CHUẨN' : '✕ LỆCH'}</strong></span>
      </div>

      <div class="rlab-section">
        <div class="rlab-sec-title">1. Chọn Vai Trò Kiểm Thử (14/14)</div>
        <div class="rlab-role-grid">
          ${ALL_ROLE_IDS.map((id) => {
            const def = ROLE_DEFINITIONS[id];
            const isSel = activeLabRole === id;
            return `<button type="button" class="rlab-role-chip ${isSel ? 'active' : ''} f-${def.faction}" data-rlab-role="${id}" title="${def.shortSummaryVi}">${def.nameVi}</button>`;
          }).join('')}
        </div>
      </div>

      <div class="rlab-section">
        <div class="rlab-sec-title">2. Chuyển Đêm (1–4) & Pha Hoạt Động</div>
        <div class="rlab-btn-row">
          ${[1, 2, 3, 4]
            .map(
              (n) =>
                `<button type="button" class="btn-mini ${view.phase === 'NIGHT' && view.nightNumber === n ? 'highlight' : ''}" data-rlab-night="${n}">🌙 Đêm ${n}${n % 2 === 0 ? ' (Chẵn)' : ''}</button>`
            )
            .join('')}
        </div>
        <div class="rlab-btn-row" style="margin-top:5px;">
          <button type="button" id="rlab-phase-resolve" class="btn-mini">🌅 Chốt Đêm</button>
          <button type="button" id="rlab-phase-day" class="btn-mini">☀️ Thảo Luận</button>
          <button type="button" id="rlab-phase-vote" class="btn-mini">🗳️ Bỏ Phiếu</button>
          <button type="button" id="rlab-phase-hunter" class="btn-mini">🏹 Bắn Trả</button>
        </div>
        <div class="rlab-toggle-row">
          <label class="rlab-check">
            <input type="checkbox" id="rlab-strict-order" ${view.strictNightTurnOrder ? 'checked' : ''} />
            Thứ tự đêm nghiêm ngặt
          </label>
          <select id="rlab-lg-risk" class="rfx-mini-select" title="Tỷ lệ Sói phát hiện Cô Bé nhìn trộm">
            <option value="0.25" ${Math.abs(engine.rules.littleGirlPeekRiskChance - 0.25) < 0.01 ? 'selected' : ''}>Cô Bé rủi ro 25%</option>
            <option value="0" ${engine.rules.littleGirlPeekRiskChance === 0 ? 'selected' : ''}>Cô Bé 0% (An toàn)</option>
            <option value="1" ${engine.rules.littleGirlPeekRiskChance >= 1 ? 'selected' : ''}>Cô Bé 100% (Bị lộ)</option>
          </select>
        </div>
        <div class="rlab-step-pills">
          <button type="button" class="rlab-pill ${view.nightStep === null ? 'active' : ''}" data-rlab-step="">Tự do</button>
          ${CANONICAL_NIGHT_ORDER.map(
            (st) =>
              `<button type="button" class="rlab-pill ${view.nightStep === st ? 'active' : ''}" data-rlab-step="${st}">${SHORT_STEP_LABELS[st]}</button>`
          ).join('')}
        </div>
      </div>

      <div class="rlab-section">
        <div class="rlab-sec-title">3. Trạng Thái Sống / Chết & Góc Nhìn (${view.players.filter((p) => p.isAlive).length}/${view.players.length} sống)</div>
        <div class="rlab-player-list">
          ${view.players
            .map((p) => {
              const trueRole = roleLookup.get(p.playerId);
              const roleLabel = trueRole ? ROLE_DEFINITIONS[trueRole].nameVi : '—';
              const isViewer = p.playerId === activeViewerId;
              return `
                <div class="rlab-player-row ${p.isAlive ? '' : 'dead'} ${isViewer ? 'is-viewer' : ''}">
                  <div class="rlab-p-info">
                    <strong>${p.displayName}${p.isVillageChief ? ' 👑' : ''}</strong>
                    <small>${roleLabel}</small>
                  </div>
                  <div class="rlab-p-btns">
                    <button type="button" class="rlab-mini" data-rlab-alive="${p.playerId}" title="Đổi Sống / Chết">${p.isAlive ? '🟢 Sống' : '💀 Chết'}</button>
                    <button type="button" class="rlab-mini" data-rlab-chief="${p.playerId}" title="Gán Trưởng Làng">👑</button>
                    <button type="button" class="rlab-mini" data-rlab-view="${p.playerId}" title="Chuyển góc nhìn sang người này">👁</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <div class="rlab-section">
        <div class="rlab-sec-title">4. Kiểm Thử Điều Kiện Chiến Thắng (6 Kết Cục)</div>
        <div class="rlab-win-grid">
          <button type="button" class="btn-mini" data-rlab-win="villager">🌿 Dân Làng</button>
          <button type="button" class="btn-mini" data-rlab-win="werewolf">🐺 Ma Sói</button>
          <button type="button" class="btn-mini" data-rlab-win="white_wolf">❄️ Sói Trắng</button>
          <button type="button" class="btn-mini" data-rlab-win="tanner">🤡 Thằng Ngố</button>
          <button type="button" class="btn-mini" data-rlab-win="pied_piper">🎵 Thổi Sáo</button>
          <button type="button" class="btn-mini" data-rlab-win="lovers">💘 Cặp Đôi</button>
        </div>
        <div class="rlab-btn-row" style="margin-top:5px;">
          <button type="button" id="rlab-eval-win" class="btn-mini highlight">⚖️ Kiểm tra Thắng ngay</button>
          <button type="button" id="rlab-toggle-elder-penalty" class="btn-mini">${view.villagerPowersDisabled ? '🔓 Mở lại kỹ năng Dân' : '⚠️ Giả lập treo cổ Già Làng'}</button>
        </div>
      </div>

      <div class="rlab-status" id="rlab-status">${statusMessage}</div>
    `;

    panel.querySelector('#rlab-close')?.addEventListener('click', () => close());

    panel.querySelectorAll('[data-rlab-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rid = btn.getAttribute('data-rlab-role') as RoleId;
        loadRoleScenario(rid, rid === 'white_wolf' ? 2 : 1);
      });
    });

    panel.querySelectorAll('[data-rlab-night]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const n = Number(btn.getAttribute('data-rlab-night'));
        jumpToNight(n);
      });
    });

    panel.querySelector('#rlab-phase-resolve')?.addEventListener('click', () => {
      const res = deps.skillMenu.resolveNightPhase();
      statusMessage = `Đã chốt Đêm → Loại: ${res.eliminatedIds.length > 0 ? res.eliminatedIds.join(', ') : 'Không ai'}.`;
      render();
    });

    panel.querySelector('#rlab-phase-day')?.addEventListener('click', () => {
      deps.skillMenu.cancelTargeting();
      deps.skillMenu.getLittleGirlPeekOverlay().hideImmediate();
      engine.beginDayDiscussion();
      statusMessage = 'Đã chuyển sang Thảo luận Ban ngày (Voting HUD ẩn).';
      deps.onSyncAll();
      render();
    });

    panel.querySelector('#rlab-phase-vote')?.addEventListener('click', () => {
      deps.skillMenu.startDayVotePhase();
      statusMessage = 'Đã mở pha Bỏ phiếu Ban ngày (DAY_VOTE).';
      render();
    });

    panel.querySelector('#rlab-phase-hunter')?.addEventListener('click', () => {
      const hunterEntry = lastCastMeta.find((c) => c.roleId === 'hunter');
      if (!hunterEntry) {
        statusMessage = 'Không có Thợ Săn trong kịch bản hiện tại — hãy chọn vai Thợ Săn trước.';
        render();
        return;
      }
      const res = engine.triggerHunterRevengeForLab(hunterEntry.playerId);
      if (res.ok) {
        deps.skillMenu.setActiveViewer(hunterEntry.playerId, true);
        statusMessage = `🏹 Đã mở lượt bắn trả cho Thợ Săn (${hunterEntry.displayName}).`;
      } else {
        statusMessage = res.error ?? 'Không thể kích hoạt lượt bắn trả.';
      }
      deps.onSyncAll();
      render();
    });

    panel.querySelector('#rlab-strict-order')?.addEventListener('change', (e) => {
      setStrictOrder((e.target as HTMLInputElement).checked);
    });

    panel.querySelector('#rlab-lg-risk')?.addEventListener('change', (e) => {
      engine.rules.littleGirlPeekRiskChance = Number((e.target as HTMLSelectElement).value);
      statusMessage = `Đã đặt rủi ro Cô Bé nhìn trộm = ${Math.round(engine.rules.littleGirlPeekRiskChance * 100)}%.`;
      render();
    });

    panel.querySelectorAll('[data-rlab-step]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute('data-rlab-step') ?? '';
        setNightStep(raw ? (raw as NightStepId) : null);
      });
    });

    panel.querySelectorAll('[data-rlab-alive]').forEach((btn) => {
      btn.addEventListener('click', () => {
        togglePlayerAlive(btn.getAttribute('data-rlab-alive')!);
      });
    });

    panel.querySelectorAll('[data-rlab-chief]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-rlab-chief')!;
        const res = engine.assignVillageChief(pid);
        statusMessage = res.ok ? `👑 Đã gán Trưởng Làng cho ${pid}.` : (res.error ?? 'Không thể gán Trưởng Làng.');
        deps.onSyncAll();
        render();
      });
    });

    panel.querySelectorAll('[data-rlab-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.getAttribute('data-rlab-view')!;
        deps.skillMenu.setActiveViewer(pid, true);
        statusMessage = `👁 Đã chuyển góc nhìn sang ${pid} (kiểm tra bảo mật thông tin riêng).`;
        deps.onSyncAll();
        render();
      });
    });

    panel.querySelectorAll('[data-rlab-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = btn.getAttribute('data-rlab-win') as VictoryScenarioId;
        runVictoryScenario(w);
      });
    });

    panel.querySelector('#rlab-eval-win')?.addEventListener('click', () => {
      const v = engine.evaluateVictoryNowForLab();
      statusMessage = v
        ? `🏆 Thắng ngay (${v.winner}): ${v.reasonVi}`
        : '⚖️ Chưa có phe nào đạt điều kiện chiến thắng — ván đấu tiếp tục.';
      deps.onSyncAll();
      render();
    });

    panel.querySelector('#rlab-toggle-elder-penalty')?.addEventListener('click', () => {
      const next = !view.villagerPowersDisabled;
      engine.setVillagerPowersDisabledForLab(next);
      statusMessage = next
        ? '⚠️ Đã bật phạt treo cổ Già Làng (vô hiệu kỹ năng Phe Dân Làng).'
        : '🔓 Đã khôi phục kỹ năng Phe Dân Làng.';
      deps.onSyncAll();
      render();
    });
  };

  const open = (initialRole?: RoleId) => {
    openState = true;
    if (initialRole) {
      loadRoleScenario(initialRole, initialRole === 'white_wolf' ? 2 : 1);
      return;
    }
    if (engine.getPhase() === 'LOBBY') {
      loadRoleScenario(activeLabRole, 1);
      return;
    }
    render();
  };

  const close = () => {
    openState = false;
    panel.classList.add('hidden');
  };

  const toggle = () => {
    if (openState) close();
    else open();
  };

  const controller: RoleLabController = {
    open,
    close,
    toggle,
    isOpen: () => openState,
    refresh: () => {
      if (openState) render();
    },
    loadRoleScenario,
    jumpToNight,
    setStrictOrder,
    setNightStep,
    togglePlayerAlive,
    runVictoryScenario,
  };

  exposeForDev('__ROLE_LAB__', controller);

  return controller;
}
