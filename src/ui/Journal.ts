import './journal.css';
import type { ClientMatchEngine } from '@/online/ClientMatchEngine';
import { PLAYABLE_BASE_ROLES, ROLE_DEFINITIONS, RoleId } from '@/werewolf/RoleDefinitions';
import { escapeHtml } from './DtlLobbyModals';
import { KitIcon, icon, playerAvatar } from './kit/kit';

export type Mark = 'trust' | 'doubt' | 'wolf';
export const MARKS: Record<Mark, { label: string; short: string; icon: KitIcon }> = {
  trust: { label: 'Tin tưởng', short: 'Tin tưởng', icon: 'trust' },
  doubt: { label: 'Đáng nghi', short: 'Đáng nghi', icon: 'doubt' },
  wolf: { label: 'Nghi là Sói', short: 'Nghi Sói', icon: 'wolf' },
};

interface Page {
  /** For throwing away the oldest pages. */
  at: number;
  marks: Record<string, Mark>;
  roles: Record<string, RoleId>;
  notes: Record<string, string>;
  own: string;
}
const KEY = 'dtl-journal';
const KEEP = 3;
const NOTE_MAX = 200;
const emptyPage = (): Page => ({ at: 0, marks: {}, roles: {}, notes: {}, own: '' });

/** Saved pages by "account|match". Everything stays in this browser; the server never hears of it. */
export function readPages(text: string | null): Record<string, Page> {
  try {
    const raw = JSON.parse(text ?? '{}') as Record<string, Partial<Page>>;
    if (!raw || typeof raw !== 'object') return {};
    const out: Record<string, Page> = {};
    for (const [key, p] of Object.entries(raw)) {
      if (!p || typeof p !== 'object') continue;
      const strings = (v: unknown, ok: (s: string) => boolean) =>
        Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([, s]) => typeof s === 'string' && ok(s)));
      out[key] = {
        at: Number(p.at) || 0,
        marks: strings(p.marks, (s) => s in MARKS) as Page['marks'],
        roles: strings(p.roles, (s) => s in ROLE_DEFINITIONS) as Page['roles'],
        notes: strings(p.notes, () => true) as Page['notes'],
        own: typeof p.own === 'string' ? p.own : '',
      };
    }
    return out;
  } catch {
    return {};
  }
}

export interface JournalController {
  toggle: () => void;
  close: () => void;
  isOpen: () => boolean;
  markOf: (playerId: string) => Mark | null;
  setMark: (playerId: string, mark: Mark | null) => void;
  /** The match or its public state changed. */
  sync: () => void;
}

/** A private notebook laid over the player list, so the map and the buttons under it stay usable. */
export function mountJournal(engine: ClientMatchEngine, deps: { me: string; sidebar: HTMLElement; getAccountId: () => string | null; button: HTMLElement }): JournalController {
  const el = document.createElement('section');
  el.id = 'dtl-journal';
  el.className = 'jr';
  el.hidden = true;
  el.setAttribute('aria-label', 'Sổ suy luận');
  document.body.append(el);
  let shown = '';
  let html = '';
  let page = emptyPage();
  let saveTimer = 0;

  const view = () => engine.getClientView(deps.me);
  const keyNow = () => {
    const v = view();
    return v.phase === 'LOBBY' ? '' : `${deps.getAccountId() ?? '-'}|${v.matchInstanceId}`;
  };
  const read = () => {
    try {
      return readPages(localStorage.getItem(KEY));
    } catch {
      return {};
    }
  };
  const flush = () => {
    window.clearTimeout(saveTimer);
    saveTimer = 0;
    if (!shown) return;
    page.at = Date.now();
    const pages = Object.entries({ ...read(), [shown]: page }).sort(([, a], [, b]) => b.at - a.at).slice(0, KEEP);
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(pages)));
    } catch {
      // Private windows: the notes last until the page closes
    }
  };
  const save = () => {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flush, 300);
  };
  window.addEventListener('pagehide', () => { if (saveTimer) flush(); });

  const paint = () => {
    if (el.hidden) return;
    const v = view();
    const others = v.players.filter((p) => p.playerId !== v.viewerId);
    const roles = PLAYABLE_BASE_ROLES.map((id) => [id, ROLE_DEFINITIONS[id].nameVi] as const);
    const next = `
      <header><i class="k-ico big jr-book" style="--x:0;--y:2" aria-hidden="true"></i><div><h2>Sổ suy luận</h2><small>Chỉ mình bạn đọc được</small></div>
        <button type="button" data-close aria-label="Đóng sổ">×</button></header>
      <div class="jr-pages">
        ${others.map((p) => `<article class="${p.isAlive ? '' : 'gone'} ${page.marks[p.playerId] ?? ''}" data-id="${escapeHtml(p.playerId)}">
          ${playerAvatar({ type: 'game', id: p.gender })}
          <div class="jr-name"><b>${escapeHtml(p.displayName)}</b><small>${p.isAlive ? 'Còn sống' : 'Đã rời làng'}${p.isVillageChief ? ' · Trưởng Làng' : ''}</small></div>
          <div class="jr-marks" role="group" aria-label="Đánh giá">${(Object.keys(MARKS) as Mark[]).map((m) =>
            `<button type="button" data-mark="${m}" aria-pressed="${page.marks[p.playerId] === m}" aria-label="${MARKS[m].label}" title="${MARKS[m].label}">${icon(MARKS[m].icon)}</button>`).join('')}</div>
          <label class="jr-role">${icon('unknown')}<select aria-label="Vai dự đoán"><option value="">Đoán vai…</option>${roles.map(([id, name]) =>
            `<option value="${id}" ${page.roles[p.playerId] === id ? 'selected' : ''}>${name}</option>`).join('')}</select></label>
          <label class="jr-note">${icon('pen')}<input maxlength="${NOTE_MAX}" placeholder="Ghi chú…" aria-label="Ghi chú về ${escapeHtml(p.displayName)}" /></label></article>`).join('')}
        <label class="jr-own"><b>Suy luận chung</b><textarea maxlength="1000" placeholder="Ai bênh ai? Ai im lặng khi bỏ phiếu?"></textarea></label>
      </div>
      <footer><button type="button" data-clear>Xóa trang này</button></footer>`;
    if (next === html) return;
    // Repainting under somebody who is writing would lose the caret
    if (html && el.contains(document.activeElement) && document.activeElement?.matches('input, textarea, select')) return;
    html = next;
    const list = el.querySelector('.jr-pages');
    const scroll = list?.scrollTop ?? 0;
    el.innerHTML = next;
    for (const row of el.querySelectorAll<HTMLElement>('[data-id]')) row.querySelector('input')!.value = page.notes[row.dataset.id!] ?? '';
    el.querySelector('textarea')!.value = page.own;
    el.querySelector('.jr-pages')!.scrollTop = scroll;
  };

  const sync = () => {
    const key = keyNow();
    deps.button.hidden = !key;
    if (key !== shown) {
      if (saveTimer) flush();
      shown = key;
      html = '';
      page = (key && read()[key]) || emptyPage();
      if (!key) close();
    }
    paint();
  };
  /** Exactly over the side column; on small screens, where that is a drawer, a drawer of its own. */
  const fit = () => {
    const box = deps.sidebar.getBoundingClientRect();
    const beside = box.width > 0 && window.matchMedia('(min-width: 1001px) and (min-height: 561px)').matches;
    const width = Math.max(box.width, 372);
    el.style.cssText = beside ? `left:${box.right - width}px;top:${box.top}px;width:${width}px;bottom:${window.innerHeight - box.bottom}px` : '';
  };
  window.addEventListener('resize', () => { if (!el.hidden) fit(); });
  const close = () => {
    if (saveTimer) flush();
    el.hidden = true;
    html = '';
    deps.button.setAttribute('aria-pressed', 'false');
  };
  const toggle = () => {
    if (!el.hidden) return close();
    if (!shown) return;
    el.hidden = false;
    fit();
    deps.button.setAttribute('aria-pressed', 'true');
    paint();
  };
  const setMark = (id: string, mark: Mark | null) => {
    if (mark) page.marks[id] = mark;
    else delete page.marks[id];
    save();
    paint();
  };

  el.addEventListener('click', (e) => {
    const t = e.target as Element;
    if (t.closest('[data-close]')) return close();
    const clear = t.closest<HTMLElement>('[data-clear]');
    if (clear) {
      if (clear.dataset.sure === undefined) {
        clear.dataset.sure = '';
        clear.textContent = 'Bấm lần nữa để xóa hết';
        return;
      }
      page = emptyPage();
      html = '';
      save();
      return paint();
    }
    const id = t.closest<HTMLElement>('[data-id]')?.dataset.id;
    const mark = t.closest<HTMLElement>('[data-mark]')?.dataset.mark as Mark | undefined;
    if (id && mark) {
      setMark(id, page.marks[id] === mark ? null : mark);
      el.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] [data-mark="${mark}"]`)?.focus();
    }
  });
  el.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const id = t.closest<HTMLElement>('[data-id]')?.dataset.id;
    if (t instanceof HTMLTextAreaElement) page.own = t.value;
    else if (id && t instanceof HTMLSelectElement) {
      if (t.value) page.roles[id] = t.value as RoleId;
      else delete page.roles[id];
    } else if (id) {
      if (t.value) page.notes[id] = t.value;
      else delete page.notes[id];
    }
    save();
  });
  el.addEventListener('keydown', (e) => {
    // Writing must not walk the character or open the microphone
    e.stopPropagation();
    if (e.key === 'Escape') close();
    if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.target.blur();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) close();
    else if (e.code === 'KeyN' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !(document.activeElement as HTMLElement | null)?.closest('input, textarea, select, [aria-modal="true"]')) toggle();
  });
  deps.button.addEventListener('click', toggle);

  return { toggle, close, isOpen: () => !el.hidden, markOf: (id) => page.marks[id] ?? null, setMark, sync };
}
