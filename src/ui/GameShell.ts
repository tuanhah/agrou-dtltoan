import { getDtlIconPath } from '@/auth/dtlAuthClient';
import { fullscreenButton } from './Fullscreen';
import { gameIconButton } from './kit/kit';
import { V2_WORLD_HEIGHT, V2_WORLD_WIDTH } from '@/world/VillageV2Layout';
import './game-hud.css';

/** Empty places of the game screen; the HUD, chat, voice and vote modules fill them. */
export interface GameShell {
  root: HTMLElement;
  /** Exactly covers the map picture; nothing in it catches the mouse unless it asks to. */
  mapUi: HTMLElement;
  sidebar: HTMLElement;
  self: HTMLElement;
  voice: HTMLElement;
  emotes: HTMLElement;
  actions: HTMLElement;
}

const icon = (name: string) => `<img src="${getDtlIconPath(name as Parameters<typeof getDtlIconPath>[0])}" alt="" />`;

const ROSTER_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><g fill="currentColor"><circle cx="7" cy="8" r="3.4"/><circle cx="7" cy="16" r="3.4"/><circle cx="7" cy="24" r="3.4"/><rect x="13" y="6" width="15" height="4" rx="2"/><rect x="13" y="14" width="15" height="4" rx="2"/><rect x="13" y="22" width="15" height="4" rx="2"/></g></svg>';
const CHAT_ICON = '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M7 5h18a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H15l-7 6v-6H7a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4z"/><g fill="#4a3220"><circle cx="10" cy="14" r="2"/><circle cx="16" cy="14" r="2"/><circle cx="22" cy="14" r="2"/></g></svg>';

/** Builds the page frame and moves the game canvas into its map slot. */
export function buildGameShell(app: HTMLElement, canvasHost: HTMLElement): GameShell {
  const root = document.createElement('div');
  root.id = 'game-hud';
  root.className = 'gh';
  root.style.setProperty('--map-ratio', String(V2_WORLD_WIDTH / V2_WORLD_HEIGHT));
  root.innerHTML = `
    <header class="gh-panel gh-header">
      <div class="gh-brand">
        <strong>DTL</strong>
        <div class="gh-room">
          <h1 id="gh-room-name"></h1>
          <div class="gh-code"><span id="gh-room-code"></span>
            <button type="button" id="gh-copy" class="gh-icon small" aria-label="Sao chép mã phòng" title="Sao chép mã phòng">${icon('copy')}</button>
          </div>
        </div>
      </div>
      <div class="gh-phase" id="gh-phase">
        <span class="gh-phase-icon" aria-hidden="true">
          <svg class="sun" viewBox="0 0 32 32"><circle cx="16" cy="16" r="7" fill="currentColor"/><path d="M16 2v4M16 26v4M2 16h4M26 16h4M6 6l3 3M23 23l3 3M26 6l-3 3M9 23l-3 3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>
          <svg class="moon" viewBox="0 0 32 32"><path d="M21 3a13 13 0 1 0 8 19A14 14 0 0 1 21 3z" fill="currentColor"/></svg>
        </span>
        <div role="status" aria-live="polite"><b id="gh-phase-title"></b><small id="gh-phase-sub"></small></div>
        <time id="gh-timer" hidden></time>
      </div>
      <div class="gh-header-right">
        <span class="gh-count"><i class="gh-dot" id="gh-link-dot"></i><span id="gh-count"></span></span>
        <button type="button" class="gh-toggle" id="gh-open-roster" aria-expanded="false" aria-label="Người chơi" title="Người chơi">${ROSTER_ICON}<span>Người chơi</span></button>
        <button type="button" class="gh-toggle" id="gh-open-chat" aria-expanded="false" aria-label="Trò chuyện" title="Trò chuyện">${CHAT_ICON}<span>Chat</span><span class="gh-unread" id="gh-unread" hidden></span></button>
        ${gameIconButton({ label: 'Sổ suy luận (N)', tile: 'journal', className: 'gh-icon', attrs: 'id="gh-journal" hidden aria-pressed="false"' })}
        ${gameIconButton({ label: 'Bạn bè', tile: 'friends', className: 'gh-icon', attrs: 'id="gh-friends"' })}
        ${gameIconButton({ label: 'Cẩm nang', tile: 'guide', className: 'gh-icon', attrs: 'id="gh-guide"' })}
        ${fullscreenButton('gh-icon')}
        <button type="button" id="gh-settings" class="gh-icon" aria-label="Cài đặt" title="Cài đặt">${icon('settings')}</button>
        <button type="button" id="gh-leave" class="gh-icon" aria-label="Rời phòng" title="Rời phòng">${icon('logout')}</button>
      </div>
    </header>
    <main class="gh-world">
      <section class="gh-panel gh-viewport" aria-label="Bản đồ Làng Ánh Lửa">
        <div class="gh-map">
          <div class="gh-map-ui">
            <span class="gh-map-label">Làng Ánh Lửa</span>
            <span class="gh-map-hint" id="gh-map-hint"></span>
          </div>
        </div>
      </section>
      <footer class="gh-panel gh-dock">
        <div class="gh-self"></div>
        <div class="gh-voice"></div>
        <div class="gh-emotes"></div>
        <div class="gh-actions"></div>
      </footer>
    </main>
    <aside class="gh-sidebar"></aside>`;
  app.prepend(root);
  const $ = (sel: string) => root.querySelector(sel) as HTMLElement;
  $('.gh-map').prepend(canvasHost);
  return {
    root, mapUi: $('.gh-map-ui'), sidebar: $('.gh-sidebar'), self: $('.gh-self'),
    voice: $('.gh-voice'), emotes: $('.gh-emotes'), actions: $('.gh-actions'),
  };
}
