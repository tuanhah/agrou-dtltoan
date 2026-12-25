import './player-menu.css';
import { exposeForDev } from '@/dev/devMode';
import { voiceSettings } from '@/multiplayer/VoiceSettings';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import type { RoomNetwork } from '@/online/RoomNetwork';
import type { CharacterPlayground } from '@/scenes/CharacterPlayground';
import { PlayerProfile, social } from '@/social/api';
import type { JournalController, Mark } from './Journal';
import { MARKS } from './Journal';
import type { RoleSkillMenuController } from './RoleSkillMenu';
import type { SocialUI } from './SocialUI';
import type { VotingHudV2Controller } from './VotingHudV2';
import { gameButton, icon, playerAvatar, playerNameTag, voiceIndicator } from './kit/kit';

export interface PlayerMenuController {
  /** `at`: where the player was pressed, in page pixels. */
  open: (id: string, at: { x: number; y: number }) => void;
  close: () => void;
  isOpen: () => boolean;
}

/** Sent by the scene when a character is pressed and nothing else (vote, skill) wants the press. */
export const PLAYER_PICK_EVENT = 'dtl-player-pick';
const LONG_PRESS_MS = 480;
const EDGE = 10;

/**
 * The small wooden menu beside a player. It shows what everybody may see and hands every choice
 * to the module that owns it; votes and skills keep their own confirmation.
 */
export function mountPlayerMenu(scene: CharacterPlayground, deps: {
  net: RoomNetwork | null;
  engine: ClientMatchEngine;
  skillMenu: RoleSkillMenuController;
  votingHud: VotingHudV2Controller;
  socialUI: SocialUI;
  journal: JournalController;
  toast: (text: string) => void;
}): PlayerMenuController {
  const { net, engine, skillMenu, votingHud, journal } = deps;
  const me = scene.player.playerId;
  const el = document.createElement('div');
  el.id = 'player-menu';
  el.className = 'k-panel pm';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Tương tác với người chơi');
  el.hidden = true;
  document.body.append(el);

  let openId: string | null = null;
  let anchor = { x: 0, y: 0 };
  let profile: PlayerProfile | null = null;
  let html = '';
  const profiles = new Map<string, PlayerProfile>();
  const isAccount = (id: string) => Boolean(net?.inRoom) && id.startsWith('DTL-');

  const facts = (id: string) => {
    const view = engine.getClientView(skillMenu.getActiveViewerId());
    const inMatch = view.phase !== 'LOBBY';
    const seated = view.players.find((p) => p.playerId === id);
    const member = net?.room?.members.find((m) => m.id === id);
    const name = seated?.displayName ?? member?.name;
    if (!name || (inMatch && !seated)) return null;
    const line = seated && inMatch
      ? `${seated.isAlive ? 'Còn sống' : 'Đã rời làng'}${seated.isVillageChief ? ' · Trưởng Làng' : ''}${member && !member.online ? ' · mất kết nối' : ''}`
      : member ? `${member.host ? 'Chủ phòng · ' : ''}${!member.online ? 'mất kết nối' : member.ready ? 'sẵn sàng' : 'chưa sẵn sàng'}` : 'Bot luyện tập';
    return { view, inMatch, name, gender: seated?.gender ?? member?.gender ?? 'male', line, alive: seated?.isAlive ?? true, member };
  };

  const paint = () => {
    const id = openId;
    const f = id && facts(id);
    if (!id || !f) return close();
    const account = isAccount(id);
    const sound = voiceSettings.playerSound(id);
    const vote = votingHud.voteChoice(id);
    const targeting = f.inMatch ? skillMenu.getTargeting() : null;
    const canTarget = targeting?.valid.includes(id) ?? false;
    const isTarget = targeting?.selected.includes(id) ?? false;
    const b = (label: string, what: string, more: Partial<Parameters<typeof gameButton>[0]> = {}) => gameButton({ label, small: true, attrs: `data-do="${what}"`, ...more });
    const relation = profile?.relation;
    const friend = !account || !relation ? '' : ({
      none: b('Kết bạn', 'add', { icon: 'add' }), sent: b('Đã gửi lời mời', 'none', { disabled: true }), received: b('Đồng ý kết bạn', 'accept', { icon: 'add', tone: 'green' }),
      friend: b('Bạn bè', 'none', { icon: 'friends', disabled: true }), blocked: b('Bỏ chặn', 'unblock'), self: '',
    })[relation];
    const mark = f.inMatch ? journal.markOf(id) : null;
    const next = `
      <header>${account && profile ? playerAvatar(profile.profileAvatar, profile.frame) : playerAvatar({ type: 'game', id: f.gender })}
        ${playerNameTag(f.name, profile?.title ?? null, `${f.line}${account ? `<br />${id}` : ''}`, f.member?.badge ?? null)}
        <button type="button" class="pm-x" data-do="close" aria-label="Đóng">×</button></header>
      ${vote || canTarget ? `<div class="pm-main">
        ${vote ? b(vote === 'picked' ? 'Bỏ chọn phiếu' : 'Chọn để bỏ phiếu', 'vote', { tone: 'gold', small: false, pressed: vote === 'picked' }) : ''}
        ${canTarget ? b(isTarget ? 'Bỏ chọn mục tiêu' : 'Chọn làm mục tiêu', 'target', { icon: 'aim', tone: 'gold', small: false, pressed: isTarget }) : ''}</div>` : ''}
      ${f.inMatch && id !== me ? `<div class="pm-marks" role="group" aria-label="Ghi vào sổ suy luận">${(Object.keys(MARKS) as Mark[]).map((m) =>
        `<button type="button" data-mark="${m}" aria-pressed="${mark === m}" title="${MARKS[m].label}">${icon(MARKS[m].icon)}<span>${MARKS[m].short}</span></button>`).join('')}</div>` : ''}
      ${account ? `<div class="pm-sound"><button type="button" data-do="mute" aria-pressed="${sound.muted}" aria-label="${sound.muted ? 'Bật tiếng người này' : 'Tắt tiếng người này'}">${sound.muted ? voiceIndicator('muted') : '<img src="/assets/chat-voice-v1/hear_on.png" alt="" />'}</button>
        <input type="range" class="k-range" min="0" max="100" step="5" value="${Math.round(sound.volume * 100)}" aria-label="Âm lượng của ${f.name.replace(/[&<>"]/g, '')}" ${sound.muted ? 'disabled' : ''} /><output>${Math.round(sound.volume * 100)}%</output></div>` : ''}
      <div class="pm-acts">${account ? b('Hồ sơ', 'profile') : ''}${friend}${account ? b('Báo cáo', 'report', { icon: 'report' }) : ''}
        ${account && !f.inMatch && net?.room?.isHost ? b('Trao quyền chủ phòng', 'transfer') + b('Mời ra khỏi phòng', 'kick', { tone: 'red' }) : ''}</div>`;
    // A moving slider or a button being pressed is not redrawn under the finger
    if (next !== html) {
      html = next;
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('#player-menu [data-do], #player-menu [data-mark]');
      const key = focused && (focused.dataset.do ? `[data-do="${focused.dataset.do}"]` : `[data-mark="${focused.dataset.mark}"]`);
      el.innerHTML = next;
      if (key) el.querySelector<HTMLElement>(key)?.focus();
    }
    place();
  };

  /** Beside the player, on the side with more room, always whole on the screen. */
  const place = () => {
    // Large windows zoom the menu: its own size and place count in zoomed pixels
    const zoom = el.currentCSSZoom ?? 1;
    const [w, h] = [el.offsetWidth * zoom, el.offsetHeight * zoom];
    const right = anchor.x < window.innerWidth * 0.6 && anchor.x + 34 + w <= window.innerWidth - EDGE;
    const x = right ? anchor.x + 34 : anchor.x - 34 - w;
    el.style.left = `${Math.max(EDGE, Math.min(window.innerWidth - w - EDGE, x)) / zoom}px`;
    el.style.top = `${Math.max(EDGE, Math.min(window.innerHeight - h - EDGE, anchor.y - h / 2)) / zoom}px`;
  };

  const close = () => {
    if (!openId) return;
    openId = null;
    html = '';
    el.hidden = true;
    el.innerHTML = '';
  };

  const open = (id: string, at: { x: number; y: number }) => {
    if (!facts(id) || scene.judgmentScene.isActive()) return;
    openId = id;
    anchor = at;
    html = '';
    profile = profiles.get(id) ?? null;
    el.hidden = false;
    paint();
    if (!isAccount(id)) return;
    void social.profile(id).then((res) => {
      if (!res.ok) return;
      profiles.set(id, res.profile);
      if (openId !== id) return;
      profile = res.profile;
      paint();
    });
  };

  el.addEventListener('input', (e) => {
    const slider = e.target as HTMLInputElement;
    if (!openId || slider.type !== 'range') return;
    el.querySelector('output')!.textContent = `${slider.value}%`;
    voiceSettings.setPlayer(openId, { volume: Number(slider.value) / 100 });
  });
  el.addEventListener('change', () => el.querySelector<HTMLElement>('input')?.blur());
  el.addEventListener('click', (e) => {
    const id = openId;
    if (!id) return;
    const target = e.target as Element;
    const mark = target.closest<HTMLElement>('[data-mark]')?.dataset.mark as Mark | undefined;
    if (mark) {
      journal.setMark(id, journal.markOf(id) === mark ? null : mark);
      paint();
      return;
    }
    const what = target.closest<HTMLElement>('[data-do]')?.dataset.do;
    const name = facts(id)?.name ?? '';
    switch (what) {
      case 'close': close(); break;
      case 'vote': votingHud.chooseCandidate(id); close(); break;
      case 'target': skillMenu.pickTargetById(id); close(); break;
      case 'mute': voiceSettings.setPlayer(id, { muted: !voiceSettings.playerSound(id).muted }); paint(); break;
      case 'profile': close(); deps.socialUI.openProfile(id); break;
      case 'report': close(); deps.socialUI.openReport(id, name); break;
      case 'kick': close(); net?.kick(id); break;
      case 'transfer': close(); net?.transferHost(id); break;
      case 'add':
      case 'accept':
      case 'unblock':
        void social.friend(what, id).then((res) => {
          deps.toast(!res.ok ? res.error : what === 'unblock' ? 'Đã bỏ chặn.' : res.relation === 'friend' ? 'Hai bạn đã là bạn bè.' : 'Đã gửi lời mời kết bạn.');
          if (!res.ok || !profile || openId !== id) return;
          profile = { ...profile, relation: res.relation };
          profiles.set(id, profile);
          paint();
        });
        break;
      default:
    }
  });

  // --- Opening and closing ------------------------------------------------------------------

  window.addEventListener('pointerdown', (e) => {
    if (openId && !el.contains(e.target as Node)) close();
  }, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && openId) {
      close();
      e.stopImmediatePropagation();
    }
  }, true);
  window.addEventListener('resize', close);
  window.addEventListener(PLAYER_PICK_EVENT, (e) => {
    const { id, x, y } = (e as CustomEvent<{ id: string; x: number; y: number }>).detail;
    open(id, { x, y });
  });

  // Right button or a long press reaches the menu also while a press means "vote" or "target"
  const { canvas } = scene.game;
  const openAt = (x: number, y: number): boolean => {
    const box = canvas.getBoundingClientRect();
    const world = scene.cameras.main.getWorldPoint((x - box.left) * (scene.scale.width / box.width), (y - box.top) * (scene.scale.height / box.height));
    const picked = scene.pickCharacterAtWorldPoint(world.x, world.y, me);
    if (picked) open(picked.playerId, { x, y });
    return Boolean(picked);
  };
  // The game takes any button as a press: the right one must not also choose a vote or a target
  canvas.parentElement?.addEventListener('mousedown', (e) => {
    if (e.button === 2 && e.target === canvas) e.stopPropagation();
  }, true);
  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openAt(e.clientX, e.clientY);
  });
  let pressTimer = 0;
  let pressAt = { x: 0, y: 0 };
  const endPress = () => window.clearTimeout(pressTimer);
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    pressAt = { x: e.clientX, y: e.clientY };
    endPress();
    pressTimer = window.setTimeout(() => openAt(pressAt.x, pressAt.y), LONG_PRESS_MS);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 12) endPress();
  });
  for (const type of ['pointerup', 'pointercancel'] as const) canvas.addEventListener(type, endPress);

  // The match goes on while the menu is open: a vote ends, a player leaves
  window.setInterval(() => {
    if (!openId) return;
    if (scene.judgmentScene.isActive() || !document.getElementById('app')?.getClientRects().length) close();
    else if (!(document.activeElement instanceof HTMLInputElement && el.contains(document.activeElement))) paint();
  }, 400);

  const controller = { open, close, isOpen: () => openId !== null };
  exposeForDev('__PLAYER_MENU__', controller);
  return controller;
}
