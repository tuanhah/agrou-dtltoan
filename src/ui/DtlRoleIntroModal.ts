import { dtlAudio } from '@/audio/DtlAudioEngine';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import {
  ROLE_INTRO_UI_ICONS,
  RoleIntroContent,
  RoleIntroStateController,
  RoleIntroStateSnapshot,
  RoleIntroStorageLike,
  buildRoleIntroContentFromView,
  createRoleIntroState,
  extractPrivateRoleAssignment,
} from '@/werewolf/RoleIntroModel';
import { DEFAULT_WEREWOLF_RULES, WerewolfRulesConfig } from '@/werewolf/WerewolfRules';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';

export interface DtlRoleIntroModalOptions {
  /** Optional authenticated account ID used to scope sessionStorage per logged-in user */
  getAccountId?: () => string | null | undefined;
  /** Optional storage backend (defaults to window.sessionStorage; stores ONLY `"1"`, never roleId) */
  storage?: RoleIntroStorageLike | null;
  /** Called immediately after the user dismisses the modal via X, Đã hiểu, or Escape */
  onDismiss?: (meta: { matchId: string; playerId: string; wasInitialAutoOpen: boolean }) => void;
  /** Element to restore focus to when closed (e.g. personal HUD Role Card button) */
  getRestoreFocusTarget?: () => HTMLElement | null;
}

export interface DtlRoleIntroModalController {
  /**
   * Synchronizes the modal from a server-projected `ClientMatchStateView`.
   * Auto-opens ONCE per `(playerId, matchInstanceId)` when unseen.
   * Never re-opens on phase/day/night/timer/vote/chat/duplicate/reconnect after dismissal.
   */
  syncFromView: (
    view: ClientMatchStateView,
    rules?: WerewolfRulesConfig,
    opts?: { suppressAutoOpen?: boolean }
  ) => RoleIntroStateSnapshot | null;
  /**
   * Reopens the personal role guide strictly from the viewer's current private server view.
   * Does nothing for unassigned spectators (`view.selfRole === null`).
   */
  reopenFromView: (
    view: ClientMatchStateView,
    rules?: WerewolfRulesConfig,
    triggerEl?: HTMLElement | null
  ) => boolean;
  /** Closes immediately without delay, without firing skills or votes. */
  closeImmediate: () => void;
  /** Clears all in-memory private state, closes dialog, and restores input on leave/logout. */
  reset: () => void;
  /** Unmounts DOM & cleans up listeners completely. */
  destroy: () => void;
  isOpen: () => boolean;
  getSnapshot: () => RoleIntroStateSnapshot | null;
  getDialogElement: () => HTMLDialogElement;
}

function getDefaultSessionStorage(): RoleIntroStorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/**
 * DTL Role Intro V1 — Personal Role Reveal & Skill Guide Modal.
 *
 * Design & security guarantees:
 * - Preserves exact 2D forest-green & antique-gold frame, 2:3 unstretched role cards, and icons.
 * - Zero demo controls (no role picker or new-match buttons in production).
 * - Strictly reads only the viewer's private server projection (`view.selfRole`).
 * - Stores ONLY `"1"` in sessionStorage scoped to `[accountScope, matchInstanceId]` — NEVER stores `roleId`.
 * - Immediate close on X, Đã hiểu, and Escape; zero autoplay audio; full Tab focus trap + focus restore.
 * - Blocks map keyboard/pointer input ONLY on the reading client while open; never pauses server timers.
 */
export function mountDtlRoleIntroModal(
  parent: HTMLElement,
  scene: CharacterPlayground,
  options: DtlRoleIntroModalOptions = {}
): DtlRoleIntroModalController {
  const storage = options.storage !== undefined ? options.storage : getDefaultSessionStorage();

  const dialog = document.createElement('dialog');
  dialog.id = 'dtl-role-intro-dialog';
  dialog.className = 'dtl-ri-dialog';
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'dtl-ri-role-name');
  dialog.setAttribute('aria-describedby', 'dtl-ri-summary');
  dialog.innerHTML = `
    <div class="dtl-ri-frame">
      <div class="dtl-ri-corner c1" aria-hidden="true"></div>
      <div class="dtl-ri-corner c2" aria-hidden="true"></div>
      <div class="dtl-ri-corner c3" aria-hidden="true"></div>
      <div class="dtl-ri-corner c4" aria-hidden="true"></div>

      <button id="dtl-ri-close" class="dtl-ri-close" aria-label="Đóng hướng dẫn vai trò" type="button">
        <img src="${ROLE_INTRO_UI_ICONS.close}" alt="" />
      </button>

      <div class="dtl-ri-heading">
        <div class="dtl-ri-eyebrow"><i></i> VAI TRÒ CỦA BẠN <i></i></div>
        <h1 id="dtl-ri-role-name"></h1>
        <div class="dtl-ri-faction">
          <img id="dtl-ri-faction-icon" alt="" />
          <span id="dtl-ri-faction-name"></span>
        </div>
      </div>

      <div class="dtl-ri-grid">
        <div class="dtl-ri-card-side">
          <div class="dtl-ri-card-glow" aria-hidden="true"></div>
          <img id="dtl-ri-role-card" class="dtl-ri-card-img" alt="" />
          <p class="dtl-ri-private"><span class="dtl-ri-lock" aria-hidden="true">◆</span> Chỉ mình bạn nhìn thấy</p>
          <p id="dtl-ri-status-pill" class="dtl-ri-status-pill hidden" role="status"></p>
        </div>

        <div class="dtl-ri-details">
          <div class="dtl-ri-skill">
            <img id="dtl-ri-skill-icon" alt="" />
            <div>
              <small>KỸ NĂNG</small>
              <h2 id="dtl-ri-skill-name"></h2>
              <p id="dtl-ri-timing"></p>
            </div>
          </div>

          <p id="dtl-ri-summary" class="dtl-ri-summary"></p>

          <section class="dtl-ri-instructions">
            <h3>Cách sử dụng</h3>
            <ol id="dtl-ri-steps"></ol>
          </section>

          <section class="dtl-ri-goal">
            <img src="${ROLE_INTRO_UI_ICONS.check}" alt="" />
            <div>
              <h3>Điều kiện chiến thắng</h3>
              <p id="dtl-ri-win"></p>
            </div>
          </section>

          <div id="dtl-ri-supplements" class="dtl-ri-supplements hidden" aria-label="Trạng thái bổ sung"></div>

          <p class="dtl-ri-tip">
            <img src="${ROLE_INTRO_UI_ICONS.info}" alt="" />
            <span id="dtl-ri-tip"></span>
          </p>
        </div>
      </div>

      <footer class="dtl-ri-footer">
        <span>Đọc lại bất cứ lúc nào từ thẻ vai của bạn.</span>
        <button id="dtl-ri-understood" class="dtl-ri-gold-btn" type="button">
          Đã hiểu <span aria-hidden="true">›</span>
        </button>
      </footer>
    </div>
  `;

  parent.appendChild(dialog);

  const btnClose = dialog.querySelector('#dtl-ri-close') as HTMLButtonElement;
  const btnUnderstood = dialog.querySelector('#dtl-ri-understood') as HTMLButtonElement;
  const elRoleName = dialog.querySelector('#dtl-ri-role-name') as HTMLElement;
  const elFactionIcon = dialog.querySelector('#dtl-ri-faction-icon') as HTMLImageElement;
  const elFactionName = dialog.querySelector('#dtl-ri-faction-name') as HTMLElement;
  const elRoleCard = dialog.querySelector('#dtl-ri-role-card') as HTMLImageElement;
  const elStatusPill = dialog.querySelector('#dtl-ri-status-pill') as HTMLElement;
  const elSkillIcon = dialog.querySelector('#dtl-ri-skill-icon') as HTMLImageElement;
  const elSkillName = dialog.querySelector('#dtl-ri-skill-name') as HTMLElement;
  const elTiming = dialog.querySelector('#dtl-ri-timing') as HTMLElement;
  const elSummary = dialog.querySelector('#dtl-ri-summary') as HTMLElement;
  const elSteps = dialog.querySelector('#dtl-ri-steps') as HTMLOListElement;
  const elWin = dialog.querySelector('#dtl-ri-win') as HTMLElement;
  const elSupplements = dialog.querySelector('#dtl-ri-supplements') as HTMLElement;
  const elTip = dialog.querySelector('#dtl-ri-tip') as HTMLElement;

  let stateController: RoleIntroStateController | null = null;
  let activeScopeKey = '';
  let activeRawPlayerId = '';
  let activeMatchId = '';
  let openedByAutoAssign = false;
  let restoreFocusEl: HTMLElement | null = null;
  let savedKeyboardEnabled: boolean | null = null;
  let destroyed = false;

  const computeStorageScopePlayerId = (viewerId: string): string => {
    const accountId = options.getAccountId?.()?.trim();
    if (accountId && accountId !== viewerId) {
      return `${accountId}::${viewerId}`;
    }
    return accountId || viewerId;
  };

  const lockMapInputForReading = (): void => {
    const kb = scene?.input?.keyboard;
    if (kb && savedKeyboardEnabled === null) {
      savedKeyboardEnabled = kb.enabled;
      kb.enabled = false;
    }
  };

  const unlockMapInputAfterReading = (): void => {
    const kb = scene?.input?.keyboard;
    if (kb && savedKeyboardEnabled !== null) {
      const appHidden = document.getElementById('app')?.classList.contains('hidden');
      kb.enabled = appHidden ? false : savedKeyboardEnabled;
    }
    savedKeyboardEnabled = null;
  };

  const renderContent = (content: RoleIntroContent): void => {
    dialog.style.setProperty('--dtl-ri-faction', content.factionColor);
    dialog.dataset.roleId = content.roleId;
    dialog.dataset.faction = content.factionKey;

    elRoleName.textContent = content.nameVi;
    elFactionName.textContent = content.factionLabelVi;
    elFactionIcon.src = content.factionIconUrl;
    elRoleCard.src = content.cardUrl;
    elRoleCard.alt = `Thẻ vai ${content.nameVi}`;

    elSkillIcon.src = content.skillIconUrl;
    elSkillName.textContent = content.skillNameVi;
    elTiming.textContent = content.timingVi;
    elSummary.textContent = content.summaryVi;
    elWin.textContent = content.winVi;
    elTip.textContent = content.tipVi;

    elSteps.replaceChildren(
      ...content.stepsVi.map((stepText) => {
        const li = document.createElement('li');
        li.textContent = stepText;
        return li;
      })
    );

    if (content.eliminatedNoticeVi) {
      elStatusPill.textContent = content.eliminatedNoticeVi;
      elStatusPill.classList.remove('hidden');
    } else {
      elStatusPill.textContent = '';
      elStatusPill.classList.add('hidden');
    }

    if (content.supplements.length > 0) {
      elSupplements.replaceChildren(
        ...content.supplements.map((supp) => {
          const card = document.createElement('div');
          card.className = 'dtl-ri-supp-item';
          const img = document.createElement('img');
          img.src = supp.iconUrl;
          img.alt = '';
          const body = document.createElement('div');
          const title = document.createElement('strong');
          title.textContent = supp.titleVi;
          const desc = document.createElement('p');
          desc.textContent = supp.bodyVi;
          body.append(title, desc);
          card.append(img, body);
          return card;
        })
      );
      elSupplements.classList.remove('hidden');
    } else {
      elSupplements.replaceChildren();
      elSupplements.classList.add('hidden');
    }
  };

  const openDialogVisual = (faction?: 'village' | 'wolf' | 'neutral'): void => {
    if (destroyed) return;
    if (!dialog.open) {
      lockMapInputForReading();
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
      dialog.scrollTop = 0;
      btnUnderstood.focus({ preventScroll: true });
      if (dtlAudio.getTelemetry().unlocked && faction) {
        dtlAudio.playPhase(
          faction === 'wolf'
            ? 'role_reveal_werewolf'
            : faction === 'neutral'
              ? 'role_reveal_neutral'
              : 'role_reveal_villager'
        );
      }
    }
  };

  const isFocusableVisible = (el: HTMLElement | null): el is HTMLElement =>
    Boolean(
      el &&
        document.contains(el) &&
        !el.hasAttribute('disabled') &&
        el.offsetParent !== null
    );

  const restoreFocusTarget = (): void => {
    if (destroyed) {
      restoreFocusEl = null;
      return;
    }
    const candidate = isFocusableVisible(restoreFocusEl) ? restoreFocusEl : null;
    const fallback = options.getRestoreFocusTarget?.() ?? null;
    const target = candidate ?? (isFocusableVisible(fallback) ? fallback : null);
    restoreFocusEl = null;
    if (target) {
      target.focus({ preventScroll: true });
    }
  };

  const closeDialogVisual = (restoreFocus: boolean): void => {
    if (dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
    unlockMapInputAfterReading();
    if (restoreFocus) {
      restoreFocusTarget();
    } else {
      restoreFocusEl = null;
    }
  };

  const closeImmediate = (): void => {
    if (destroyed) return;
    const wasAuto = openedByAutoAssign;
    const matchId = activeMatchId;
    const playerId = activeRawPlayerId;
    const wasOpen = dialog.open || Boolean(stateController?.snapshot().open);
    const savedRestoreEl = restoreFocusEl;

    openedByAutoAssign = false;
    stateController?.close();
    closeDialogVisual(false);

    if (wasOpen && matchId && playerId) {
      options.onDismiss?.({
        matchId,
        playerId,
        wasInitialAutoOpen: wasAuto,
      });
    }

    // Restore focus AFTER onDismiss so a newly revealed HUD Role Card is focusable immediately
    restoreFocusEl = savedRestoreEl;
    restoreFocusTarget();
  };

  // Focus trap (Tab / Shift+Tab stays strictly inside dialog) + Escape handling
  const onDialogKeydown = (e: KeyboardEvent): void => {
    if (!dialog.open) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeImmediate();
      return;
    }

    if (e.key === 'Tab') {
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !dialog.contains(active)) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else {
        if (!active || active === last || !dialog.contains(active)) {
          e.preventDefault();
          first.focus({ preventScroll: true });
        }
      }
    }
  };

  const onDialogCancel = (e: Event): void => {
    e.preventDefault();
    closeImmediate();
  };

  // Never let clicks inside modal or backdrop leak down to Phaser pointer handlers
  const stopPointerPropagation = (e: Event): void => {
    e.stopPropagation();
  };

  btnClose.addEventListener('click', closeImmediate);
  btnUnderstood.addEventListener('click', closeImmediate);
  dialog.addEventListener('cancel', onDialogCancel);
  dialog.addEventListener('keydown', onDialogKeydown);
  dialog.addEventListener('pointerdown', stopPointerPropagation);

  const ensureStateFor = (viewerId: string, matchId: string): RoleIntroStateController => {
    const scopePlayerId = computeStorageScopePlayerId(viewerId);
    const scopeKey = `${scopePlayerId}|||${matchId}`;
    if (!stateController || activeScopeKey !== scopeKey) {
      if (dialog.open) {
        closeDialogVisual(false);
      }
      stateController?.reset();
      activeScopeKey = scopeKey;
      activeRawPlayerId = viewerId;
      activeMatchId = matchId;
      stateController = createRoleIntroState({
        playerId: scopePlayerId,
        matchId,
        storage,
      });
    }
    return stateController;
  };

  const syncFromView = (
    view: ClientMatchStateView,
    rules: WerewolfRulesConfig = DEFAULT_WEREWOLF_RULES,
    opts?: { suppressAutoOpen?: boolean }
  ): RoleIntroStateSnapshot | null => {
    if (destroyed) return null;

    const assignment = extractPrivateRoleAssignment(view);
    if (!assignment) {
      // Unassigned spectator or LOBBY: ensure modal is closed and private role state is cleared
      if (dialog.open) {
        closeDialogVisual(false);
      }
      stateController?.reset();
      activeScopeKey = '';
      activeRawPlayerId = '';
      activeMatchId = '';
      openedByAutoAssign = false;
      return null;
    }

    const ctrl = ensureStateFor(assignment.playerId, assignment.matchId);
    const prevSnap = ctrl.snapshot();
    const scopedPlayerId = computeStorageScopePlayerId(assignment.playerId);

    const nextSnap = ctrl.receive({
      playerId: scopedPlayerId,
      matchId: assignment.matchId,
      roleId: assignment.roleId,
      revision: assignment.revision,
    });

    const content = buildRoleIntroContentFromView(view, rules);
    if (content) {
      renderContent(content);
    }

    if (nextSnap.open) {
      if (opts?.suppressAutoOpen) {
        // Keep modal closed when explicitly suppressed (e.g. Role Lab quick switching) without clearing role
        ctrl.close();
      } else if (!dialog.open) {
        openedByAutoAssign = !prevSnap.seen;
        if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
          restoreFocusEl = document.activeElement;
        }
        openDialogVisual(content?.factionKey);
      }
    } else if (!nextSnap.open && dialog.open) {
      closeDialogVisual(false);
    }

    return ctrl.snapshot();
  };

  const reopenFromView = (
    view: ClientMatchStateView,
    rules: WerewolfRulesConfig = DEFAULT_WEREWOLF_RULES,
    triggerEl?: HTMLElement | null
  ): boolean => {
    if (destroyed) return false;
    const assignment = extractPrivateRoleAssignment(view);
    if (!assignment) {
      // Never open for unassigned spectators or LOBBY
      return false;
    }

    const ctrl = ensureStateFor(assignment.playerId, assignment.matchId);
    const scopedPlayerId = computeStorageScopePlayerId(assignment.playerId);
    ctrl.receive({
      playerId: scopedPlayerId,
      matchId: assignment.matchId,
      roleId: assignment.roleId,
      revision: assignment.revision,
    });

    const content = buildRoleIntroContentFromView(view, rules);
    if (!content) return false;

    const snap = ctrl.reopen();
    if (!snap.open) return false;

    renderContent(content);
    openedByAutoAssign = false;
    restoreFocusEl =
      triggerEl ??
      (document.activeElement instanceof HTMLElement && document.activeElement !== document.body
        ? document.activeElement
        : null);
    openDialogVisual(content.factionKey);
    return true;
  };

  const reset = (): void => {
    openedByAutoAssign = false;
    activeScopeKey = '';
    activeRawPlayerId = '';
    activeMatchId = '';
    stateController?.reset();
    stateController = null;
    closeDialogVisual(false);
  };

  const destroy = (): void => {
    if (destroyed) return;
    reset();
    destroyed = true;
    btnClose.removeEventListener('click', closeImmediate);
    btnUnderstood.removeEventListener('click', closeImmediate);
    dialog.removeEventListener('cancel', onDialogCancel);
    dialog.removeEventListener('keydown', onDialogKeydown);
    dialog.removeEventListener('pointerdown', stopPointerPropagation);
    dialog.remove();
  };

  return {
    syncFromView,
    reopenFromView,
    closeImmediate,
    reset,
    destroy,
    isOpen: () => !destroyed && dialog.open,
    getSnapshot: () => stateController?.snapshot() ?? null,
    getDialogElement: () => dialog,
  };
}
