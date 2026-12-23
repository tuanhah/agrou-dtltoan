import { CharacterPlayground } from '@/scenes/CharacterPlayground';
import {
  AnonymousVoteSnapshot,
  computePersonalWarning,
  formatVoteCountdown,
  shouldAcceptVoteSnapshot,
} from '@/werewolf/VotingHudModel';
import { WerewolfServerEngine } from '@/werewolf/WerewolfServerEngine';
import { exposeForDev, isDevToolsEnabled } from '@/dev/devMode';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';

export interface VotingHudV2Controller {
  voteChoice: (id: string) => 'picked' | 'available' | null;
  chooseCandidate: (id: string) => void;
  sync: (viewerId: string, options?: { isSpectator?: boolean; isConnected?: boolean }) => void;
  setReducedMotion: (enabled: boolean) => void;
  setConnected: (connected: boolean) => void;
  setSpectator: (spectator: boolean) => void;
  startAnonymousVoteShowcase: () => void;
  /** Closes the vote with the server result and plays the judgment scene. */
  resolveVote: () => void;
  isActive: () => boolean;
  destroy: () => void;
}

/**
 * AGROU Voting HUD V2 (Anonymous Live Aggregate Voting).
 *
 * Replaces Voting HUD V1 with:
 * - Wooden top-center countdown timer tied to server-authoritative deadline.
 * - Wooden right-side (desktop) / collapsible drawer (mobile) voting board showing ONLY
 *   candidate names and exact aggregate vote totals — ZERO voter names, avatars, or hover leaks.
 * - World-space character spotlights, ground halos & wooden overhead vote badges.
 * - Full-viewport soft pulsing personal screen-edge warning (amber at 2+, red at 3+ by default,
 *   configurable per room) displayed ONLY on the affected authenticated player's screen.
 * - Automatic warning clear on count drop, timer expiry, phase change, elimination, spectator, or disconnect.
 */
export function mountVotingHudV2(
  root: HTMLElement,
  scene: CharacterPlayground,
  engine: ClientMatchEngine,
  callbacks: {
    getActiveViewerId: () => string;
    onViewerSwitchedDev?: (viewerId: string) => void;
    onStateChanged?: () => void;
  }
): VotingHudV2Controller {
  let viewerId = callbacks.getActiveViewerId();
  let isSpectator = false;
  let isConnected = true;
  let reducedMotion = scene.roleSkillVfx.reducedMotion;
  let lastPhaseId: string | null = null;
  let lastRevision = -1;
  let lastWarningText = '';
  let lastWarningLevel: 'none' | 'amber' | 'red' = 'none';
  let lastSnapshot: AnonymousVoteSnapshot | null = null;
  let timerInterval: number | null = null;
  /** A ballot is on its way to the server. */
  let sending = false;
  let pendingVoteTargetId: string | null = null;

  // 1. Full-viewport non-interactive personal screen-edge warning glow
  const screenWarningEl = document.createElement('div');
  screenWarningEl.className = 'vhud-screen-warning';
  screenWarningEl.id = 'vhud-screen-warning';
  screenWarningEl.setAttribute('aria-hidden', 'true');
  root.appendChild(screenWarningEl);

  // 2. Main HUD Layer (visible ONLY during DAY_VOTE)
  const layer = document.createElement('div');
  layer.className = 'vhud-layer hidden';
  layer.id = 'vhud-layer';
  root.appendChild(layer);

  layer.innerHTML = `
    <div class="vhud-personal-warning" id="vhud-personal-warning" role="status" aria-live="polite" hidden></div>

    <aside class="vhud-board" id="vhud-board" aria-label="Bảng biểu quyết ẩn danh">
      <div class="vhud-board-inner">
        <div class="vhud-board-head">
          <h2 id="vhud-title">BẢNG BIỂU QUYẾT</h2>
          <span id="vhud-voted-total">0/0 đã vote</span>
        </div>
        <div class="vhud-rows" id="vhud-rows"></div>
        <div class="vhud-result" id="vhud-result">Chưa có phiếu</div>
        <div class="vhud-board-actions" id="vhud-actions">
          <div class="vhud-own-choice" id="vhud-own-choice">Phiếu của bạn: Chưa chọn</div>
          <div class="vhud-action-row">
            <button type="button" id="vhud-confirm-btn" class="vhud-wood-btn primary" disabled>Xác nhận phiếu</button>
            <div class="vhud-secondary-row">
              <button type="button" id="vhud-self-vote-btn" class="vhud-wood-btn" hidden>Tự bỏ phiếu cho mình</button>
              <button type="button" id="vhud-cancel-pick-btn" class="vhud-wood-btn" disabled>Bỏ chọn</button>
              <button type="button" id="vhud-withdraw-btn" class="vhud-wood-btn">Rút phiếu</button>
              <button type="button" id="vhud-resolve-btn" class="vhud-wood-btn">Chốt kết quả</button>
            </div>
          </div>
          <small class="vhud-status" id="vhud-status"></small>
          ${
            isDevToolsEnabled()
              ? `<label class="vhud-dev-viewer" title="Chỉ hiển thị ở bản phát triển để kiểm tra tách biệt màn hình đa client">
                   <span>DEV Góc nhìn:</span>
                   <select id="vhud-dev-viewer-select"></select>
                 </label>`
              : ''
          }
        </div>
      </div>
    </aside>
  `;

  const personalWarningEl = layer.querySelector('#vhud-personal-warning') as HTMLElement;
  const titleEl = layer.querySelector('#vhud-title') as HTMLElement;
  const votedTotalEl = layer.querySelector('#vhud-voted-total') as HTMLElement;
  const rowsEl = layer.querySelector('#vhud-rows') as HTMLElement;
  const resultEl = layer.querySelector('#vhud-result') as HTMLElement;
  const ownChoiceEl = layer.querySelector('#vhud-own-choice') as HTMLElement;
  const statusEl = layer.querySelector('#vhud-status') as HTMLElement;
  const confirmBtn = layer.querySelector('#vhud-confirm-btn') as HTMLButtonElement;
  const selfVoteBtn = layer.querySelector('#vhud-self-vote-btn') as HTMLButtonElement;
  const cancelPickBtn = layer.querySelector('#vhud-cancel-pick-btn') as HTMLButtonElement;
  const withdrawBtn = layer.querySelector('#vhud-withdraw-btn') as HTMLButtonElement;
  const resolveBtn = layer.querySelector('#vhud-resolve-btn') as HTMLButtonElement;
  const devViewerSelect = layer.querySelector('#vhud-dev-viewer-select') as HTMLSelectElement | null;

  const clearWarningUI = () => {
    screenWarningEl.className = `vhud-screen-warning${reducedMotion ? ' is-reduced-motion' : ''}`;
    personalWarningEl.hidden = true;
    personalWarningEl.className = 'vhud-personal-warning';
    if (lastWarningText !== '') {
      lastWarningText = '';
      personalWarningEl.textContent = '';
    }
    lastWarningLevel = 'none';
  };

  const updateWarningUI = (snapshot: AnonymousVoteSnapshot | null, selfIsAlive: boolean) => {
    const warn = computePersonalWarning(snapshot, {
      isAlive: selfIsAlive,
      isSpectator,
      isConnected,
      nowMs: Date.now(),
    });

    if (warn.level === 'none') {
      clearWarningUI();
      return;
    }

    const rmClass = reducedMotion ? ' is-reduced-motion' : '';
    screenWarningEl.className = `vhud-screen-warning ${warn.level}${rmClass}`;
    personalWarningEl.hidden = false;
    personalWarningEl.className = `vhud-personal-warning ${warn.level}`;
    // Update accessible live region ONLY when warning text actually changes (never per tick!)
    if (warn.messageVi !== lastWarningText || warn.level !== lastWarningLevel) {
      lastWarningText = warn.messageVi;
      lastWarningLevel = warn.level;
      personalWarningEl.textContent = warn.messageVi;
    }
  };

  /** Closes the vote on screen the moment its time is up. */
  const checkDeadline = (snapshot: AnonymousVoteSnapshot) => {
    const now = Date.now();
    if (snapshot.closed || snapshot.deadlineMs === null || now < snapshot.deadlineMs) return;
    engine.expireDayVote(now);
    sync(viewerId);
  };

  /**
   * Private local candidate selection ONLY — turns the local viewer's character to point
   * toward the candidate without casting a vote or broadcasting anything to other clients.
   */
  const handleSelectCandidate = (targetId: string) => {
    if (!isConnected || isSpectator) return;
    if (lastSnapshot?.closed) return;
    if (!engine.rules.voteAllowSelf && targetId === viewerId) {
      scene.vfx.sfx.roleEffectsAudio.play('unavailable', 0.8, viewerId);
      statusEl.textContent = 'Luật phòng không cho phép tự bỏ phiếu cho bản thân.';
      return;
    }
    if (pendingVoteTargetId === targetId) {
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
    } else {
      pendingVoteTargetId = targetId;
      scene.selectLocalPointTarget(targetId, {
        actorId: viewerId,
        source: 'vote',
        playSound: true,
        viewerId,
        allowSelf: engine.rules.voteAllowSelf,
      });
    }
    sync(viewerId);
  };

  const handleConfirmVote = () => {
    if (!isConnected || isSpectator || !pendingVoteTargetId || sending) return;
    sending = true;
    engine.run(viewerId, { cmd: 'vote', target: pendingVoteTargetId }, (res) => {
      sending = false;
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
      // Local confirmation cue ONLY — never broadcasts voter identity or pointing pose to other clients
      scene.vfx.sfx.roleEffectsAudio.play(res.ok ? 'vote_commit' : 'unavailable', 0.65, viewerId);
      sync(viewerId);
      if (!res.ok) statusEl.textContent = res.error ?? 'Không thể bỏ phiếu cho mục tiêu này.';
      else callbacks.onStateChanged?.();
    });
    if (sending) confirmBtn.disabled = true;
  };

  const handleCancelPick = () => {
    pendingVoteTargetId = null;
    scene.clearLocalPointTarget('vote');
    sync(viewerId);
  };

  const handleWithdrawVote = () => {
    if (!isConnected || isSpectator || sending) return;
    sending = true;
    engine.run(viewerId, { cmd: 'withdraw' }, (res) => {
      sending = false;
      if (res.ok) {
        pendingVoteTargetId = null;
        scene.clearLocalPointTarget('vote');
      }
      scene.vfx.sfx.roleEffectsAudio.play(res.ok ? 'target_select' : 'unavailable', 0.6, viewerId);
      sync(viewerId);
      if (!res.ok) statusEl.textContent = res.error ?? 'Không thể rút phiếu.';
      else callbacks.onStateChanged?.();
    });
    if (sending) withdrawBtn.disabled = true;
  };

  const handleResolveVote = () => {
    pendingVoteTargetId = null;
    scene.clearLocalPointTarget('vote');
    const res = engine.resolveDayVote(Date.now());
    const ev = res.judgmentEvent;

    // Immediately sync UI with authoritative server phase (NEVER delay phase transition for cinematic!)
    sync(viewerId);
    callbacks.onStateChanged?.();

    if (!ev) return;

    if (ev.outcome === 'revote_required') {
      statusEl.textContent = ev.summaryTextVi;
      scene.vfx.sfx.roleEffectsAudio.play('target_select', 0.55, viewerId);
      return;
    }

    if (ev.outcome !== 'eliminated' || ev.eliminated.length === 0) {
      // Zero votes or tie with no elimination -> NEVER start judgment cinematic!
      scene.judgmentScene.markEventSeen(ev);
      return;
    }

    // Play server-confirmed public Judgment Scene V1 locally, then broadcast strictly sanitized public event
    // to connected multiplayer peers (JudgmentEventGuard ensures idempotency & zero duplicate playback).
    scene.judgmentScene.handleServerEvent(ev, {
      viewerId,
      isSpectator,
      onComplete: () => {
        // Re-sync live post-judgment game state cleanly (eliminated player dim/spectator, next phase)
        const postView = engine.getClientView(viewerId, Date.now());
        const postAmbience =
          postView.phase === 'NIGHT'
            ? 'night'
            : postView.phase === 'DAY_DISCUSSION'
              ? 'dawn'
              : 'day';
        scene.syncWerewolfMatchStage(
          postView.players.map((p) => ({
            playerId: p.playerId,
            displayName: p.displayName,
            isAlive: p.isAlive,
            characterId: p.gender,
            seatId: p.seatId,
          })),
          postAmbience
        );
        sync(viewerId);
        callbacks.onStateChanged?.();
      },
    });
    scene.network.sendPublicJudgment(ev);
  };

  const sync = (
    nextViewerId: string,
    opts?: { isSpectator?: boolean; isConnected?: boolean }
  ) => {
    const viewerChanged = nextViewerId !== viewerId;
    if (viewerChanged) {
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
    }
    viewerId = nextViewerId;
    if (opts?.isSpectator !== undefined) isSpectator = opts.isSpectator;
    if (opts?.isConnected !== undefined) isConnected = opts.isConnected;

    const view = engine.getClientView(viewerId, Date.now());
    const snap = view.voteSnapshot;
    scene.setPublicChief(
      view.phase === 'LOBBY' ? null : (view.players.find((p) => p.isAlive && p.isVillageChief)?.playerId ?? null)
    );

    // The board and its buttons live in the sidebar and dock: one switch shows them all
    document.body.classList.toggle('is-voting', view.phase === 'DAY_VOTE' && Boolean(snap));

    // Inactive outside DAY_VOTE -> clear board, spotlights, overhead badges, private pointing & warning
    if (view.phase !== 'DAY_VOTE' || !snap) {
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
      layer.classList.add('hidden');
      clearWarningUI();
      scene.votingWorld.clear();
      lastSnapshot = null;
      lastPhaseId = null;
      lastRevision = -1;
      return;
    }

    // Stale revision guard (bypass on viewer switch or local pending target changes)
    const allowLocalRefresh =
      viewerChanged || pendingVoteTargetId !== null || lastRevision === snap.revision;
    if (!allowLocalRefresh && lastSnapshot && !shouldAcceptVoteSnapshot(lastPhaseId, lastRevision, snap)) {
      updateWarningUI(lastSnapshot, view.selfIsAlive);
      return;
    }
    lastPhaseId = snap.phaseId;
    lastRevision = snap.revision;
    lastSnapshot = snap;

    // Clear private pending target on expiry, elimination, spectator, disconnect, or invalid target
    const canInteract = !snap.closed && view.selfIsAlive && !isSpectator && isConnected;
    if (!canInteract) {
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
    } else if (
      pendingVoteTargetId &&
      !view.players.some((p) => p.playerId === pendingVoteTargetId && p.isAlive)
    ) {
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
    }

    layer.classList.remove('hidden');

    // Sync daytime village campfire stage with live match cast (preserving each player's Male/Female appearance)
    const actors = scene.syncWerewolfMatchStage(
      view.players.map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        isAlive: p.isAlive,
        characterId: p.gender,
        seatId: p.seatId,
      })),
      'day'
    );

    // Sync world-space spotlights, ground halos & overhead wooden badges
    scene.votingWorld.setReducedMotion(reducedMotion);
    scene.votingWorld.syncFromSnapshot(snap, actors, {
      viewerId,
      viewerIsAlive: canInteract,
      allowSelfVote: engine.rules.voteAllowSelf,
      onVoteTarget: handleSelectCandidate,
    });

    // Keep purely local target selection synced strictly for the authenticated viewer's
    // active pending selection: other players trigger 8-dir pointing; self triggers local ring + checkmark
    // without computing a (0,0) pointing vector or twisting the V3 seated pose.
    const localPointTargetId = canInteract ? pendingVoteTargetId : null;
    if (localPointTargetId) {
      scene.selectLocalPointTarget(localPointTargetId, {
        actorId: viewerId,
        source: 'vote',
        playSound: false,
        viewerId,
        allowSelf: engine.rules.voteAllowSelf,
      });
    } else {
      scene.clearLocalPointTarget('vote');
    }

    // Personal edge warning
    updateWarningUI(snap, view.selfIsAlive);

    // Update anonymous wooden voting board (ONLY target names + total counts — ZERO voter identity!)
    const election = snap.kind === 'chief';
    titleEl.textContent = election ? 'BẦU TRƯỞNG LÀNG' : 'BẢNG BIỂU QUYẾT';
    confirmBtn.textContent = election ? 'Bầu Trưởng Làng' : 'Xác nhận phiếu';
    votedTotalEl.textContent = `${snap.totalVoted}/${snap.eligibleVoters} đã vote`;
    rowsEl.replaceChildren();

    if (!snap.countsAuthorized) {
      const secretMsg = document.createElement('div');
      secretMsg.className = 'vhud-secret-note';
      secretMsg.textContent = '🔒 Bỏ phiếu kín — tổng phiếu sẽ hiển thị khi hết giờ.';
      rowsEl.appendChild(secretMsg);
      resultEl.textContent = 'Đang bỏ phiếu kín';
    } else {
      for (const row of snap.counts) {
        const isOwnChoice = snap.ownVoteTargetId === row.targetId;
        const isPendingChoice = pendingVoteTargetId === row.targetId;
        const canVoteRow =
          canInteract &&
          (election || row.targetId !== view.selfLoverPartnerId) &&
          (engine.rules.voteAllowSelf || row.targetId !== viewerId);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `vhud-row${row.leading ? ' is-leader' : ''}${isOwnChoice ? ' is-own-choice' : ''}${isPendingChoice ? ' is-pending-choice' : ''}`;
        btn.disabled = !canVoteRow;
        btn.dataset.targetId = row.targetId;
        btn.setAttribute('aria-label', `${row.displayName}, ${row.count} phiếu`);

        const nameSpan = document.createElement('span');
        nameSpan.className = 'vhud-row-name';
        const isSelfRow = row.targetId === viewerId;
        nameSpan.textContent = isPendingChoice
          ? `${isSelfRow ? '✓' : '👉'} ${row.displayName}`
          : row.displayName;

        const countEl = document.createElement('small');
        countEl.className = 'vhud-row-count';
        countEl.textContent = `${row.count} phiếu`;

        btn.append(nameSpan, countEl);
        if (canVoteRow) {
          btn.addEventListener('click', () => handleSelectCandidate(row.targetId));
        }
        rowsEl.appendChild(btn);
      }

      const leaders = snap.counts.filter((r) => r.leading).map((r) => r.displayName);
      resultEl.textContent = snap.closed
        ? leaders.length > 1
          ? `Đồng phiếu: ${leaders.join(', ')}`
          : leaders.length === 1
            ? `Cao nhất: ${leaders[0]} · chờ luật xử lý`
            : 'Không có phiếu'
        : `Đang dẫn: ${leaders.length > 0 ? leaders.join(', ') : 'Chưa có phiếu'}`;
    }

    const ownTarget = view.players.find((p) => p.playerId === snap.ownVoteTargetId);
    const pendingTarget = view.players.find((p) => p.playerId === pendingVoteTargetId);
    const isPendingSelf = pendingVoteTargetId === viewerId;
    const isOwnSelf = snap.ownVoteTargetId === viewerId;
    const ptState = scene.pointTarget.getState();

    ownChoiceEl.textContent = !view.selfIsAlive || isSpectator
      ? 'Chế độ khán giả (không bỏ phiếu)'
      : pendingTarget
        ? isPendingSelf
          ? `Bạn đã chọn chính mình · Chưa chốt${view.selfIsVillageChief ? ' · 👑 ×2' : ''}`
          : `Đang chọn: ${pendingTarget.displayName}${ptState.directionLabelVi ? ` (chỉ ${ptState.directionLabelVi})` : ''} · Chưa chốt${view.selfIsVillageChief ? ' · 👑 ×2' : ''}`
        : isOwnSelf
          ? `Bạn đã bỏ phiếu cho mình${view.selfIsVillageChief ? ' · 👑 Trưởng Làng (×2)' : ''}`
          : `Phiếu của bạn: ${ownTarget ? ownTarget.displayName : 'Chưa chọn'}${view.selfIsVillageChief ? ' · 👑 Trưởng Làng (×2)' : ''}`;

    statusEl.textContent = !isConnected
      ? 'Mất kết nối — đang đồng bộ lại phiên bỏ phiếu...'
      : snap.closed
        ? 'Đã hết giờ • chờ máy chủ xử lý kết quả theo luật game'
        : !view.selfIsAlive || isSpectator
          ? 'Bạn đang theo dõi phiên biểu quyết ẩn danh.'
          : pendingTarget
            ? isPendingSelf
              ? `Bạn đã chọn chính mình (chỉ mình bạn thấy) · Nhấn "${confirmBtn.textContent}" để chốt`
              : `Đang chỉ ${pendingTarget.displayName} (chỉ mình bạn thấy) · Nhấn "${confirmBtn.textContent}" để chốt`
            : ownTarget
              ? isOwnSelf
                ? 'Bạn đã bỏ phiếu cho mình · chọn người khác rồi xác nhận để đổi'
                : `Bạn đang vote ${ownTarget.displayName} · chọn người khác rồi xác nhận để đổi`
              : election
                ? 'Chọn người bạn tin nhất (có thể tự bầu mình). Phiếu Trưởng Làng tính 2 và quyết định khi hòa.'
                : 'Chọn nhân vật trên map hoặc bảng (có thể tự chọn mình) rồi xác nhận bỏ phiếu.';

    // Only the practice host closes a vote by hand; a room's vote is closed by the server
    resolveBtn.hidden = !isDevToolsEnabled() || engine.isOnline;
    const showSelfBtn = canInteract && engine.rules.voteAllowSelf;
    selfVoteBtn.hidden = !showSelfBtn;
    selfVoteBtn.disabled = !showSelfBtn || sending;
    selfVoteBtn.textContent = isPendingSelf
      ? '✓ Đã chọn mình'
      : election
        ? 'Tự bầu bản thân'
        : 'Tự bỏ phiếu cho mình';
    selfVoteBtn.classList.toggle('is-active', isPendingSelf);
    confirmBtn.disabled = !canInteract || !pendingVoteTargetId || sending;
    cancelPickBtn.disabled = !canInteract || !pendingVoteTargetId;
    withdrawBtn.disabled =
      sending ||
      snap.closed ||
      !engine.rules.voteAllowWithdraw ||
      !ownTarget ||
      !view.selfIsAlive ||
      isSpectator ||
      !isConnected;

    // Dev-only perspective switcher (NEVER rendered in production builds)
    if (devViewerSelect) {
      devViewerSelect.innerHTML = view.players
        .map(
          (p) =>
            `<option value="${p.playerId}" ${p.playerId === viewerId ? 'selected' : ''}>${p.displayName}${p.isAlive ? '' : ' (Rời làng)'}</option>`
        )
        .join('');
    }
  };

  /**
   * Starts a live 8-player daytime anonymous voting session matching the Voting HUD V2 layout
   * (`Dũng: 4 phiếu`, `Minh: 2 phiếu`, `Toàn: 1 phiếu`) using real server ballots.
   */
  const startAnonymousVoteShowcase = () => {
    const localId = scene.player.playerId;
    const localGender = scene.player.characterId === 'female' ? ('female' as const) : ('male' as const);
    const cast = [
      { playerId: localId, displayName: 'Dũng', roleId: 'villager' as const, gender: localGender },
      { playerId: 'vote_p1', displayName: 'An', roleId: 'seer' as const, gender: 'female' as const },
      { playerId: 'vote_p2', displayName: 'Bình', roleId: 'guard' as const, gender: 'male' as const },
      { playerId: 'vote_p3', displayName: 'Chi', roleId: 'witch' as const, gender: 'female' as const },
      { playerId: 'vote_p5', displayName: 'Hà', roleId: 'werewolf' as const, gender: 'male' as const },
      { playerId: 'vote_p6', displayName: 'Linh', roleId: 'hunter' as const, gender: 'female' as const },
      { playerId: 'vote_p7', displayName: 'Minh', roleId: 'cupid' as const, gender: 'male' as const },
      { playerId: 'vote_p8', displayName: 'Toàn', roleId: 'villager' as const, gender: 'female' as const },
    ];
    scene.judgmentScene.cancel();
    engine.startMatch(cast);
    for (const p of cast) engine.confirmRoleReveal(p.playerId);
    engine.beginDayDiscussion();
    engine.beginDayVote(Date.now());

    // Submit realistic server-side ballots (stored ONLY on server; clients see aggregates only!)
    // Dũng receives 4 votes (red warning), Minh receives 2 votes (amber warning), Toàn receives 1 vote (no edge warning)
    engine.submitDayVote('vote_p1', localId);
    engine.submitDayVote('vote_p2', localId);
    engine.submitDayVote('vote_p5', localId);
    engine.submitDayVote('vote_p7', localId);
    engine.submitDayVote('vote_p3', 'vote_p7');
    engine.submitDayVote('vote_p6', 'vote_p7');
    engine.submitDayVote(localId, 'vote_p8');

    viewerId = localId;
    pendingVoteTargetId = null;
    isSpectator = false;
    isConnected = true;
    callbacks.onViewerSwitchedDev?.(localId);
    sync(localId);
    callbacks.onStateChanged?.();
  };

  confirmBtn.addEventListener('click', handleConfirmVote);
  selfVoteBtn.addEventListener('click', () => handleSelectCandidate(viewerId));
  cancelPickBtn.addEventListener('click', handleCancelPick);
  withdrawBtn.addEventListener('click', handleWithdrawVote);
  resolveBtn.addEventListener('click', handleResolveVote);
  devViewerSelect?.addEventListener('change', () => {
    const nextId = devViewerSelect.value;
    callbacks.onViewerSwitchedDev?.(nextId);
    sync(nextId);
    callbacks.onStateChanged?.();
  });

  // Escape cancels pending local vote selection and restores seated pose
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !layer.classList.contains('hidden') && pendingVoteTargetId) {
      handleCancelPick();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  // Authoritative timer tick (250ms cadence — never triggers aria-live warning updates!)
  // Also acts as a strict Day/Night invariant guard: if server phase left DAY_VOTE, force-hide Voting HUD immediately.
  timerInterval = window.setInterval(() => {
    if (!layer.classList.contains('hidden')) {
      if (engine.getPhase() !== 'DAY_VOTE') {
        sync(viewerId);
        return;
      }
      if (lastSnapshot) {
        checkDeadline(lastSnapshot);
      }
    }
  }, 250);

  // Sync reduced motion with OS media query if active
  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) reducedMotion = true;
  }

  // The player menu only changes the local pending selection. Submission stays in the voting HUD.
  const voteChoice: VotingHudV2Controller['voteChoice'] = (id) => {
    if (!lastSnapshot || lastSnapshot.closed || !isConnected || isSpectator || sending) return null;
    const view = engine.getClientView(viewerId);
    if (view.phase !== 'DAY_VOTE' || !view.selfIsAlive || !view.players.some(p => p.playerId === id && p.isAlive)) return null;
    if (id === viewerId && !engine.rules.voteAllowSelf) return null;
    if (lastSnapshot.kind !== 'chief' && id === view.selfLoverPartnerId) return null;
    if (lastSnapshot.deadlineMs !== null && lastSnapshot.deadlineMs <= Date.now()) return null;
    return pendingVoteTargetId === id ? 'picked' : 'available';
  };

  const controller: VotingHudV2Controller = {
    sync,
    voteChoice,
    chooseCandidate: (id) => { if (voteChoice(id)) handleSelectCandidate(id); },
    setReducedMotion: (enabled: boolean) => {
      reducedMotion = enabled;
      scene.votingWorld.setReducedMotion(enabled);
      if (lastSnapshot) {
        const view = engine.getClientView(viewerId);
        updateWarningUI(lastSnapshot, view.selfIsAlive);
      }
    },
    setConnected: (connected: boolean) => {
      isConnected = connected;
      sync(viewerId, { isConnected: connected });
    },
    setSpectator: (spectator: boolean) => {
      isSpectator = spectator;
      sync(viewerId, { isSpectator: spectator });
    },
    startAnonymousVoteShowcase,
    resolveVote: handleResolveVote,
    isActive: () => !layer.classList.contains('hidden'),
    destroy: () => {
      window.removeEventListener('keydown', onKeyDown);
      if (timerInterval !== null) {
        window.clearInterval(timerInterval);
        timerInterval = null;
      }
      pendingVoteTargetId = null;
      scene.clearLocalPointTarget('vote');
      scene.votingWorld.clear();
      screenWarningEl.remove();
      layer.remove();
    },
  };

  // Preload wooden images lazily so board/timer never flicker on open

  exposeForDev('__VOTING_HUD_V2__', controller);

  return controller;
}
