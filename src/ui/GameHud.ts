import { dtlAudio, DtlMusicMood } from '@/audio/DtlAudioEngine';
import { DtlUserProfile, fetchCurrentSession } from '@/auth/dtlAuthClient';
import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { EmoteDispatcher } from '@/characters/EmoteDispatcher';
import { UNIVERSAL_EMOTE_LIST, UniversalSlotKey } from '@/characters/UniversalAnimationLibrary';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { RoomMember } from '@/online/protocol';
import type { RoomNetwork } from '@/online/RoomNetwork';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { STAGES } from '@/werewolf/PhaseSchedule';
import { ROLE_DEFINITIONS } from '@/werewolf/RoleDefinitions';
import type { ClientMatchStateView } from '@/werewolf/WerewolfServerEngine';
import type { BotMatchController } from './BotMatch';
import { voiceSettings } from '@/multiplayer/VoiceSettings';
import { CHAT_VOICE_PATHS } from '@/werewolf/ChatVoiceRuntime';
import type { ChatVoiceHudController } from './ChatVoiceHud';
import type { GameShell } from './GameShell';
import { mountHudWindows } from './HudWindows';
import { StageClock, mountPhaseBanner } from './PhaseBanner';
import { formatNumberVi } from './DtlLobbyModals';
import { buzz } from './PlayerPrefs';
import { rolesHtml } from './RolesInPlay';
import { esc, renderMatchResult, updateResultRewardStatus } from './ResultDialog';
import type { RoleSkillMenuController } from './RoleSkillMenu';
import { IS_TOUCH } from './touchScreen';

export interface GameHudDeps {
  net: RoomNetwork | null;
  engine: ClientMatchEngine;
  skillMenu: RoleSkillMenuController;
  botMatch: BotMatchController;
  chat: ChatVoiceHudController;
  getUser: () => DtlUserProfile | null;
  onUserUpdated?: (user: DtlUserProfile) => void;
  onSettings: () => void;
  onLeave: () => void;
  onProfile: () => void;
  /** Opens the menu of another player; `at` in page pixels. */
  onPlayerMenu: (id: string, at: { x: number; y: number }) => void;
  /** A closing scene is on; the result waits for it. */
  holdsDialogs: () => boolean;
  notify: (text: string) => void;
}

export interface GameHud {
  /** The stage the clock is counting now. */
  stage: () => string | null;
  /** Repaints everything from the current room and match. */
  refresh: () => void;
  setUnread: (count: number) => void;
  /** Closes drawers and dialogs left from the previous room. */
  reset: () => void;
}

const TICK_MS = 250;
const HAS_KEYS = !IS_TOUCH;
const LOBBY_HINT = HAS_KEYS ? 'WASD di chuyển · Shift chạy · Space nhảy · E ngồi/đứng' : 'Kéo cần để đi · Chạm ghế để ngồi · Chạm nhân vật để thả cảm xúc';
const pad = (n: number) => String(n).padStart(2, '0');

/** Header, player list, lobby actions, emotes and hints around the map. */
export function mountGameHud(shell: GameShell, scene: CharacterPlayground, deps: GameHudDeps): GameHud {
  const { net, engine, skillMenu, botMatch, chat } = deps;
  const me = scene.player.playerId;

  const roster = document.createElement('section');
  roster.className = 'gh-panel gh-roster';
  roster.innerHTML = `
    <div class="gh-section-head"><h2>Người chơi</h2><span id="gh-roster-count"></span></div>
    <div class="gh-seats" id="gh-seats"></div>
    <p id="gh-roster-note"></p>
    <div class="gh-roles" id="gh-roles"></div>`;
  shell.sidebar.prepend(roster);

  const lobbySelf = document.createElement('button');
  lobbySelf.type = 'button';
  lobbySelf.className = 'gh-self-card';
  lobbySelf.title = 'Hồ sơ của bạn';
  shell.self.append(lobbySelf);

  shell.emotes.innerHTML = `
    <button type="button" class="gh-emote-toggle" id="gh-emote-toggle" aria-label="Cảm xúc" aria-expanded="false">😄</button>
    <div class="gh-emote-box"><div class="gh-dock-label">Cảm xúc</div>
      <div class="gh-emote-grid">${UNIVERSAL_EMOTE_LIST.map(
        (e) => `<button type="button" class="gh-emote" data-slot="${e.slot}" title="${e.label} (${e.slot})" aria-label="${e.label}"><kbd>${e.slot}</kbd><span>${e.icon}</span></button>`
      ).join('')}</div></div>`;

  const lobbyActions = document.createElement('div');
  lobbyActions.className = 'gh-lobby-actions';
  shell.actions.prepend(lobbyActions);

  const banner = mountPhaseBanner(shell.mapUi);
  const resultModal = document.createElement('div');
  resultModal.className = 'ww-deck-modal bot-modal hidden';
  resultModal.id = 'gh-result';
  document.getElementById('ui-overlay')?.append(resultModal);

  const $ = <T extends HTMLElement = HTMLElement>(id: string) => shell.root.querySelector(`#${id}`) as T;
  const seatsEl = $('gh-seats');
  const speaking = new Set<string>();
  /** Last painted HTML per element: unchanged parts keep their focus and scroll. */
  const painted = new Map<HTMLElement, string>();
  const paint = (el: HTMLElement, html: string): boolean => {
    if (painted.get(el) === html) return false;
    painted.set(el, html);
    el.innerHTML = html;
    return true;
  };
  let shownResult = '';
  const syncedOnlineMatches = new Set<string>();
  const onlineRewardStatus = new Map<string, { text: string; tone: 'pending' | 'credited' | 'info' }>();
  let lastAudioPhaseKey = '';
  let lastCountdownSec = -1;
  let lastYourTurn = false;
  let asking = false;
  const viewNow = () => engine.getClientView(skillMenu.getActiveViewerId());

  const syncMatchAudio = (view: ClientMatchStateView, clock: StageClock | null, judging: boolean) => {
    const isGameVisible =
      shell.root.offsetParent !== null || shell.root.getClientRects().length > 0;
    if (!isGameVisible) return;

    // 1. Adaptive BGM mood matched to live phase (silences smoothly during Judgment cutaway)
    let mood: DtlMusicMood = 'tavern';
    if (judging) mood = 'silent';
    else if (view.phase === 'LOBBY') mood = 'tavern';
    else if (view.phase === 'ROLE_REVEAL') mood = 'title';
    else if (view.phase === 'NIGHT') mood = 'night';
    else if (view.phase === 'DAY_VOTE') mood = 'vote';
    else if (view.phase === 'GAME_OVER') {
      const selfFaction = view.selfRole ? ROLE_DEFINITIONS[view.selfRole]?.faction : null;
      const won = Boolean(
        view.victory &&
          ((view.victory.winner === 'villager' && selfFaction === 'villager') ||
            (view.victory.winner === 'werewolf' && selfFaction === 'werewolf') ||
            (view.victory.winner === 'white_wolf' && view.selfRole === 'white_wolf') ||
            (view.victory.winner === 'tanner' && view.selfRole === 'tanner') ||
            (view.victory.winner === 'pied_piper' && view.selfRole === 'pied_piper') ||
            (view.victory.winner === 'lovers' && Boolean(view.selfLoverPartnerId)))
      );
      mood = won ? 'victory' : 'defeat';
    } else {
      mood = 'day';
    }
    dtlAudio.setMusicMood(mood);

    // 2. Dramatic phase transition SFX (fires strictly once per phase transition!)
    const voteKind = view.phase === 'DAY_VOTE' ? (view.voteSnapshot?.kind ?? 'execution') : '';
    const phaseKey = `${view.matchId}:${view.phase}:${view.nightNumber}:${view.dayNumber}:${voteKind}`;
    if (phaseKey !== lastAudioPhaseKey) {
      const prevKey = lastAudioPhaseKey;
      lastAudioPhaseKey = phaseKey;
      lastCountdownSec = -1;
      if (prevKey !== '') {
        if (view.phase === 'ROLE_REVEAL') dtlAudio.playPhase('match_start');
        else if (view.phase === 'NIGHT') dtlAudio.playPhase('night_fall');
        else if (view.phase === 'DAY_DISCUSSION') dtlAudio.playPhase('dawn_break');
        else if (view.phase === 'DAY_VOTE') {
          dtlAudio.playPhase(voteKind === 'chief' ? 'chief_election' : 'vote_open');
          if (view.selfIsAlive) buzz();
        }
      }
    }

    // 3. Soft shimmering turn alert when it becomes the local player's turn
    const yourTurnNow = Boolean(clock?.yourTurn && !judging);
    if (yourTurnNow && !lastYourTurn && view.phase !== 'LOBBY') {
      dtlAudio.playPhase('turn_alert');
      if (view.phase !== 'DAY_VOTE' || clock?.speaker) buzz();
    }
    lastYourTurn = yourTurnNow;
  };

  // --- Clock ------------------------------------------------------------------------
  const clockNow = (view: ClientMatchStateView): StageClock | null => {
    if (!engine.isOnline) return botMatch.getClock();
    const stage = net?.match?.stage;
    if (!stage) return null;
    return {
      stage: stage.id, calmNight: view.calmNight, speaker: view.players.find((p) => p.playerId === stage.speakerId)?.displayName, seconds: stage.seconds, msLeft: Math.max(0, stage.endsAtMs - Date.now()), paused: false,
      yourTurn: stage.speakerId ? stage.speakerId === me : view.phase !== 'DAY_DISCUSSION' && skillMenu.canAct(),
    };
  };

  const phaseText = (view: ClientMatchStateView, clock: StageClock | null): [title: string, sub: string] => {
    if (net?.inRoom && net.status !== 'online') {
      return net.status === 'lost' ? ['Mất kết nối', 'Đang kết nối lại…'] : ['Đang vào phòng', 'Vui lòng đợi…'];
    }
    const night = `Đêm ${view.nightNumber}`;
    const day = `Ngày ${Math.max(1, view.dayNumber)}`;
    if (view.phase !== 'LOBBY' && scene.judgmentScene.isActive()) return [day, 'Cả làng hành quyết'];
    switch (view.phase) {
      case 'LOBBY': {
        const room = net?.room;
        if (!room) return ['Luyện tập', 'Chơi thử một mình với bot'];
        return ['Sảnh chờ', room.startProblem ? 'Đang đợi người chơi sẵn sàng' : room.isHost ? 'Bạn có thể bắt đầu' : 'Đợi chủ phòng bắt đầu'];
      }
      case 'ROLE_REVEAL':
        return ['Nhận vai', view.selfRoleConfirmed ? 'Đợi mọi người xem vai' : 'Xem vai riêng của bạn'];
      case 'NIGHT':
        return [night, clock && clock.stage in STAGES ? `Lượt ${STAGES[clock.stage as keyof typeof STAGES].titleVi}` : 'Cả làng đi ngủ'];
      case 'DAY_VOTE':
        if (clock?.speaker) return [day, 'Lời trăn trối'];
        return [day, view.voteSnapshot?.kind === 'chief' ? 'Bầu Trưởng Làng' : 'Bỏ phiếu'];
      case 'HUNTER_REVENGE':
        return ['Lượt cuối', 'Thợ Săn'];
      case 'CHIEF_SUCCESSION':
        return ['Lượt cuối', 'Trưởng Làng chọn người kế nhiệm'];
      case 'GAME_OVER':
        return ['Kết thúc ván', engine.isOnline ? 'Sắp về sảnh chờ' : 'Ván luyện tập'];
      default:
        return [day, 'Thảo luận'];
    }
  };

  const paintClock = () => {
    const view = viewNow();
    const clock = clockNow(view);
    const [title, sub] = phaseText(view, clock);
    if ($('gh-phase-title').textContent !== title) $('gh-phase-title').textContent = title;
    if ($('gh-phase-sub').textContent !== sub) $('gh-phase-sub').textContent = sub;
    const isNight = view.phase === 'NIGHT';
    const judging = scene.judgmentScene.isActive();
    $('gh-phase').classList.toggle('night', isNight && !judging);
    const speaking = Boolean(clock?.speaker);
    const deadline = view.phase === 'DAY_VOTE' && !speaking ? view.voteSnapshot?.deadlineMs : null;
    const ms = judging ? null : deadline ? Math.max(0, deadline - Date.now()) : (clock?.msLeft ?? null);
    const timer = $('gh-timer');
    timer.hidden = ms === null;
    if (ms !== null) {
      const secs = Math.ceil(ms / 1000);
      timer.textContent = clock?.paused ? 'Tạm dừng' : `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`;
      timer.classList.toggle('danger', secs <= 5 && !clock?.paused);
      if (!clock?.paused && !judging && view.phase !== 'LOBBY' && secs >= 1 && secs <= 5 && secs !== lastCountdownSec) {
        lastCountdownSec = secs;
        dtlAudio.playPhase('countdown_tick');
      } else if (secs > 5) {
        lastCountdownSec = -1;
      }
    }
    syncMatchAudio(view, clock, judging);
    const vote = view.phase === 'DAY_VOTE' ? view.voteSnapshot : null;
    const election: StageClock | null = vote?.kind === 'chief' && ms !== null
      ? { stage: 'election', seconds: vote.durationSeconds, msLeft: ms, paused: false, yourTurn: view.selfIsAlive && !vote.ownVoteTargetId && !vote.closed }
      : null;
    banner.update(judging ? null : view.phase === 'DAY_VOTE' && !speaking ? election : clock, isNight ? view.activeNightSteps : []);
  };

  // --- Players ----------------------------------------------------------------------
  interface Seat { id: string; name: string; status: string; tone: '' | 'wait' | 'off'; badge?: string | null; }

  const lobbySeat = (m: RoomMember): Seat => {
    const state = !m.online ? 'mất kết nối' : m.ready ? 'sẵn sàng' : 'chờ';
    const text = m.host ? `Chủ phòng · ${state}` : state === 'sẵn sàng' ? 'Sẵn sàng' : state === 'chờ' ? 'Chưa sẵn sàng' : 'Mất kết nối';
    return { id: m.id, name: m.name, status: text, tone: !m.online ? 'off' : m.ready ? '' : 'wait', badge: m.badge ?? null };
  };

  const paintRoster = (view: ClientMatchStateView) => {
    const room = net?.room ?? null;
    const myBadge = deps.getUser()?.equip?.badge ?? null;
    const inMatch = view.phase !== 'LOBBY';
    const total = inMatch ? view.players.length : (room?.maxPlayers ?? 12);
    const seats: Array<Seat | null> = Array.from({ length: Math.max(total, view.players.length) }, () => null);
    let note = '';
    if (inMatch) {
      view.players.forEach((p, i) => {
        const member = room?.members.find((m) => m.id === p.playerId);
        const away = room && !member?.online;
        seats[i] = {
          id: p.playerId, name: p.displayName,
          status: (p.isAlive ? (p.isVillageChief ? '👑 Trưởng Làng' : 'Còn sống') : `Đã chết${p.visibleRoleId ? ` · ${ROLE_DEFINITIONS[p.visibleRoleId].nameVi}` : ''}`) + (away ? ' · mất kết nối' : ''),
          tone: !p.isAlive ? 'off' : away ? 'wait' : '',
          badge: p.playerId === me ? (myBadge ?? member?.badge ?? null) : (member?.badge ?? null),
        };
      });
      note = `${view.players.filter((p) => p.isAlive).length}/${view.players.length} còn sống`;
    } else if (room) {
      for (const m of room.members) {
        if (m.slot >= seats.length) seats.length = m.slot + 1;
        const seat = lobbySeat(m);
        if (m.id === me && myBadge !== null) seat.badge = myBadge;
        seats[m.slot] = seat;
      }
      note = `${room.members.filter((m) => m.ready).length}/${room.members.length} người đã sẵn sàng`;
    } else {
      seats[0] = { id: me, name: deps.getUser()?.displayName ?? 'Bạn', status: 'Luyện tập', tone: '', badge: myBadge };
      note = 'Vào phòng để chơi cùng bạn bè';
    }
    const count = seats.filter(Boolean).length;
    const targeting = inMatch ? skillMenu.getTargeting() : null;
    const html = Array.from(seats, (s, i) => {
      const num = `<span class="gh-num">${pad(i + 1)}</span>`;
      if (!s) return `<div class="gh-seat empty">${num}<span class="gh-seat-name">Ghế trống</span></div>`;
      const canPick = targeting?.valid.includes(s.id);
      const hasMenu = s.id !== me;
      const cls = ['gh-seat', s.id === me && 'me', s.tone, canPick && 'pick', targeting?.selected.includes(s.id) && 'picked', speaking.has(s.id) && 'speaking'].filter(Boolean).join(' ');
      const voice = s.id !== me && voiceSettings.playerSound(s.id).muted
        ? `<img class="gh-seat-voice" src="${CHAT_VOICE_PATHS.hearOff}" alt="Đã tắt tiếng" />`
        : speaking.has(s.id) ? '<span class="gh-seat-voice mic k-wave" role="img" aria-label="Đang nói"><i></i><i></i><i></i><i></i></span>' : '';
      const isChief = s.status.includes('Trưởng Làng');
      return `<button type="button" class="${cls}" data-id="${esc(s.id)}" ${isChief ? 'title="Trưởng Làng"' : ''} ${canPick || hasMenu ? '' : 'tabindex="-1" aria-disabled="true"'}>
        ${num}<span class="gh-seat-text"><b class="gh-seat-name">${esc(s.name)}${renderInlineBadgeHtml(s.badge, 'sm')}</b><small>${s.status}</small></span>${voice}</button>`;
    }).join('');
    paint(seatsEl, html);
    $('gh-roster-count').textContent = `${inMatch ? view.players.filter((p) => p.isAlive).length : count}/${total}`;
    $('gh-roster-note').textContent = note;
    $('gh-count').textContent = inMatch ? note : `${count}/${total} người chơi`;
    paint($('gh-roles'), inMatch ? rolesHtml(view.rolesInPlay) : '');
  };

  seatsEl.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
    if (!btn || btn.getAttribute('aria-disabled')) return;
    const id = btn.dataset.id!;
    // While a skill is being aimed, a press here means "this one", as on the map
    if (viewNow().phase !== 'LOBBY' && skillMenu.getTargeting()?.valid.includes(id)) {
      skillMenu.pickTargetById(id);
      return;
    }
    if (id === me) return;
    const box = btn.getBoundingClientRect();
    deps.onPlayerMenu(id, { x: box.left, y: box.top + box.height / 2 });
  });

  // --- Dock -------------------------------------------------------------------------
  const paintDock = (view: ClientMatchStateView) => {
    const room = net?.room ?? null;
    const mine = room?.members.find((m) => m.id === me);
    const user = deps.getUser();
    const lobby = view.phase === 'LOBBY';
    const reveal = view.phase === 'ROLE_REVEAL';
    lobbySelf.hidden = !lobby && !reveal;
    paint(lobbySelf, `
      <span class="gh-avatar"><img src="/assets/characters/${scene.player.characterId === 'female' ? 'female' : 'male'}/portrait.png" alt="" /></span>
      <span><b class="gh-self-name">${esc(user?.displayName ?? 'Bạn')}${renderInlineBadgeHtml(user?.equip?.badge, 'sm')}</b>${mine?.host ? '<em>Chủ phòng</em>' : ''}<small>${room ? 'Xem hồ sơ' : 'Luyện tập'}</small></span>`);

    const ready = view.phase === 'DAY_DISCUSSION' && view.selfIsAlive && engine.isOnline ? net?.match?.ready : null;
    lobbyActions.hidden = !lobby && !reveal && !ready && (view.phase !== 'GAME_OVER' || scene.judgmentScene.isActive());
    if (lobbyActions.hidden) return;
    let html: string;
    if (ready) {
      html = `<div class="gh-btn-row"><button type="button" class="gh-btn ${ready.mine ? 'wood' : 'green'}" data-act="ready-vote" aria-pressed="${ready.mine}">${ready.mine ? 'NÓI TIẾP ĐÃ' : 'BỎ PHIẾU SỚM'}</button></div><small>${ready.count}/${ready.needed} người đồng ý</small>`;
    } else if (reveal) {
      html = `<p class="gh-wait">${view.selfRoleConfirmed ? 'Đợi mọi người xem vai…' : 'Hãy xem vai của bạn.'}</p>`;
    } else if (view.phase === 'GAME_OVER') {
      html = '<div class="gh-btn-row"><button type="button" class="gh-btn gold" data-act="result">XEM KẾT QUẢ</button></div>';
    } else if (!room) {
      html = net?.inRoom
        ? '<p class="gh-wait">Đang vào phòng…</p>'
        : '<div class="gh-btn-row"><button type="button" class="gh-btn gold" id="btn-open-bots" data-act="bots">CHƠI VỚI BOT</button></div><small>Luyện tập một mình, không tính vào phòng</small>';
    } else {
      const off = net?.status === 'online' ? '' : 'disabled';
      const ready = `<button type="button" class="gh-btn ${mine?.ready ? 'wood' : 'green'}" data-act="ready" aria-pressed="${Boolean(mine?.ready)}" ${off}>${mine?.ready ? 'HỦY SẴN SÀNG' : 'SẴN SÀNG'}</button>`;
      const start = room.isHost ? `<button type="button" class="gh-btn gold" data-act="start" ${room.startProblem ? 'disabled' : off}>BẮT ĐẦU</button>` : '';
      const note = room.isHost ? (room.startProblem ?? 'Mọi người đã sẵn sàng.') : `${room.members.filter((m) => m.ready).length}/${room.members.length} người đã sẵn sàng`;
      html = `<div class="gh-btn-row">${ready}${start}</div><small>${esc(note)}</small>`;
    }
    paint(lobbyActions, html);
  };

  lobbyActions.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'ready') net?.setReady(!net.room?.members.find((m) => m.id === me)?.ready);
    if (act === 'start') net?.startMatch();
    if (act === 'ready-vote' && !asking) {
      asking = true;
      engine.run(me, { cmd: 'readyToVote', on: !net?.match?.ready?.mine }, (r) => {
        asking = false;
        if (!r.ok) deps.notify(r.error ?? 'Chưa gửi được. Hãy thử lại.');
      });
    }
    if (act === 'bots') botMatch.openSetup();
    if (act === 'result') showResult(true);
  });

  const paintHint = (view: ClientMatchStateView) => {
    const hint = $('gh-map-hint');
    const text = view.phase === 'LOBBY'
      ? LOBBY_HINT
      : !view.selfIsAlive
        ? HAS_KEYS ? 'Bạn là linh hồn: WASD để bay quanh làng.' : 'Bạn là linh hồn: chạm vào bản đồ để bay.'
        : '';
    hint.textContent = text;
    hint.hidden = !text;
  };

  // --- Result -----------------------------------------------------------------------
  const showResult = (again = false) => {
    if (!engine.isOnline) {
      botMatch.showResult();
      return;
    }
    const view = viewNow();
    const matchKey = view.matchInstanceId || view.matchId;
    if (!view.victory || (shownResult === matchKey && !again)) return;
    shownResult = matchKey;
    const selfEntry = view.scoreboard?.entries.find((e) => e.playerId === view.viewerId) ?? null;
    const initialStatus =
      onlineRewardStatus.get(matchKey) ??
      (selfEntry
        ? {
            text: selfEntry.rewardCoins > 0 ? 'Đang cập nhật số dư ví...' : 'Đang đồng bộ thành tích...',
            tone: 'pending' as const,
          }
        : undefined);

    const badgesByPlayerId: Record<string, string | null> = {};
    for (const m of net?.room?.members ?? []) {
      badgesByPlayerId[m.id] = m.badge ?? null;
    }
    const myBadge = deps.getUser()?.equip?.badge ?? null;
    if (myBadge) badgesByPlayerId[me] = myBadge;

    renderMatchResult(
      resultModal,
      view,
      '<button type="button" class="btn select-btn" data-close>Đóng</button>',
      { rewardStatus: initialStatus, badgesByPlayerId }
    );
    resultModal.querySelector('[data-close]')?.addEventListener('click', () => resultModal.classList.add('hidden'));

    if (selfEntry && !syncedOnlineMatches.has(matchKey)) {
      syncedOnlineMatches.add(matchKey);
      void fetchCurrentSession().then((res) => {
        if (res.ok && res.authenticated && res.user) {
          deps.onUserUpdated?.(res.user);
          if (selfEntry.rewardCoins > 0) {
            dtlAudio.playUi('coin');
          }
          const nextStatus =
            selfEntry.rewardCoins > 0
              ? {
                  text: `Đã cộng +${selfEntry.rewardCoins} xu · Số dư: ${formatNumberVi(res.user.coins)} xu`,
                  tone: 'credited' as const,
                }
              : {
                  text: `Đã lưu thành tích · Số dư: ${formatNumberVi(res.user.coins)} xu`,
                  tone: 'info' as const,
                };
          onlineRewardStatus.set(matchKey, nextStatus);
          updateResultRewardStatus(resultModal, nextStatus.text, nextStatus.tone);
        }
      });
    }
  };

  // --- Header, drawers and keys -----------------------------------------------------
  const refresh = () => {
    const view = viewNow();
    const room = net?.room ?? null;
    $('gh-room-name').textContent = room?.name ?? (net?.inRoom ? 'Đang vào phòng…' : 'Luyện tập');
    $('gh-room-code').textContent = room ? `Mã phòng: ${room.code}` : 'Chơi thử với bot';
    $('gh-copy').hidden = !room;
    $('gh-link-dot').classList.toggle('off', Boolean(net?.inRoom) && net?.status !== 'online');
    shell.root.classList.toggle('in-match', view.phase !== 'LOBBY');
    paintClock();
    paintRoster(view);
    paintDock(view);
    paintHint(view);
    // The dead still talk among themselves
    windows.lockChat(view.selfIsAlive && (view.phase === 'NIGHT' || view.phase === 'ROLE_REVEAL'));
    if (view.phase === 'GAME_OVER' && engine.isOnline && !scene.judgmentScene.isActive() && !deps.holdsDialogs()) showResult();
  };

  const windows = mountHudWindows(shell, chat);

  const emoteToggle = $('gh-emote-toggle');
  const setEmotesOpen = (open: boolean) => {
    shell.emotes.classList.toggle('open', open);
    emoteToggle.setAttribute('aria-expanded', String(open));
  };
  emoteToggle.addEventListener('click', () => setEmotesOpen(!shell.emotes.classList.contains('open')));
  window.addEventListener('toggle-emote-wheel', () => setEmotesOpen(!shell.emotes.classList.contains('open')));
  shell.emotes.querySelectorAll<HTMLElement>('[data-slot]').forEach((btn) =>
    btn.addEventListener('click', () => {
      // Same path as the 1-9 and 0 keys
      EmoteDispatcher.dispatchSlot(scene.player, btn.dataset.slot as UniversalSlotKey, { ignoreCooldown: true });
      setEmotesOpen(false);
    })
  );

  $('gh-copy').addEventListener('click', () => {
    const code = net?.room?.code;
    if (!code) return;
    const failed = () => deps.notify(`Không sao chép được. Mã phòng: ${code}`);
    // The clipboard needs https or localhost
    if (!navigator.clipboard) failed();
    else navigator.clipboard.writeText(code).then(() => deps.notify('Đã sao chép mã phòng.'), failed);
  });
  $('gh-settings').addEventListener('click', deps.onSettings);
  $('gh-leave').addEventListener('click', deps.onLeave);
  lobbySelf.addEventListener('click', deps.onProfile);
  // A clicked button must not keep the keyboard: Space jumps and E sits
  shell.root.addEventListener('pointerup', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (btn) window.setTimeout(() => btn.blur());
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    resultModal.classList.add('hidden');
    setEmotesOpen(false);
    windows.close();
  });

  scene.network.onSpeakingChange((id, on) => {
    if (on === speaking.has(id)) return;
    if (on) speaking.add(id);
    else speaking.delete(id);
    dtlAudio.setVoiceDucking(speaking.size > 0);
    paintRoster(viewNow());
  });

  voiceSettings.onChange((now, before) => {
    if (now.players !== before.players) paintRoster(viewNow());
  });

  let wasJudging = false;
  window.setInterval(() => {
    if (shell.root.offsetParent === null && shell.root.getClientRects().length === 0) return;
    const judging = scene.judgmentScene.isActive();
    if (judging !== wasJudging) {
      wasJudging = judging;
      refresh();
    } else {
      paintClock();
    }
  }, TICK_MS);

  refresh();
  return {
    refresh,
    stage: () => clockNow(viewNow())?.stage ?? null,
    setUnread: (count) => {
      const el = $('gh-unread');
      el.hidden = count === 0;
      el.textContent = String(count);
    },
    reset: () => {
      resultModal.classList.add('hidden');
      speaking.clear();
      windows.close();
      setEmotesOpen(false);
    },
  };
}
