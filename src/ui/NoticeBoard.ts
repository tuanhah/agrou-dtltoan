import './notice-board.css';
import { getDtlIconPath } from '@/auth/dtlAuthClient';
import { escapeHtml } from './DtlLobbyModals';

interface Notice {
  id: string;
  title: string;
  body: string;
  level: 'info' | 'event' | 'maintenance';
  pinned: boolean;
  date: number;
  updatedAt: number;
}

const LEVEL = { info: 'Tin tức', event: 'Sự kiện', maintenance: 'Bảo trì' };
const READ_KEY = 'dtl-notices-read';
const REFRESH_MS = 60_000;

const stamp = (n: Notice) => `${n.id}:${n.updatedAt}`;
const readStamps = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Notices written in /admin: a board in the lobby, and a short line for maintenance during a game. */
export function mountNoticeBoard(deps: { inLobby: () => boolean; toast: (text: string) => void }) {
  let notices: Notice[] = [];
  let board: HTMLElement | null = null;
  let button: HTMLElement | null = null;
  let back: HTMLElement | null = null;
  // Shown by itself once per visit; afterwards only the number on the button changes
  let offered = false;
  const toasted = new Set<string>();

  const unread = () => {
    const read = new Set(readStamps());
    return notices.filter((n) => !read.has(stamp(n)));
  };

  const paintButton = () => {
    const count = unread().length;
    const badge = button?.querySelector<HTMLElement>('.dtl-notice-count');
    if (!button || !badge) return;
    badge.hidden = count === 0;
    badge.textContent = String(count);
    button.setAttribute('aria-label', count ? `Thông báo, ${count} chưa đọc` : 'Thông báo');
  };

  const close = () => {
    if (!board) return;
    board.remove();
    board = null;
    back?.focus();
  };

  const open = () => {
    close();
    back = document.activeElement instanceof HTMLElement ? document.activeElement : button;
    const fresh = new Set(unread().map((n) => n.id));
    board = document.createElement('div');
    board.id = 'dtl-notice-board';
    board.className = 'dtl-wood-modal-backdrop';
    board.innerHTML = `
      <section class="dtl-wood-dialog dtl-notice-dialog" role="dialog" aria-modal="true" aria-labelledby="dtl-notice-title">
        <h1 class="dtl-dialog-title" id="dtl-notice-title">THÔNG BÁO</h1>
        <button type="button" class="dtl-icon-btn dtl-dialog-close" aria-label="Đóng"><img src="${getDtlIconPath('close')}" alt="" /></button>
        <div class="dtl-notice-list" tabindex="0">${notices.length ? notices.map((n) => `
          <article class="dtl-notice ${n.level}">
            <header>
              <span class="dtl-notice-kind">${LEVEL[n.level] ?? LEVEL.info}</span>
              ${n.pinned ? '<span class="dtl-notice-pin">Ghim</span>' : ''}
              ${fresh.has(n.id) ? '<span class="dtl-notice-new">Mới</span>' : ''}
              <time>${new Date(n.date).toLocaleDateString('vi-VN')}</time>
            </header>
            <h2>${escapeHtml(n.title)}</h2>
            <p>${escapeHtml(n.body)}</p>
          </article>`).join('') : '<p class="dtl-notice-empty">Chưa có thông báo nào.</p>'}
        </div>
      </section>`;
    document.body.appendChild(board);
    board.addEventListener('click', (ev) => {
      if (ev.target === board || (ev.target as Element).closest('.dtl-dialog-close')) close();
    });
    board.querySelector<HTMLElement>('.dtl-dialog-close')?.focus();
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(notices.map(stamp)));
    } catch {
      // Storage may be blocked; then they stay marked as new
    }
    paintButton();
  };

  const refresh = async () => {
    try {
      const res = await fetch('/api/announcements');
      if (!res.ok) return;
      notices = (await res.json()).announcements ?? [];
    } catch {
      return;
    }
    paintButton();
    if (deps.inLobby()) {
      if (!offered && unread().length && !document.querySelector('.dtl-wood-modal-backdrop:not(.hidden)')) open();
      offered = true;
    }
    for (const n of unread()) {
      if (n.level !== 'maintenance' || toasted.has(stamp(n))) continue;
      toasted.add(stamp(n));
      if (!deps.inLobby()) deps.toast(`Bảo trì: ${n.title}`);
    }
  };

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
  });
  window.setInterval(() => {
    if (!document.hidden) void refresh();
  }, REFRESH_MS);

  return {
    /** The lobby was drawn again and has a new button. */
    attach(el: HTMLElement | null) {
      button = el;
      el?.addEventListener('click', open);
      paintButton();
      void refresh();
    },
    close,
  };
}
