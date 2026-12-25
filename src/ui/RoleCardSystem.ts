import type { DtlUserProfile } from '@/auth/dtlAuthClient';
import { exposeForDev } from '@/dev/devMode';
import { ClientMatchEngine } from '@/online/ClientMatchEngine';
import { RoomNetwork } from '@/online/RoomNetwork';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { CARD_BACK_IMAGE, ROLE_DEFINITIONS } from '@/werewolf/RoleDefinitions';
import { getRoleIntroCardUrl } from '@/werewolf/RoleIntroModel';
import { BotMatchController, mountBotMatch } from './BotMatch';
import type { ChatVoiceHudController } from './ChatVoiceHud';
import { DtlRoleIntroModalController, mountDtlRoleIntroModal } from './DtlRoleIntroModal';
import { esc } from './ResultDialog';
import { RoleSkillMenuController, mountRoleSkillMenu } from './RoleSkillMenu';
import { VotingHudV2Controller, mountVotingHudV2 } from './VotingHudV2';

/** A development panel that follows the match and keeps the role guide from popping up. */
export interface DevPanel {
  isOpen: () => boolean;
  refresh: () => void;
  close: () => void;
}

export interface WerewolfUI {
  engine: ClientMatchEngine;
  skillMenu: RoleSkillMenuController;
  votingHud: VotingHudV2Controller;
  botMatch: BotMatchController;
  roleIntro: DtlRoleIntroModalController;
  /** Repaints role card, skills, vote, chat rights and role guide from the current view. */
  syncAll: (opts?: { playUnlockCue?: boolean }) => void;
  /** Ends whatever match is shown and brings the lobby back. */
  resetMatchSession: () => void;
  attachDevPanel: (panel: DevPanel) => void;
}

/** Everything a match shows, for a room's match and for practice alike: both read one engine. */
export function mountWerewolfRoleUI(
  root: HTMLElement,
  selfSlot: HTMLElement,
  scene: CharacterPlayground,
  chat: ChatVoiceHudController,
  opts: {
    getAccountId?: () => string | null | undefined;
    getUser?: () => DtlUserProfile | null;
    onChanged: () => void;
    /** An opening or closing scene is on; the role card waits for it. */
    holdsDialogs?: () => boolean;
  }
): WerewolfUI {
  const net = scene.network instanceof RoomNetwork ? scene.network : null;
  const engine = new ClientMatchEngine(net, `practice_${Date.now()}`, {
    // Labs try every role at once; bot matches and rooms run the strict order
    strictNightTurnOrder: false,
  });
  const me = scene.player.playerId;
  let faceDown = false;
  /** The confirmation is on its way to the server. */
  let confirming = false;
  let devPanel: DevPanel | null = null;
  let skillMenu!: RoleSkillMenuController;
  let votingHud!: VotingHudV2Controller;
  const viewer = () => skillMenu?.getActiveViewerId() ?? me;

  // --- Own role card ------------------------------------------------------------------
  const card = document.createElement('div');
  card.className = 'gh-role-card';
  card.id = 'ww-hud-dock';
  card.hidden = true;
  selfSlot.append(card);

  const openGuide = (trigger: HTMLElement) => {
    const view = engine.getClientView(viewer());
    if (view.selfRole) roleIntro.reopenFromView(view, engine.rules, trigger);
  };

  const renderCard = () => {
    const view = engine.getClientView(viewer());
    card.hidden = !view.selfRole || view.phase === 'LOBBY' || view.phase === 'ROLE_REVEAL';
    if (card.hidden || !view.selfRole) {
      card.innerHTML = '';
      return;
    }
    const def = ROLE_DEFINITIONS[view.selfRole];
    const name = view.players.find((p) => p.playerId === view.viewerId)?.displayName ?? '';
    const tags = [
      !view.selfIsAlive && 'Đã chết',
      view.selfIsVillageChief && 'Trưởng Làng ×2',
      view.selfLoverPartnerId && 'Cặp Đôi',
    ].filter(Boolean);
    card.innerHTML = `
      <button type="button" class="gh-role-art" id="ww-hud-role-card-btn" aria-label="Mở hướng dẫn vai của bạn">
        <img src="${faceDown ? CARD_BACK_IMAGE : getRoleIntroCardUrl(view.selfRole)}" alt="" /></button>
      <div class="gh-role-text">
        <b>${esc(name)}${faceDown ? '' : `<u> · </u><i class="ww-hud-role-name">${def.nameVi}</i>`}</b>
        <small>${faceDown ? 'Vai đang được giấu' : tags.length ? tags.join(' · ') : 'Vai riêng của bạn'}</small>
        <span><button type="button" class="gh-link" id="ww-hud-info">Xem kỹ năng ›</button>
          <button type="button" class="gh-link" id="ww-hud-flip" title="Giấu hoặc mở lá bài">${faceDown ? 'Mở' : 'Giấu'}</button></span>
      </div>`;
    for (const id of ['ww-hud-role-card-btn', 'ww-hud-info']) {
      const btn = card.querySelector<HTMLElement>(`#${id}`)!;
      btn.addEventListener('click', () => openGuide(btn));
    }
    card.querySelector('#ww-hud-flip')?.addEventListener('click', () => {
      faceDown = !faceDown;
      scene.vfx.sfx.playCardFlip();
      renderCard();
    });
  };

  // --- Keeping every part on the same view ---------------------------------------------
  const syncChat = () => {
    const view = engine.getClientView(viewer());
    const inMatch = view.phase !== 'LOBBY';
    chat.syncFromMatchState({
      matchPhase: view.phase,
      isAlive: !inMatch || view.selfIsAlive,
      isSpectator: inMatch && !view.selfIsAlive,
      dayNumber: view.dayNumber,
      nightNumber: view.nightNumber,
      isEliminatedPlayer: engine.canUseGhostChannel(viewer()),
    });
  };

  const syncRest = () => {
    const held = Boolean(opts.holdsDialogs?.());
    renderCard();
    votingHud.setReducedMotion(scene.roleSkillVfx.reducedMotion);
    votingHud.sync(viewer());
    syncChat();
    devPanel?.refresh();
    const view = engine.getClientView(viewer());
    if (view.phase === 'GAME_OVER' && roleIntro.isOpen()) {
      roleIntro.closeImmediate();
    }
    roleIntro.syncFromView(view, engine.rules, {
      // Never cover a running vote or end-of-match result with a role guide
      suppressAutoOpen:
        Boolean(devPanel?.isOpen()) ||
        held ||
        view.phase === 'GAME_OVER' ||
        (view.phase === 'DAY_VOTE' && view.selfRoleConfirmed),
    });
    // The match waits for this player's confirmation: the guide must be there to give it, even if
    // the browser remembers having shown it (a reload before the confirmation arrived)
    if (view.phase === 'ROLE_REVEAL' && !view.selfRoleConfirmed && !confirming && !roleIntro.isOpen() && !devPanel?.isOpen() && !held) {
      roleIntro.reopenFromView(view, engine.rules);
    }
    opts.onChanged();
  };

  const syncAll: WerewolfUI['syncAll'] = (syncOpts) => {
    skillMenu.refresh(syncOpts);
    syncRest();
  };

  const roleIntro = mountDtlRoleIntroModal(root, scene, {
    getAccountId: opts.getAccountId,
    getRestoreFocusTarget: () => card.querySelector<HTMLElement>('#ww-hud-role-card-btn'),
    onDismiss: ({ playerId }) => {
      // Later the guide is only read again; closing it changes nothing in the match
      if (engine.getPhase() !== 'ROLE_REVEAL') return;
      confirming = true;
      engine.run(playerId, { cmd: 'confirmRole' }, () => {
        confirming = false;
        if (!engine.isOnline) engine.beginNight();
        faceDown = false;
        syncAll();
      });
    },
  });
  exposeForDev('__ROLE_INTRO__', roleIntro);

  skillMenu = mountRoleSkillMenu(root, scene, engine, () => syncRest());
  votingHud = mountVotingHudV2(root, scene, engine, {
    getActiveViewerId: viewer,
    onViewerSwitchedDev: (nextId) => skillMenu.setActiveViewer(nextId, false),
    onStateChanged: () => syncAll(),
  });

  /** Clears what the last match left on screen; the room itself stays. */
  const showLobby = () => {
    devPanel?.close();
    skillMenu.cancelTargeting();
    skillMenu.getLittleGirlPeekOverlay().hideImmediate();
    scene.judgmentScene.cancel();
    roleIntro.reset();
    engine.endPractice();
    faceDown = false;
    scene.clearMatchStage();
    syncAll();
  };

  const botMatch = mountBotMatch(root, scene, engine, {
    skillMenu,
    votingHud,
    chat,
    revealAndStart: (begin) => {
      devPanel?.close();
      skillMenu.setActiveViewer(me, false);
      begin();
      syncAll();
    },
    syncAll,
    showLobby,
    whenFree: (then) => {
      const wait = () => {
        if (opts.holdsDialogs?.()) window.setTimeout(wait, 150);
        else then();
      };
      wait();
    },
    getUser: opts.getUser,
  });

  // --- The room's match -----------------------------------------------------------------
  let shownMatch = '';
  net?.on('match', (m) => {
    if (!m) {
      if (shownMatch) showLobby();
      shownMatch = '';
      return;
    }
    if (m.view.matchId !== shownMatch) {
      shownMatch = m.view.matchId;
      skillMenu.setActiveViewer(me, false);
      // Coming back mid-match: do not replay what already happened
      skillMenu.markEventsSeen();
    }
    syncAll();
    skillMenu.playNewEvents();
  });
  net?.on('emote', ({ id, emote }) => {
    if (id !== me) scene.playRemoteEmote(id, emote);
  });
  net?.on('status', (status) => {
    if (status === 'offline') return;
    chat.setConnected(status === 'online');
    votingHud.setConnected(status === 'online');
  });

  // The scene draws only this viewer's projection and sends movement wishes, never positions
  scene.bindSeatGhostSource({
    getView: (nowMs) => engine.getSeatGhostView(viewer(), nowMs),
    moveGhost: (dx, dy, dtMs) => {
      engine.submitGhostMove(viewer(), dx, dy, dtMs);
    },
  });

  return {
    engine, skillMenu, votingHud, botMatch, roleIntro, syncAll,
    resetMatchSession: () => {
      shownMatch = '';
      botMatch.stop();
      showLobby();
    },
    attachDevPanel: (panel) => {
      devPanel = panel;
    },
  };
}
