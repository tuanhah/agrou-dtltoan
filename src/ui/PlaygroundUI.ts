import type { DtlRoomSummary, DtlUserProfile } from '@/auth/dtlAuthClient';
import { isDevToolsEnabled } from '@/dev/devMode';
import type { ByeReason, RoomSnapshot } from '@/online/protocol';
import { RoomNetwork } from '@/online/RoomNetwork';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { mountChatVoiceHud } from './ChatVoiceHud';
import { CinematicsController, mountCinematics } from './Cinematics';
import { GameHud, mountGameHud } from './GameHud';
import type { GameShell } from './GameShell';
import { openHandbook } from './Handbook';
import { mountJournal } from './Journal';
import { closeGameModals } from './kit/kit';
import { mountMapPan } from './MapPan';
import { mountNightCard } from './NightCard';
import { PlayerMenuController, mountPlayerMenu } from './PlayerMenu';
import { mountWerewolfRoleUI } from './RoleCardSystem';
import type { SocialUI } from './SocialUI';
import { mountTouchControls } from './TouchControls';

export interface PlaygroundUIHooks {
  getUser: () => DtlUserProfile | null;
  onUserUpdated?: (user: DtlUserProfile) => void;
  onOpenSettings: () => void;
  onLeave: () => void;
  onOpenProfile: () => void;
  notify: (text: string) => void;
  social: SocialUI;
  /** The server sent newer room data. */
  onRoomChanged: (room: RoomSnapshot) => void;
  /** The server ended this player's stay; there is no way back in without joining again. */
  onRoomClosed: (reason: ByeReason) => void;
}

export interface PlaygroundUIController {
  /** Shows a room (joining it on the server's socket), or practice without one. */
  enterRoom: (room: DtlRoomSummary | null) => void;
  onLeaveMatch: () => void;
  /** The setup of a practice match with bots. */
  openBotSetup: () => void;
}

/** Puts the parts of the game screen into the page frame and connects them to the room. */
export function mountPlaygroundUI(
  overlay: HTMLElement,
  shell: GameShell,
  scene: CharacterPlayground,
  hooks: PlaygroundUIHooks
): PlaygroundUIController {
  const net = scene.network instanceof RoomNetwork ? scene.network : null;
  const me = scene.player.playerId;
  let hud: GameHud | null = null;
  let cinematics: CinematicsController | null = null;
  let playerMenu: PlayerMenuController | null = null;
  const holdsDialogs = () => {
    cinematics?.sync();
    return cinematics?.holdsDialogs() ?? false;
  };

  const chat = mountChatVoiceHud(overlay, scene, { onUnreadChanged: (n) => hud?.setUnread(n) });
  const ui = mountWerewolfRoleUI(overlay, shell.self, scene, chat, {
    getAccountId: () => hooks.getUser()?.userId ?? null,
    getUser: hooks.getUser,
    onChanged: () => {
      hud?.refresh();
      journal?.sync();
    },
    holdsDialogs,
  });
  const $ = (id: string) => shell.root.querySelector<HTMLElement>(`#${id}`)!;
  const journal = mountJournal(ui.engine, {
    me, button: $('gh-journal'), getAccountId: () => hooks.getUser()?.userId ?? null,
  });
  hud = mountGameHud(shell, scene, {
    net, engine: ui.engine, skillMenu: ui.skillMenu, botMatch: ui.botMatch, chat,
    getUser: hooks.getUser, onUserUpdated: hooks.onUserUpdated, onSettings: hooks.onOpenSettings, onLeave: hooks.onLeave,
    onProfile: hooks.onOpenProfile, notify: hooks.notify, holdsDialogs,
    onPlayerMenu: (id, at) => playerMenu?.open(id, at),
  });
  playerMenu = mountPlayerMenu(scene, {
    net, engine: ui.engine, skillMenu: ui.skillMenu, votingHud: ui.votingHud, socialUI: hooks.social, journal, toast: hooks.notify,
  });
  const nightCard = mountNightCard(shell.root, { engine: ui.engine, skillMenu: ui.skillMenu });
  cinematics = mountCinematics(shell.mapUi, scene, {
    engine: ui.engine, net, getViewer: () => ui.skillMenu.getActiveViewerId(), getStage: () => hud?.stage() ?? null, onDone: () => ui.syncAll(),
  });
  // Night turns change on the clock, not only with a message
  window.setInterval(() => {
    cinematics?.sync();
    nightCard.sync();
  }, 250);
  $('gh-friends').addEventListener('click', hooks.social.openFriends);
  $('gh-guide').addEventListener('click', () => openHandbook({ playWithBots: net?.inRoom ? undefined : () => ui.botMatch.openSetup() }));
  hooks.social.setBusyCheck(() => scene.judgmentScene.isActive() || holdsDialogs());
  hooks.social.onCount((n) => {
    const dot = $('gh-friends').querySelector<HTMLElement>('.k-dot')!;
    dot.hidden = n === 0;
    dot.textContent = String(n);
  });
  const closeExtras = () => {
    playerMenu?.close();
    journal.close();
    cinematics?.reset();
    closeGameModals();
  };

  // The modules draw themselves; the frame decides where each part goes
  const place = (slot: HTMLElement, ...ids: string[]) => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) slot.append(el);
    }
  };
  place(shell.voice, 'cv-voice-dock');
  place(shell.sidebar, 'vhud-board', 'cv-chat-panel');
  place(shell.actions, 'rfx-skill-menu', 'vhud-actions');
  place(shell.mapUi, 'vhud-personal-warning', 'cv-top-speaker-pill', 'shv2-public-toast', 'shv2-host', 'lg-peek-overlay');

  mountMapPan(shell, scene);
  mountTouchControls(shell, scene);

  if (import.meta.env.DEV && isDevToolsEnabled()) {
    void import('@/dev/DevTools').then(({ mountDevTools }) => mountDevTools(overlay, scene, ui));
  }

  let seated = false;
  const takeSeat = () => {
    const mine = net?.room?.members.find((m) => m.id === me);
    if (!mine || seated || net?.room?.matchActive || net?.match) return;
    seated = true;
    scene.sitAtLobbySlot(mine.slot);
  };
  net?.on('room', (room) => {
    hooks.onRoomChanged(room);
    scene.syncRoomBadges(room.members);
    takeSeat();
    hud?.refresh();
  });
  net?.on('match', (m) => {
    // Back from a match the stage is cleared, then everybody takes their own bench again
    seated = false;
    if (!m) takeSeat();
  });
  net?.on('status', () => hud?.refresh());
  net?.on('notice', hooks.notify);
  net?.on('seatTaken', () => {
    scene.togglePlayerSit();
    hooks.notify('Ghế này đã có người ngồi.');
  });
  net?.on('bye', hooks.onRoomClosed);

  return {
    openBotSetup: () => ui.botMatch.openSetup(),
    enterRoom: (room) => {
      seated = false;
      closeExtras();
      hud?.reset();
      chat.resetRoom();
      if (room) net?.joinRoom(room.code, me);
      else net?.leaveRoom();
      ui.syncAll();
    },
    onLeaveMatch: () => {
      closeExtras();
      net?.leaveRoom();
      ui.resetMatchSession();
      chat.resetRoom();
      hud?.reset();
    },
  };
}
