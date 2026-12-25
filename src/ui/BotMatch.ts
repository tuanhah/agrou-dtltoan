import type { DtlUserProfile } from '@/auth/dtlAuthClient';
import { exposeForDev } from '@/dev/devMode';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import { BotMatchDirector } from '@/werewolf/BotMatchDirector';
import { getRoomConfig } from '@/werewolf/RoomConfig';
import { ROOM_PLAYERS } from '../../shared/phaseTimings.mjs';
import { deckProblem, deckSummary } from '../../shared/roleDeck.mjs';
import { RoomRules, engineRules } from '../../shared/roomRules.mjs';
import { readRoomRules, roomRulesHtml } from './RoomRules';
import './match-extras.css';
import { PLAYABLE_BASE_ROLES, ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import type { ChatVoiceHudController } from './ChatVoiceHud';
import type { StageClock } from './PhaseBanner';
import { renderMatchResult } from './ResultDialog';
import type { RoleSkillMenuController } from './RoleSkillMenu';
import type { VotingHudV2Controller } from './VotingHudV2';

export interface BotMatchController {
  openSetup: () => void;
  isActive: () => boolean;
  start: (seats: number, role?: RoleId) => void;
  stop: () => void;
  setSpeed: (speed: number) => void;
  /** The practice match's own clock; null when none runs. */
  getClock: () => StageClock | null;
  showResult: () => void;
}

/** Practice match against bots: setup dialog, pacing bar and final result. */
export function mountBotMatch(
  root: HTMLElement,
  scene: CharacterPlayground,
  engine: ClientMatchEngine,
  deps: {
    skillMenu: RoleSkillMenuController;
    votingHud: VotingHudV2Controller;
    chat?: ChatVoiceHudController;
    /** Starts the match through `begin`, then plays the card reveal and enters Night 1. */
    revealAndStart: (begin: () => void) => void;
    syncAll: () => void;
    /** Leaves the finished or stopped match. */
    showLobby: () => void;
    /** Runs once no opening or closing scene is on. */
    whenFree: (then: () => void) => void;
    getUser?: () => DtlUserProfile | null;
  }
): BotMatchController {
  const { skillMenu, votingHud, chat } = deps;
  const humanId = scene.player.playerId;
  const sandboxStrictOrder = engine.rules.strictNightTurnOrder;
  const sandboxVoteSeconds = engine.rules.dayVoteDurationSeconds;
  let lastSetup: { seats: number; role?: RoleId } = { seats: 8 };
  /** Rules picked in the setup; the room's own until then. */
  let pickedRules: RoomRules | null = null;

  const modal = document.createElement('div');
  modal.className = 'ww-deck-modal bot-modal hidden';
  modal.id = 'bot-modal';
  root.appendChild(modal);
  const closeModal = () => modal.classList.add('hidden');

  const director = new BotMatchDirector(engine, humanId, {
    changed: () => {
      deps.syncAll();
      skillMenu.playNewEvents();
    },
    resolveNight: () => {
      skillMenu.resolveNightPhase();
      deps.syncAll();
    },
    startVote: () => skillMenu.startDayVotePhase(),
    resolveVote: () => {
      votingHud.resolveVote();
      skillMenu.playNewEvents();
    },
    say: (speaker, text) =>
      chat?.pushPlayerMessage({
        senderId: speaker.playerId, senderName: speaker.displayName, gender: speaker.gender, text,
      }),
    isBusy: () => scene.judgmentScene.isActive(),
    gameOver: () => {
      deps.syncAll();
      leaveBotMode();
      deps.whenFree(showResult);
    },
  });

  chat?.onLocalVillageMessage((text) => director.hearHuman(text));

  function leaveBotMode(): void {
    document.body.classList.remove('bot-match');
    engine.rules.callEveryDealtRole = false;
    engine.rules.dayVoteDurationSeconds = sandboxVoteSeconds;
    Object.assign(engine.rules, engineRules(null));
    engine.setStrictNightTurnOrder(sandboxStrictOrder);
    skillMenu.setHostBarContent(null);
  }

  // --- Pacing bar -----------------------------------------------------------
  const getClock = (): StageClock | null => {
    const stage = director.isActive() ? director.currentStage() : null;
    if (!stage) return null;
    const view = director.humanView();
    const { speakerId } = stage;
    return {
      stage: stage.id,
      calmNight: view.calmNight,
      speaker: view.players.find((p) => p.playerId === speakerId)?.displayName,
      msLeft: stage.msLeft,
      seconds: stage.seconds,
      paused: director.paused,
      yourTurn: speakerId ? speakerId === humanId : view.phase !== 'DAY_DISCUSSION' && director.pendingHumanActions(view).length > 0,
    };
  };

  const paintBar = (bar: HTMLElement) => {
    const phase = engine.getPhase();
    bar.innerHTML = `
      <span class="shv2-host-label">Chơi với bot</span>
      ${phase === 'DAY_DISCUSSION' ? '<button type="button" class="shv2-host-btn" id="bot-vote-now">Bỏ phiếu ngay</button>' : ''}
      <button type="button" class="shv2-host-btn" id="bot-pause">${director.paused ? 'Tiếp tục' : 'Tạm dừng'}</button>
      <button type="button" class="shv2-host-btn" id="bot-speed">Tốc độ ×${director.speed}</button>
      <button type="button" class="shv2-host-btn" id="bot-stop">Dừng ván</button>`;
    bar.querySelector('#bot-vote-now')?.addEventListener('click', () => director.voteNow());
    bar.querySelector('#bot-pause')?.addEventListener('click', () => {
      director.paused = !director.paused;
      paintBar(bar);
    });
    bar.querySelector('#bot-speed')?.addEventListener('click', () => {
      director.speed = director.speed === 1 ? 3 : 1;
      paintBar(bar);
    });
    bar.querySelector('#bot-stop')?.addEventListener('click', () => {
      stop();
      deps.showLobby();
    });
  };

  window.setInterval(() => {
    if (!director.isActive()) return;
    director.tick(Date.now());
    if (!director.isActive()) {
      // Replaced by another demo while running
      if (document.body.classList.contains('bot-match')) leaveBotMode();
    }
  }, 250);

  // --- Dialogs --------------------------------------------------------------
  const start = (seats: number, role?: RoleId) => {
    lastSetup = { seats, role };
    const room = getRoomConfig();
    closeModal();
    scene.judgmentScene.cancel();
    skillMenu.cancelTargeting();
    deps.revealAndStart(() => {
      Object.assign(engine.rules, engineRules(pickedRules ?? room.rules));
      const displayName = deps.getUser?.()?.displayName?.trim() || 'Bạn';
      director.start(
        { displayName, gender: scene.player.characterId === 'female' ? 'female' : 'male' },
        seats,
        role,
        room.timings,
        room.deck && !deckProblem(room.deck, seats) ? room.deck : null
      );
      document.body.classList.add('bot-match');
      skillMenu.setHostBarContent(paintBar);
    });
  };

  const openSetup = () => {
    const { deck, maxPlayers, rules } = getRoomConfig();
    const top = maxPlayers ?? ROOM_PLAYERS.max;
    const seatOptions = Array.from({ length: top - ROOM_PLAYERS.min + 1 }, (_, i) => ROOM_PLAYERS.min + i).filter(
      (n) => !deck || !deckProblem(deck, n)
    );
    const wanted = maxPlayers ?? lastSetup.seats;
    const seatsNow = seatOptions.includes(wanted) ? wanted : seatOptions[seatOptions.length - 1];
    // A line-up picked by the host is final: only its own roles can be asked for
    const roles = PLAYABLE_BASE_ROLES.filter(
      (id) => !deck || (id === 'villager' ? deckSummary(deck, seatsNow).villagers > 0 : id in deck)
    );
    modal.classList.remove('hidden');
    modal.innerHTML = `
      <div class="ww-backdrop" data-bot-close></div>
      <div class="ww-deck-dialog bot-dialog" role="dialog" aria-modal="true" aria-labelledby="bot-title">
        <h2 id="bot-title">Luyện tập với bot</h2>
        <label>Số người chơi (tính cả bạn)
          <select id="bot-seats" class="select">${seatOptions
            .map((n) => `<option value="${n}" ${n === seatsNow ? 'selected' : ''}>${n} người</option>`)
            .join('')}</select>
        </label>
        <label>Vai của bạn
          <select id="bot-role" class="select"><option value="">Ngẫu nhiên</option>${roles.map(
            (id) => `<option value="${id}" ${id === lastSetup.role ? 'selected' : ''}>${ROLE_DEFINITIONS[id].nameVi}</option>`
          ).join('')}</select>
        </label>
        ${deck ? '<p>Ván này dùng đội hình chủ phòng đã chọn. Bớt người thì bớt Dân Làng.</p>' : ''}
        <details class="bot-rules"><summary>Luật thêm (tùy chọn)</summary>${roomRulesHtml(pickedRules ?? rules)}</details>
        <p>Bot hiểu các câu đơn giản trong khung chat, ví dụ: “Khoa là sói”, “mình soi Vy là sói”, “Huy vô tội”.</p>
        <div class="bot-actions">
          <button type="button" class="btn select-btn" id="bot-start">Bắt đầu</button>
          <button type="button" class="btn" data-bot-close>Đóng</button>
        </div>
      </div>`;
    modal.querySelectorAll('[data-bot-close]').forEach((el) => el.addEventListener('click', closeModal));
    modal.querySelector('#bot-start')?.addEventListener('click', () => {
      const seats = Number((modal.querySelector('#bot-seats') as HTMLSelectElement).value);
      const role = (modal.querySelector('#bot-role') as HTMLSelectElement).value as RoleId | '';
      pickedRules = readRoomRules(modal);
      start(seats, role || undefined);
    });
  };

  const showResult = () => {
    const view = director.humanView();
    if (!view.victory) return;
    const myBadge = deps.getUser?.()?.equip?.badge ?? null;
    renderMatchResult(
      modal,
      view,
      `
      <button type="button" class="btn select-btn" id="bot-again">Chơi lại</button>
      <button type="button" class="btn" id="bot-setup">Đổi thiết lập</button>
      <button type="button" class="btn" data-bot-close>Đóng</button>`,
      { practice: true, badgesByPlayerId: myBadge ? { [humanId]: myBadge } : undefined }
    );
    modal.querySelector('[data-bot-close]')?.addEventListener('click', () => {
      closeModal();
      deps.showLobby();
    });
    modal.querySelector('#bot-again')?.addEventListener('click', () => start(lastSetup.seats, lastSetup.role));
    modal.querySelector('#bot-setup')?.addEventListener('click', openSetup);

  };

  const stop = () => {
    closeModal();
    if (director.isActive() || document.body.classList.contains('bot-match')) {
      director.stop();
      leaveBotMode();
    }
  };

  const controller: BotMatchController = { openSetup, isActive: () => director.isActive(), start, stop, setSpeed: (speed) => { director.speed = speed; }, getClock, showResult };
  exposeForDev('__BOT_MATCH__', controller);
  return controller;
}
