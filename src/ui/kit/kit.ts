import './kit.css';
import { ProfileAvatarData, getDtlIconPath } from '@/auth/dtlAuthClient';
import { dtlAudio } from '@/audio/DtlAudioEngine';
import { renderInlineBadgeHtml } from '@/auth/dtlBadges';
import { AchievementRule } from '../../../shared/achievements.mjs';
import { escapeHtml, renderPortraitMarkup } from '../DtlLobbyModals';

/** Order of public/assets/village/icons.webp (6 columns) and atlas.webp (4 columns). */
const SMALL = [
  'trust', 'doubt', 'wolf', 'unknown', 'pen', 'mail', 'add', 'unfriend', 'block', 'lock', 'lost', 'aim',
  'victory', 'defeat', 'mvp', 'guide', 'skip', 'talk',
] as const;
const BIG = [
  'new', 'detective', 'wolfBadge', 'witch', 'guard', 'oracle', 'chief', 'legend', 'book', 'friends', 'report', 'time',
] as const;
export type KitIcon = (typeof SMALL)[number] | (typeof BIG)[number];

export function icon(name: KitIcon, className = ''): string {
  const small = SMALL.indexOf(name as (typeof SMALL)[number]);
  const at = small >= 0 ? small : BIG.indexOf(name as (typeof BIG)[number]);
  const columns = small >= 0 ? 6 : 4;
  return `<i class="k-ico ${small >= 0 ? '' : 'big'} ${className}" style="--x:${at % columns};--y:${Math.floor(at / columns)}" aria-hidden="true"></i>`;
}

export interface ButtonOptions {
  label: string;
  tone?: 'wood' | 'gold' | 'green' | 'red';
  icon?: KitIcon;
  small?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  /** Trusted attributes, such as `data-do="add"`. */
  attrs?: string;
}

const pressedAttr = (pressed?: boolean) => (pressed === undefined ? '' : `aria-pressed="${pressed}"`);

export function gameButton(o: ButtonOptions): string {
  return `<button type="button" class="k-btn ${o.tone ?? 'wood'} ${o.small ? 'small' : ''}" ${pressedAttr(o.pressed)} ${o.disabled ? 'disabled' : ''} ${o.attrs ?? ''}>${o.icon ? icon(o.icon) : ''}${escapeHtml(o.label)}</button>`;
}

/**
 * A square button in the frame of the header icons; `label` is its tooltip and its name for screen readers.
 * `className` gives it the size of its neighbours: dtl-icon-btn in the lobby, gh-icon in the game.
 */
export function gameIconButton(o: { label: string; tile: 'guide' | 'friends' | 'journal'; className: string; attrs?: string }): string {
  return `<button type="button" class="${o.className} k-iconbtn" aria-label="${escapeHtml(o.label)}" title="${escapeHtml(o.label)}" ${o.attrs ?? ''}><img src="/assets/village/tile-${o.tile}.webp" alt="" /><span class="k-dot" hidden></span></button>`;
}

export function gameTabs(tabs: Array<{ id: string; label: string; count?: number }>, current: string): string {
  return `<div class="k-tabs" role="tablist">${tabs.map((t) =>
    `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === current}">${escapeHtml(t.label)}${t.count ? `<i>${t.count}</i>` : ''}</button>`).join('')}</div>`;
}

export const playerAvatar = (avatar: ProfileAvatarData | null, frame: string | null = null): string =>
  renderPortraitMarkup(avatar ?? { type: 'game', id: 'male' }, { frame: frame ?? undefined });

/** Name, title and one line below; `line` is trusted markup. */
export function playerNameTag(name: string, title: string | null, line = '', badge: string | null = null): string {
  return `<div class="k-tag"><b>${escapeHtml(name)}${renderInlineBadgeHtml(badge, 'sm')}</b>${title ? `<em>${escapeHtml(title)}</em>` : ''}${line ? `<small>${line}</small>` : ''}</div>`;
}

export function progressBar(value: number, max: number, label: string): string {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return `<div class="k-bar" role="progressbar" aria-label="${escapeHtml(label)}" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${value}"><i style="width:${pct}%"></i></div>`;
}

const BADGE_ICONS: Record<AchievementRule['id'], KitIcon> = {
  new: 'new', detective: 'detective', wolf: 'wolfBadge', witch: 'witch', guard: 'guard', oracle: 'oracle', chief: 'chief', legend: 'legend',
};
export const achievementIcon = (id: AchievementRule['id']): KitIcon => BADGE_ICONS[id];

export function stateLine(kind: 'loading' | 'empty' | 'error', text: string, retry = false): string {
  return `<div class="k-state ${kind}" role="${kind === 'error' ? 'alert' : 'status'}"><p>${escapeHtml(text)}</p>${retry ? gameButton({ label: 'Thử lại', attrs: 'data-retry' }) : ''}</div>`;
}

export type VoiceLook = 'on' | 'off' | 'talking' | 'locked' | 'lost' | 'muted';
const VOICE_TEXT: Record<VoiceLook, string> = {
  on: 'Mic bật', off: 'Mic tắt', talking: 'Đang nói', locked: 'Mic bị khóa', lost: 'Voice mất kết nối', muted: 'Bạn đã tắt tiếng người này',
};
export function voiceIndicator(state: VoiceLook): string {
  const inner = state === 'talking'
    ? '<span class="k-wave"><i></i><i></i><i></i><i></i></span>'
    : state === 'locked' ? icon('lock') : state === 'lost' ? icon('lost')
      : `<img src="/assets/chat-voice-v1/${state === 'on' ? 'mic_on' : state === 'off' ? 'mic_off' : 'hear_off'}.png" alt="" />`;
  return `<span class="k-voice ${state}" role="img" aria-label="${VOICE_TEXT[state]}" title="${VOICE_TEXT[state]}">${inner}</span>`;
}

// --- Dialogs ----------------------------------------------------------------------------

export interface GameModal {
  el: HTMLElement;
  body: HTMLElement;
  foot: HTMLElement;
  close: () => void;
  isOpen: () => boolean;
}

const openModals: GameModal[] = [];
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]';

/** One dialog for every newer screen: wooden frame, Escape, click outside, focus kept inside. */
export function openGameModal(o: { id: string; title: string; width?: number; height?: number; onClose?: () => void }): GameModal {
  openModals.find((m) => m.el.id === o.id)?.close();
  const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const el = document.createElement('div');
  el.id = o.id;
  el.className = 'dtl-wood-modal-backdrop';
  el.innerHTML = `
    <section class="dtl-wood-dialog k-modal" role="dialog" aria-modal="true" aria-labelledby="${o.id}-title" style="${o.width ? `--k-w:${o.width}px;` : ''}${o.height ? `--k-h:${o.height}px` : ''}">
      <h1 class="dtl-dialog-title" id="${o.id}-title">${escapeHtml(o.title)}</h1>
      <button type="button" class="dtl-icon-btn dtl-dialog-close" data-close aria-label="Đóng"><img src="${getDtlIconPath('close')}" alt="" /></button>
      <div class="k-modal-body" tabindex="-1"></div>
      <div class="k-modal-foot" hidden></div>
    </section>`;
  document.body.append(el);
  dtlAudio.playUi('open');
  const $ = (s: string) => el.querySelector<HTMLElement>(s)!;
  let open = true;
  const modal: GameModal = {
    el, body: $('.k-modal-body'), foot: $('.k-modal-foot'), isOpen: () => open,
    close: () => {
      if (!open) return;
      open = false;
      openModals.splice(openModals.indexOf(modal), 1);
      el.remove();
      if (back?.isConnected) back.focus();
      o.onClose?.();
    },
  };
  openModals.push(modal);
  el.addEventListener('click', (e) => {
    if (e.target === el || (e.target as Element).closest('[data-close]')) modal.close();
  });
  el.addEventListener('keydown', (e) => {
    // Letters typed in a dialog must not walk the character or open the microphone
    e.stopPropagation();
    if (e.key !== 'Tab') return;
    const items = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent);
    const edge = e.shiftKey ? items[0] : items[items.length - 1];
    if (document.activeElement === edge) {
      e.preventDefault();
      items[e.shiftKey ? items.length - 1 : 0]?.focus();
    }
  });
  $('[data-close]').focus();
  return modal;
}

export const closeGameModals = (): void => {
  for (const m of [...openModals]) m.close();
};

window.addEventListener('keydown', (e) => {
  const top = openModals[openModals.length - 1];
  if (!top || e.key !== 'Escape') return;
  top.close();
  e.stopImmediatePropagation();
}, true);

// --- Corner notifications ---------------------------------------------------------------------

export interface GameNote {
  icon: KitIcon;
  title: string;
  text: string;
  /** Milliseconds on screen; it also leaves when an action is pressed. */
  ms?: number;
  actions?: Array<{ label: string; tone?: ButtonOptions['tone']; run: () => void }>;
}

let notes: HTMLElement | null = null;
const MAX_NOTES = 3;

/** A small wooden card in the corner. It never takes the focus and never covers the seats. */
export function showNote(n: GameNote): { close: () => void } {
  if (!notes) {
    notes = document.createElement('div');
    notes.className = 'k-notes';
    notes.setAttribute('role', 'status');
    document.body.append(notes);
  }
  const card = document.createElement('div');
  card.className = 'k-panel k-noteCard';
  card.innerHTML = `${icon(n.icon)}<b>${escapeHtml(n.title)}</b><p>${escapeHtml(n.text)}</p>${n.actions?.length
    ? `<div class="k-acts">${n.actions.map((a, i) => gameButton({ label: a.label, tone: a.tone, small: true, attrs: `data-n="${i}"` })).join('')}</div>` : ''}`;
  const close = () => {
    window.clearTimeout(timer);
    card.remove();
  };
  const timer = window.setTimeout(close, n.ms ?? 7000);
  card.addEventListener('click', (e) => {
    const at = (e.target as Element).closest<HTMLElement>('[data-n]')?.dataset.n;
    if (at !== undefined) n.actions?.[Number(at)].run();
    if (at !== undefined || !n.actions?.length) close();
  });
  notes.append(card);
  while (notes.children.length > MAX_NOTES) notes.firstElementChild!.remove();
  dtlAudio.playUi('toast');
  return { close };
}
