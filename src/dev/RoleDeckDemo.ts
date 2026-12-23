import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import type { RoleSkillMenuController } from '@/ui/RoleSkillMenu';
import { ClientAnimationDeduplicator } from '@/werewolf/RoleAbilitySync';
import {
  ALL_ROLE_IDS,
  CARD_BACK_IMAGE,
  FactionId,
  PLAYABLE_BASE_ROLES,
  ROLE_DEFINITIONS,
  RoleActionType,
  RoleId,
  getRoleDefinition,
} from '@/werewolf/RoleDefinitions';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';

export interface RoleCardStateOptions {
  roleId: RoleId;
  cardImageOverride?: string;
  faceDown?: boolean;
  selected?: boolean;
  disabled?: boolean;
  revealed?: boolean;
  eliminated?: boolean;
  isVillageChief?: boolean;
  isLover?: boolean;
  compact?: boolean;
  onClick?: () => void;
}

const ACTION_LABELS_VI: Record<RoleActionType, string> = {
  vote: '🗳️ Bỏ phiếu ban ngày',
  seer_inspect: '🔮 Soi vai trò (Ban đêm)',
  guard_protect: '🛡️ Bảo vệ người chơi (Ban đêm)',
  witch_heal: '💚 Dùng Bình Cứu (1 lần/trận)',
  witch_poison: '☠️ Dùng Bình Độc (1 lần/trận)',
  hunter_shoot: '🏹 Bắn kéo theo khi bị loại',
  cupid_link: '💘 Ghép Cặp Đôi (Đêm 1)',
  little_girl_peek: '👀 Nhìn trộm đàn Sói (Ban đêm)',
  werewolf_kill: '🐺 Bỏ phiếu cắn nạn nhân (Đêm)',
  white_wolf_kill: '❄️ Cắn một Ma Sói khác (Đêm chẵn)',
  pied_piper_charm: '🎵 Thôi miên 2 người (Ban đêm)',
  chief_appoint: '👑 Chọn Trưởng Làng kế nhiệm',
};

/**
 * Reusable interactive 2D Werewolf Role Card component.
 * Supports all 7 states: face-down, face-up, hover, selected, disabled, revealed, eliminated.
 */
export function createRoleCardElement(opts: RoleCardStateOptions): HTMLElement {
  const def = getRoleDefinition(opts.roleId);
  const el = document.createElement('button');
  el.type = 'button';
  el.className = [
    'ww-card',
    `ww-faction-${def.faction}`,
    opts.faceDown ? 'is-facedown' : 'is-faceup',
    opts.selected ? 'is-selected' : '',
    opts.disabled ? 'is-disabled' : '',
    opts.revealed ? 'is-revealed' : '',
    opts.eliminated ? 'is-eliminated' : '',
    opts.compact ? 'is-compact' : '',
  ]
    .filter(Boolean)
    .join(' ');
  el.disabled = Boolean(opts.disabled);
  el.setAttribute('aria-label', opts.faceDown ? 'Lá bài úp' : `${def.nameVi} — ${def.factionLabelVi}`);

  el.innerHTML = `
    <div class="ww-card-inner">
      <div class="ww-card-face ww-card-front">
        <img src="${opts.cardImageOverride ?? def.cardImage}" alt="${def.nameVi}" loading="lazy" />
        ${opts.isVillageChief ? '<span class="ww-badge chief" title="Danh hiệu Trưởng Làng">👑 Trưởng Làng</span>' : ''}
        ${opts.isLover ? '<span class="ww-badge lover" title="Trạng thái Cặp Đôi">💘 Cặp Đôi</span>' : ''}
        ${opts.revealed ? '<span class="ww-badge revealed">Đã Lật</span>' : ''}
        ${opts.eliminated ? '<span class="ww-eliminated-stamp">ĐÃ BỊ LOẠI</span>' : ''}
      </div>
      <div class="ww-card-face ww-card-back">
        <img src="${CARD_BACK_IMAGE}" alt="Mặt sau lá bài Ma Sói" loading="lazy" />
      </div>
    </div>
  `;

  if (opts.onClick && !opts.disabled) {
    el.addEventListener('click', opts.onClick);
  }
  return el;
}

/** Development only: browse the 14 role cards and try a role on a sample cast. */
export function mountRoleDeckDemo(
  root: HTMLElement,
  scene: CharacterPlayground,
  engine: ClientMatchEngine,
  skillMenu: RoleSkillMenuController,
  syncAll: () => void
): { openDeck: () => void } {
  const deduplicator = new ClientAnimationDeduplicator();
  const localPlayerId = scene.player.playerId;
  let previewStateFilter: 'normal' | 'facedown' | 'selected' | 'revealed' | 'disabled' | 'eliminated' = 'normal';

  const startDemoMatch = (forcedPlayerRole?: RoleId) => {
    const localGender = scene.player.characterId === 'female' ? ('female' as const) : ('male' as const);
    const sampleParticipants: Array<{
      playerId: string;
      displayName: string;
      roleId?: RoleId;
      gender: 'male' | 'female';
    }> = [
      { playerId: localPlayerId, displayName: 'Bạn (You)', roleId: forcedPlayerRole, gender: localGender },
      { playerId: 'sim_wolf', displayName: 'Minh', roleId: forcedPlayerRole === 'werewolf' ? 'seer' : 'werewolf', gender: 'male' },
      { playerId: 'sim_guard', displayName: 'Lan', roleId: forcedPlayerRole === 'guard' ? 'villager' : 'guard', gender: 'female' },
      { playerId: 'sim_witch', displayName: 'Hùng', roleId: forcedPlayerRole === 'witch' ? 'villager' : 'witch', gender: 'male' },
      { playerId: 'sim_hunter', displayName: 'Vy', roleId: forcedPlayerRole === 'hunter' ? 'villager' : 'hunter', gender: 'female' },
      { playerId: 'sim_seer', displayName: 'An', roleId: forcedPlayerRole === 'seer' ? 'villager' : 'seer', gender: 'female' },
      { playerId: 'sim_cupid', displayName: 'Nam', roleId: forcedPlayerRole === 'cupid' ? 'villager' : 'cupid', gender: 'male' },
      { playerId: 'sim_villager', displayName: 'Linh', roleId: 'villager', gender: 'female' },
      { playerId: 'sim_elder', displayName: 'Dũng', roleId: forcedPlayerRole === 'elder' ? 'villager' : 'elder', gender: 'male' },
      { playerId: 'sim_villager2', displayName: 'Hà', roleId: 'villager', gender: 'female' },
      { playerId: 'sim_villager3', displayName: 'Toàn', roleId: 'villager', gender: 'male' },
      { playerId: 'sim_villager4', displayName: 'Chi', roleId: 'villager', gender: 'female' },
    ];
    engine.startMatch(sampleParticipants);
  };

  // Role Detail Dialog
  const detailModal = document.createElement('div');
  detailModal.className = 'ww-detail-modal hidden';
  detailModal.id = 'ww-detail-modal';
  root.appendChild(detailModal);

  // 14-Card Deck & Match Control Modal
  const deckModal = document.createElement('div');
  deckModal.className = 'ww-deck-modal hidden';
  deckModal.id = 'ww-deck-modal';
  root.appendChild(deckModal);

  const openRoleDetailDialog = (roleId: RoleId, matchView?: ClientMatchStateView) => {
    const def = getRoleDefinition(roleId);
    const view = matchView ?? engine.getClientView(localPlayerId);
    const isSelfRole = view.selfRole === roleId;
    const liveActions = isSelfRole ? view.availableActions : def.availableActions;

    detailModal.classList.remove('hidden');
    detailModal.innerHTML = `
      <div class="ww-backdrop" id="ww-detail-backdrop"></div>
      <div class="ww-detail-dialog ww-border-${def.faction}">
        <button type="button" class="btn danger ww-close-btn" id="ww-detail-close">Đóng ✕</button>
        <div class="ww-detail-layout">
          <div class="ww-detail-card-col">
            <img class="ww-detail-card-img" src="${def.cardImage}" alt="${def.nameVi}" />
            <span class="ww-faction-pill ww-pill-${def.faction}">${def.factionLabelVi}</span>
          </div>
          <div class="ww-detail-info-col">
            <h2>${def.nameVi} <small>(${def.nameEn})</small></h2>
            <p class="ww-detail-summary">${def.shortSummaryVi}</p>

            <div class="ww-info-block">
              <h4>✨ Kỹ năng đặc biệt</h4>
              <ul>${def.abilitiesVi.map((a) => `<li>${a}</li>`).join('')}</ul>
            </div>

            <div class="ww-info-block">
              <h4>⚠️ Giới hạn kỹ năng</h4>
              <ul>${def.limitationsVi.map((l) => `<li>${l}</li>`).join('')}</ul>
            </div>

            <div class="ww-info-block">
              <h4>🏆 Điều kiện chiến thắng</h4>
              <p>${def.winConditionVi}</p>
            </div>

            <div class="ww-info-block">
              <h4>🎯 Hành động khả dụng</h4>
              <div class="ww-action-chips">
                ${
                  liveActions.length > 0
                    ? liveActions.map((a) => `<span class="ww-action-chip">${ACTION_LABELS_VI[a]}</span>`).join('')
                    : '<span class="ww-action-chip muted">Không có hành động khả dụng trong pha hiện tại</span>'
                }
              </div>
            </div>

            ${
              isSelfRole && view.phase === 'NIGHT' && liveActions.length > 0
                ? `<div class="ww-live-action-box" id="ww-live-action-box"></div>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    const closeDetail = () => detailModal.classList.add('hidden');
    detailModal.querySelector('#ww-detail-close')?.addEventListener('click', closeDetail);
    detailModal.querySelector('#ww-detail-backdrop')?.addEventListener('click', closeDetail);

    // Optional live server-validated night action trigger if viewing own role during NIGHT
    const liveBox = detailModal.querySelector('#ww-live-action-box');
    if (liveBox && isSelfRole && view.phase === 'NIGHT') {
      const aliveOthers = view.players.filter((p) => p.isAlive && p.playerId !== localPlayerId);
      const firstAction = liveActions[0];
      liveBox.innerHTML = `
        <div class="ww-live-row">
          <select id="ww-action-target" class="select">
            ${aliveOthers.map((p) => `<option value="${p.playerId}">${p.displayName}</option>`).join('')}
          </select>
          <button type="button" id="ww-exec-action" class="btn select-btn">Thực hiện: ${ACTION_LABELS_VI[firstAction]}</button>
        </div>
        <div id="ww-action-feedback" class="ww-action-feedback"></div>
      `;
      liveBox.querySelector('#ww-exec-action')?.addEventListener('click', () => {
        const sel = liveBox.querySelector('#ww-action-target') as HTMLSelectElement;
        const targets =
          firstAction === 'cupid_link' || firstAction === 'pied_piper_charm'
            ? aliveOthers.slice(0, 2).map((p) => p.playerId)
            : [sel.value];
        const res = engine.submitNightAction(localPlayerId, firstAction, targets);
        const fb = liveBox.querySelector('#ww-action-feedback') as HTMLElement;
        fb.textContent = res.ok
          ? '✓ Máy chủ đã xác thực hành động đêm thành công!'
          : `✕ ${res.error ?? 'Hành động không hợp lệ'}`;
        fb.className = `ww-action-feedback ${res.ok ? 'ok' : 'err'}`;
        if (res.ok) {
          const freshEvents = deduplicator.filterNewEvents(engine.getAuthorizedAnimationEvents(localPlayerId));
          if (freshEvents.length > 0) {
            scene.ensureRolePreviewStage('night');
            for (const ev of freshEvents) {
              scene.triggerRoleAbilityEvent(ev);
            }
          }
        }
        syncAll();
      });
    }
  };

  /**
   * Starts a match with a selected (or random) role and immediately presents the
   * personal DTL Role Intro V1 modal from the viewer's private server projection.
   */
  const playRoleRevealSequence = (roleId?: RoleId) => {
    const chosenRole =
      roleId ?? PLAYABLE_BASE_ROLES[Math.floor(Math.random() * PLAYABLE_BASE_ROLES.length)];
    skillMenu.setActiveViewer(localPlayerId, false);
    startDemoMatch(chosenRole);
    syncAll();
  };

  const renderDeckModal = () => {
    const view = engine.getClientView(localPlayerId);
    const factions: Array<{ id: FactionId; title: string; color: string }> = [
      { id: 'villager', title: '🌿 Phe Dân Làng & Danh Hiệu (9 lá)', color: '#22c55e' },
      { id: 'werewolf', title: '🐺 Phe Ma Sói (2 lá)', color: '#ef4444' },
      { id: 'neutral', title: '🔮 Phe Trung Lập (3 lá)', color: '#a855f7' },
    ];

    deckModal.innerHTML = `
      <div class="ww-backdrop" id="ww-deck-backdrop"></div>
      <div class="ww-deck-dialog">
        <div class="ww-deck-header">
          <div>
            <h2>🐺 Bộ Thẻ Vai Trò Ma Sói (14 Lá Bài Chuẩn 512×768)</h2>
            <p>Nhấn vào bất kỳ lá bài nào để xem chi tiết kỹ năng, hoặc chạy thử hiệu ứng lật bài đầu trận & cơ chế bảo mật máy chủ.</p>
          </div>
          <div class="ww-deck-header-actions">
            <button type="button" class="btn select-btn" id="ww-start-random-reveal">🎴 Lật Bài Đầu Trận</button>
            <button type="button" class="btn" id="ww-launch-skill-match">⚔️ Vào Đêm 1 (Kỹ Năng)</button>
            <button type="button" class="btn" id="ww-toggle-chief">👑 Gán Trưởng Làng</button>
            <button type="button" class="btn danger" id="ww-deck-close">Đóng ✕</button>
          </div>
        </div>

        <div class="ww-state-toolbar">
          <span>Trạng thái xem thử thẻ:</span>
          ${(
            [
              ['normal', 'Mở (Face-up)'],
              ['facedown', 'Úp (Face-down)'],
              ['selected', 'Đang chọn'],
              ['revealed', 'Đã lật'],
              ['disabled', 'Vô hiệu'],
              ['eliminated', 'Đã bị loại'],
            ] as const
          )
            .map(
              ([id, label]) =>
                `<button type="button" class="btn-mini ${previewStateFilter === id ? 'highlight' : ''}" data-card-state="${id}">${label}</button>`
            )
            .join('')}
        </div>

        <div class="ww-deck-scroll">
          ${factions
            .map(
              (f) => `
              <section class="ww-faction-section">
                <h3 style="color:${f.color}">${f.title}</h3>
                <div class="ww-card-grid" data-faction-grid="${f.id}"></div>
              </section>
            `
            )
            .join('')}
        </div>
      </div>
    `;

    for (const f of factions) {
      const grid = deckModal.querySelector(`[data-faction-grid="${f.id}"]`) as HTMLElement;
      const roles = ALL_ROLE_IDS.filter((id) => ROLE_DEFINITIONS[id].faction === f.id);
      for (const roleId of roles) {
        const wrap = document.createElement('div');
        wrap.className = 'ww-grid-item';
        const card = createRoleCardElement({
          roleId,
          faceDown: previewStateFilter === 'facedown',
          selected: previewStateFilter === 'selected',
          revealed: previewStateFilter === 'revealed',
          disabled: previewStateFilter === 'disabled',
          eliminated: previewStateFilter === 'eliminated',
          onClick: () => openRoleDetailDialog(roleId, view),
        });
        const btnRevealThis = document.createElement('button');
        btnRevealThis.type = 'button';
        btnRevealThis.className = 'btn-mini ww-try-btn';
        btnRevealThis.textContent = '▶ Lật thử lá này';
        btnRevealThis.addEventListener('click', () => {
          deckModal.classList.add('hidden');
          playRoleRevealSequence(roleId);
        });
        wrap.appendChild(card);
        wrap.appendChild(btnRevealThis);
        grid.appendChild(wrap);
      }
    }

    const closeDeck = () => deckModal.classList.add('hidden');
    deckModal.querySelector('#ww-deck-close')?.addEventListener('click', closeDeck);
    deckModal.querySelector('#ww-deck-backdrop')?.addEventListener('click', closeDeck);
    deckModal.querySelector('#ww-start-random-reveal')?.addEventListener('click', () => {
      closeDeck();
      playRoleRevealSequence();
    });
    deckModal.querySelector('#ww-launch-skill-match')?.addEventListener('click', () => {
      closeDeck();
      skillMenu.startInteractiveDemoMatch('witch');
      syncAll();
    });
    deckModal.querySelector('#ww-toggle-chief')?.addEventListener('click', () => {
      if (!engine.getClientView(localPlayerId).selfRole) {
        startDemoMatch('villager');
        }
      engine.assignVillageChief(localPlayerId);
      syncAll();
    });
    deckModal.querySelectorAll('[data-card-state]').forEach((b) => {
      b.addEventListener('click', () => {
        previewStateFilter = b.getAttribute('data-card-state') as typeof previewStateFilter;
        renderDeckModal();
      });
    });
  };

  const openDeck = () => {
    renderDeckModal();
    deckModal.classList.remove('hidden');
  };

  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (!detailModal.classList.contains('hidden')) detailModal.classList.add('hidden');
    else deckModal.classList.add('hidden');
  });

  return { openDeck };
}
