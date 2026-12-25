import type { ChatVoiceHudController } from './ChatVoiceHud';
import type { GameShell } from './GameShell';

/** Screens too small for floating windows: the player list and the chat open one at a time as drawers. */
const COMPACT = '(max-width: 1000px), (max-height: 560px)';
type HudWindow = 'roster' | 'chat';

export interface HudWindows {
  /** Closes everything; true when something was open. */
  close: () => boolean;
  /** At night nobody chats: the window goes away and comes back in the morning. */
  lockChat: (locked: boolean) => void;
}

/** The player list and the chat stay out of the way until their button in the header is pressed. */
export function mountHudWindows(shell: GameShell, chat: ChatVoiceHudController): HudWindows {
  const { root } = shell;
  const compact = window.matchMedia(COMPACT);
  const open = new Set<HudWindow>();
  const buttons: Record<HudWindow, HTMLElement> = {
    roster: root.querySelector<HTMLElement>('#gh-open-roster')!,
    chat: root.querySelector<HTMLElement>('#gh-open-chat')!,
  };
  const sync = () => {
    root.dataset.drawer = [...open].join(' ');
    for (const name of ['roster', 'chat'] as const) buttons[name].setAttribute('aria-expanded', String(open.has(name)));
    chat.setChatOpen(open.has('chat'));
  };
  const toggle = (name: HudWindow) => {
    if (!open.delete(name)) {
      if (compact.matches) open.clear();
      open.add(name);
    }
    sync();
  };
  const close = () => {
    const had = open.size > 0;
    reopen = false;
    open.clear();
    sync();
    return had;
  };
  let locked = false;
  let reopen = false;
  const lockChat = (next: boolean) => {
    if (next === locked) return;
    locked = next;
    if (locked) reopen = open.delete('chat');
    else if (reopen && !(compact.matches && open.size)) open.add('chat');
    const label = locked ? 'Ban đêm không trò chuyện được' : 'Trò chuyện';
    (buttons.chat as HTMLButtonElement).disabled = locked;
    buttons.chat.title = label;
    buttons.chat.setAttribute('aria-label', label);
    sync();
  };
  compact.addEventListener('change', close);
  for (const name of ['roster', 'chat'] as const) buttons[name].addEventListener('click', () => toggle(name));

  const addClose = (head: Element | null | undefined, name: HudWindow, label: string) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gh-square gh-window-close';
    btn.setAttribute('aria-label', label);
    btn.textContent = '×';
    btn.addEventListener('click', () => toggle(name));
    head?.append(btn);
  };
  addClose(shell.sidebar.querySelector('.gh-roster .gh-section-head'), 'roster', 'Đóng danh sách người chơi');
  addClose(document.querySelector('#cv-chat-panel .cv-chat-header'), 'chat', 'Đóng trò chuyện');
  sync();
  return { close, lockChat };
}
