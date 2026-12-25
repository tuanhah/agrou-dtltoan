import { IS_TOUCH } from './touchScreen';
import './fullscreen.css';

type Root = HTMLElement & { webkitRequestFullscreen?: () => void };
type Doc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type Orientation = ScreenOrientation & { lock?: (to: 'landscape') => Promise<void> };

/** Hides the browser's address bar. One button for the title, the lobby and the game. */
export const fullscreenButton = (className: string): string =>
  `<button type="button" class="${className} fs-btn" data-fullscreen aria-label="Toàn màn hình" title="Toàn màn hình"><svg viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path class="fs-in" d="M5 12V5h7M20 5h7v7M27 20v7h-7M12 27H5v-7"/><path class="fs-out" d="M12 5v7H5M27 12h-7V5M20 27v-7h7M5 20h7v7"/></svg></button>`;

const isFull = () => Boolean(document.fullscreenElement ?? (document as Doc).webkitFullscreenElement);

async function toggle(notify: (text: string) => void): Promise<void> {
  const root = document.documentElement as Root;
  const doc = document as Doc;
  if (isFull()) {
    if (doc.exitFullscreen) await doc.exitFullscreen();
    else doc.webkitExitFullscreen?.();
    return;
  }
  if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: 'hide' });
  else if (root.webkitRequestFullscreen) root.webkitRequestFullscreen();
  else {
    // Safari on iPhone has no fullscreen for pages; from the home screen the game opens without bars
    notify('iPhone: bấm nút Chia sẻ → "Thêm vào MH chính", rồi mở DTL từ biểu tượng để chơi toàn màn hình.');
    return;
  }
  if (IS_TOUCH) await (screen.orientation as Orientation | undefined)?.lock?.('landscape').catch(() => undefined);
}

export function mountFullscreen(notify: (text: string) => void): void {
  const html = document.documentElement;
  // Opened from the home screen there are no bars to hide
  const app = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
  html.classList.toggle('dtl-app', app);
  const sync = () => {
    const full = isFull();
    html.classList.toggle('dtl-full', full);
    for (const btn of document.querySelectorAll('[data-fullscreen]')) {
      const label = full ? 'Thoát toàn màn hình' : 'Toàn màn hình';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
    }
  };
  document.addEventListener('fullscreenchange', sync);
  document.addEventListener('webkitfullscreenchange', sync);
  document.addEventListener('click', (e) => {
    if (!(e.target as Element).closest?.('[data-fullscreen]')) return;
    void toggle(notify).catch(() => notify('Trình duyệt này không cho mở toàn màn hình.'));
  });
}
